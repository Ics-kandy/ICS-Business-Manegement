import { loadCurrentUser } from "./users.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});

const cleanText = (value, max = 200) => String(value ?? "").trim().slice(0, max);
const roundMoney = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

// Business profile is sourced from D1 app_settings (the same source as
// GET/PUT /api/settings). These constants only mirror the settings API
// defaults for a database with no stored profile row yet; a failed D1
// query propagates as an error instead of silently using them.
const DEFAULT_BUSINESS_PROFILE = {
  businessName: "INET COMPUTER SYSTEMS",
  phone: "077 236 3599",
  email: "mail4inets@gmail.com",
  logo: ""
};
async function loadDocumentBusinessProfile(DB) {
  const row = await DB.prepare(
    "SELECT setting_value FROM app_settings WHERE setting_key = 'profile' LIMIT 1"
  ).first();
  let profile = { ...DEFAULT_BUSINESS_PROFILE };
  if (row) {
    try {
      const parsed = JSON.parse(row.setting_value);
      if (parsed && typeof parsed === "object") profile = { ...profile, ...parsed };
    } catch { /* corrupt stored value: keep defaults */ }
  }
  return {
    businessName: cleanText(profile.businessName, 100) || DEFAULT_BUSINESS_PROFILE.businessName,
    phone: cleanText(profile.phone, 40),
    email: cleanText(profile.email, 160),
    logo: typeof profile.logo === "string" ? profile.logo : ""
  };
}

// Automatic daily document numbering (server-side, D1 backed):
//   Quotation -> INETQ - YY.MM.DD/<seq>   e.g. INETQ - 26.12.20/1
//   Invoice   -> INETI - YY.MM.DD/<seq>   e.g. INETI - 26.12.20/1
// <seq> starts at 1 each day and increments independently per document
// type, based on the document_date sent by the client (never the server
// or browser clock). The sequence is derived as
// max(documents already saved for that type+date, highest existing
// new-format sequence for that type+date) + 1, so old-format records
// are respected (never modified) and sequences are never reused.
// Uniqueness is enforced by the UNIQUE(document_number) constraint; the
// POST handler retries with a freshly computed sequence if a concurrent
// save wins the same number first.
function numberingBase(type, dateStr) {
  const prefix = type === "QUOTATION" ? "INETQ" : "INETI";
  return `${prefix} - ${dateStr.slice(2, 4)}.${dateStr.slice(5, 7)}.${dateStr.slice(8, 10)}`;
}
async function nextDocumentNumber(DB, type, dateStr) {
  const base = numberingBase(type, dateStr);
  const countRow = await DB.prepare(
    "SELECT COUNT(*) AS c FROM business_documents WHERE document_type = ? AND document_date = ?"
  ).bind(type, dateStr).first();
  const count = Number(countRow?.c || 0);
  let maxSeq = 0;
  try {
    const rows = (await DB.prepare(
      "SELECT document_number FROM business_documents WHERE document_type = ? AND document_date = ? AND document_number LIKE ?"
    ).bind(type, dateStr, `${base}/%`).all()).results || [];
    for (const r of rows) {
      const match = String(r?.document_number || "").match(/\/(\d+)$/);
      if (match) maxSeq = Math.max(maxSeq, Number(match[1]) || 0);
    }
  } catch { /* LIKE scan unavailable: count alone still gives a safe next value */ }
  return `${base}/${Math.max(count, maxSeq) + 1}`;
}

export async function onRequest({ request, env }) {
  if (!env.DB) return json({ error: "D1 binding 'DB' is missing." }, 500);
  if (request.method === "GET") {
    // Preview of the next document number (display only; the number that
    // is actually saved is assigned server-side at POST time and stored
    // on the row, so previews/prints never regenerate it). Quotations
    // preview via documentType=QUOTATION (existing behaviour); invoices
    // preview via documentType=INVOICE&preview=1. A plain
    // documentType=INVOICE GET still returns the saved-invoices list.
    const url = new URL(request.url);
    const previewType = cleanText(url.searchParams.get("documentType"), 20).toUpperCase() || "QUOTATION";
    // Per-device document list (Customer Details action panel): returns
    // documents linked to the given device/job. When customerId is also
    // supplied, the device must belong to that customer, so another
    // job's documents can never be returned.
    // Legacy fallback: documents saved before device linking have
    // device_id NULL (or no device_id column yet). When the selected
    // device has NO linked documents of this type, the customer's own
    // unlinked documents are returned instead (they can never belong
    // to another customer, and documents linked to another device are
    // never returned). If the device has linked documents, only those
    // are returned.
    const deviceIdParam = url.searchParams.get("deviceId");
    if (deviceIdParam !== null && deviceIdParam !== "") {
      const deviceId = Number(deviceIdParam);
      if (!Number.isInteger(deviceId) || deviceId < 1) return json({ error: "A valid deviceId is required." }, 400);
      if (!["QUOTATION", "INVOICE"].includes(previewType)) return json({ error: "Unknown documentType for this request." }, 400);
      const customerIdRaw = url.searchParams.get("customerId");
      const customerId = customerIdRaw !== null && customerIdRaw !== "" ? Number(customerIdRaw) : null;
      if (customerId !== null && (!Number.isInteger(customerId) || customerId < 1)) return json({ error: "A valid customerId is required." }, 400);
      const withItems = rows => rows.map(r => {
        let items = [];
        try { items = JSON.parse(r.items_json || "[]"); } catch { items = []; }
        return { ...r, items };
      });
      let linkedRows = null;
      let migrationRequired = false;
      try {
        let stmt = env.DB.prepare(
          "SELECT bd.* FROM business_documents bd JOIN customer_devices cd ON cd.id = bd.device_id WHERE bd.document_type = ? AND bd.device_id = ?" +
          (customerId ? " AND cd.customer_id = ?" : "") +
          " ORDER BY bd.id DESC LIMIT 100"
        );
        stmt = customerId ? stmt.bind(previewType, deviceId, customerId) : stmt.bind(previewType, deviceId);
        linkedRows = (await stmt.all()).results || [];
      } catch (e) {
        if (/device_id|no such column|customer_devices/i.test(String(e?.message || ""))) {
          migrationRequired = true; // fall through to the legacy fallback below
        } else {
          return json({ error: "Could not load documents for this device.", detail: e.message }, 500);
        }
      }
      let documents = linkedRows ? withItems(linkedRows) : [];
      // Legacy (unlinked) fallback at customer level, only when this
      // device has no linked documents of this type.
      if (customerId && documents.length === 0) {
        try {
          const codeRow = await env.DB.prepare("SELECT customer_code FROM customers WHERE id = ?").bind(customerId).first();
          const custCode = codeRow?.customer_code || null;
          const legacySql = migrationRequired
            ? "SELECT * FROM business_documents WHERE document_type = ? AND (customer_id = ? OR customer_code = ?) ORDER BY id DESC LIMIT 100"
            : "SELECT * FROM business_documents WHERE document_type = ? AND device_id IS NULL AND (customer_id = ? OR customer_code = ?) ORDER BY id DESC LIMIT 100";
          const legacyRows = (await env.DB.prepare(legacySql).bind(previewType, customerId, custCode).all()).results || [];
          documents = withItems(legacyRows);
        } catch { /* fallback unavailable: no documents for this device */ }
      }
      return json({ success: true, documents, deviceId, ...(migrationRequired ? { migrationRequired: true } : {}) });
    }
    // Full quotations list (used by the local backup export). Without
    // list=1, a plain QUOTATION GET keeps returning the number preview.
    if (previewType === "QUOTATION" && url.searchParams.get("list") === "1") {
      try {
        const rows = (await env.DB.prepare(
          "SELECT * FROM business_documents WHERE document_type = 'QUOTATION' ORDER BY id DESC LIMIT 500"
        ).all()).results || [];
        const documents = rows.map(r => {
          let items = [];
          try { items = JSON.parse(r.items_json || "[]"); } catch { items = []; }
          return { ...r, items };
        });
        return json({ success: true, documents });
      } catch (e) {
        return json({ error: "Could not load quotations.", detail: e.message }, 500);
      }
    }
    const wantPreview = url.searchParams.get("preview") === "1" || previewType === "QUOTATION";
    if (wantPreview && ["QUOTATION", "INVOICE"].includes(previewType)) {
      const previewDate = cleanText(url.searchParams.get("date"), 10);
      const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(previewDate) ? previewDate : new Date().toISOString().slice(0, 10);
      try {
        const documentNumber = await nextDocumentNumber(env.DB, previewType, dateStr);
        return json({ success: true, documentType: previewType, documentNumber, preview: true });
      } catch (e) {
        return json({ error: "Could not generate the next document number.", detail: e.message }, 500);
      }
    }
    if (previewType === "INVOICE") {
      // Saved-invoices list for the Invoices page (newest first).
      try {
        const rows = (await env.DB.prepare(
          "SELECT * FROM business_documents WHERE document_type = 'INVOICE' ORDER BY id DESC LIMIT 100"
        ).all()).results || [];
        const documents = rows.map(r => {
          let items = [];
          try { items = JSON.parse(r.items_json || "[]"); } catch { items = []; }
          return { ...r, items };
        });
        return json({ success: true, documents });
      } catch (e) {
        return json({ error: "Could not load saved invoices.", detail: e.message }, 500);
      }
    }
    return json({ error: "Unknown documentType for this request." }, 400);
  }
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

  let data;
  try { data = await request.json(); } catch { return json({ error: "Invalid JSON request." }, 400); }

  const type = cleanText(data.documentType, 20).toUpperCase();
  if (!["QUOTATION", "INVOICE"].includes(type)) return json({ error: "Document type must be QUOTATION or INVOICE." }, 400);

  const customerName = cleanText(data.customerName, 160);
  const contactNumber = cleanText(data.contactNumber, 40);
  const documentDate = cleanText(data.documentDate, 10);
  const requestedNumber = cleanText(data.documentNumber, 50);
  const customerCode = cleanText(data.customerCode, 40);
  const deviceIdRaw = data.deviceId;
  const deviceId = (deviceIdRaw === undefined || deviceIdRaw === null || deviceIdRaw === "") ? null : Number(deviceIdRaw);
  if (deviceId !== null && (!Number.isInteger(deviceId) || deviceId < 1)) return json({ error: "A valid deviceId is required." }, 400);
  if (!customerName || !contactNumber) return json({ error: "Customer name and contact number are required." }, 400);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(documentDate)) return json({ error: "Please select a valid document date." }, 400);

  if (!Array.isArray(data.items) || !data.items.length) return json({ error: "Add at least one item or service." }, 400);
  const items = [];
  for (const raw of data.items.slice(0, 100)) {
    const description = cleanText(raw?.description, 300);
    const qty = Number(raw?.qty);
    const rate = Number(raw?.rate);
    if (!description) continue;
    if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(rate) || rate < 0) {
      return json({ error: "Each item must have a valid quantity and rate." }, 400);
    }
    items.push({ description, qty, rate, amount: roundMoney(qty * rate) });
  }
  if (!items.length) return json({ error: "Add at least one item or service description." }, 400);

  const subtotal = roundMoney(items.reduce((sum, item) => sum + item.amount, 0));
  const discount = Math.min(subtotal, Math.max(0, roundMoney(Number(data.discount) || 0)));
  const total = roundMoney(subtotal - discount);
  const advance = Math.min(total, Math.max(0, roundMoney(Number(data.advance) || 0)));
  const balance = roundMoney(total - advance);

  try {
    let customerId = null;
    if (customerCode) {
      const customer = await env.DB.prepare(
        "SELECT id FROM customers WHERE customer_code = ? LIMIT 1"
      ).bind(customerCode).first();
      if (customer) customerId = customer.id;
    }
    if (customerId === null) {
      const customer = await env.DB.prepare(
        "SELECT id FROM customers WHERE lower(trim(customer_name)) = lower(?) AND replace(replace(replace(trim(contact_number),' ',''),'-',''),'+','') = replace(replace(replace(?,' ',''),'-',''),'+','') ORDER BY id DESC LIMIT 1"
      ).bind(customerName, contactNumber).first();
      if (customer) customerId = customer.id;
    }

    // Assistant role: quotations only, and only for an existing customer
    // record (no duplicate customers/jobs are ever created here; this
    // endpoint only writes business_documents rows).
    let actor = null;
    try { actor = await loadCurrentUser(request, env); } catch { actor = null; }
    if (actor?.role === "assistant") {
      if (type !== "QUOTATION") return json({ error: "Assistants can create quotations only." }, 403);
      if (customerId === null) return json({ error: "Assistants can create quotations only for existing customers." }, 403);
    }

    // Device/job link: a document may only be linked to a device that
    // belongs to the resolved customer (never another device/job or
    // another customer). Documents without a deviceId stay unlinked.
    if (deviceId !== null) {
      if (customerId === null) return json({ error: "A saved customer record is required to link this document to a device." }, 400);
      let deviceRow = null;
      try {
        deviceRow = await env.DB.prepare("SELECT id FROM customer_devices WHERE id = ? AND customer_id = ?").bind(deviceId, customerId).first();
      } catch (e) {
        if (/customer_devices|no such table/i.test(String(e?.message || ""))) return json({ error: "Device records are not ready. Apply customer-devices-migration.sql first." }, 400);
        throw e;
      }
      if (!deviceRow) return json({ error: "Selected device does not belong to this customer." }, 400);
    }

    // Snapshot the current D1 business profile onto this new document.
    // Existing rows are never modified, so previously saved documents
    // keep the business details that were stored with them.
    const businessProfile = await loadDocumentBusinessProfile(env.DB);

    // Automatic numbering: the number is always assigned server-side from
    // D1 using the document_date (never the browser/server clock), for
    // both quotations and invoices. Any client-sent documentNumber is a
    // display preview only and is ignored here, which also guarantees a
    // preview/print can never consume or change a sequence value.
    // Concurrency safety: the candidate number is inserted directly, so
    // the UNIQUE(document_number) constraint is the arbiter — if a
    // simultaneous save wins the same candidate first, this attempt
    // fails with a UNIQUE error and we retry with a freshly computed
    // sequence instead of erroring or duplicating.
    const coreTail = [
      documentDate, customerId, customerCode || null,
      customerName, contactNumber, JSON.stringify(items),
      subtotal, discount, total, advance, balance
    ];
    let insert = null;
    let lastUniqueError = null;
    const profileValues = [
      businessProfile.businessName || null, businessProfile.phone || null,
      businessProfile.email || null, businessProfile.logo || null
    ];
    const isUniqueDocNum = e => /UNIQUE constraint failed/i.test(String(e?.message || "")) && /document_number/i.test(String(e?.message || ""));
    const isSnapMissing = e => /business_name|business_phone|business_email|business_logo|no such column/i.test(String(e?.message || ""));
    const isDeviceMissing = e => /device_id|no such column/i.test(String(e?.message || ""));
    const sqlSnapshotDevice = `
          INSERT INTO business_documents (
            document_type, document_number, document_date, customer_id,
            customer_code, customer_name, contact_number, items_json,
            subtotal, discount, total, advance, balance, device_id, status,
            business_name, business_phone, business_email, business_logo
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SAVED', ?, ?, ?, ?)`;
    const sqlSnapshotNoDevice = `
          INSERT INTO business_documents (
            document_type, document_number, document_date, customer_id,
            customer_code, customer_name, contact_number, items_json,
            subtotal, discount, total, advance, balance, status,
            business_name, business_phone, business_email, business_logo
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SAVED', ?, ?, ?, ?)`;
    const sqlPlainDevice = `
          INSERT INTO business_documents (
            document_type, document_number, document_date, customer_id,
            customer_code, customer_name, contact_number, items_json,
            subtotal, discount, total, advance, balance, device_id, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SAVED')`;
    const sqlPlainNoDevice = `
          INSERT INTO business_documents (
            document_type, document_number, document_date, customer_id,
            customer_code, customer_name, contact_number, items_json,
            subtotal, discount, total, advance, balance, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SAVED')`;
    const tryInsert = (sql, binds) => env.DB.prepare(sql).bind(...binds).run();
    for (let attempt = 0; attempt < 50 && !insert; attempt++) {
      const candidateNumber = await nextDocumentNumber(env.DB, type, documentDate);
      const coreWithDevice = [type, candidateNumber, ...coreTail, deviceId];
      const coreNoDevice = [type, candidateNumber, ...coreTail];
      try {
        insert = await tryInsert(sqlSnapshotDevice, [...coreWithDevice, ...profileValues]);
      } catch (insertError) {
        if (isUniqueDocNum(insertError)) {
          lastUniqueError = insertError;
          continue; // a concurrent save took this sequence; recompute and retry
        }
        // Pre-migration databases may lack device_id and/or the snapshot
        // columns: degrade stepwise so document creation keeps working.
        if (!isDeviceMissing(insertError) && !isSnapMissing(insertError)) throw insertError;
        try {
          insert = await (isDeviceMissing(insertError)
            ? tryInsert(sqlSnapshotNoDevice, [...coreNoDevice, ...profileValues])
            : tryInsert(sqlPlainDevice, coreWithDevice));
        } catch (secondError) {
          if (isUniqueDocNum(secondError)) { lastUniqueError = secondError; continue; }
          if (!isSnapMissing(secondError)) throw secondError;
          try {
            insert = await tryInsert(sqlPlainNoDevice, coreNoDevice);
          } catch (fallbackError) {
            if (isUniqueDocNum(fallbackError)) { lastUniqueError = fallbackError; continue; }
            throw fallbackError;
          }
        }
      }
    }
    if (!insert) throw lastUniqueError || new Error("Could not assign a unique document number.");
    const id = insert.meta?.last_row_id;
    if (!id) throw new Error("The database did not return the saved document ID.");
    let saved;
    try {
      saved = await env.DB.prepare(`
        SELECT id, document_type, document_number, document_date, customer_code,
               customer_name, contact_number, subtotal, discount, total, advance,
               balance, device_id, status, created_at,
               business_name, business_phone, business_email, business_logo
        FROM business_documents WHERE id = ?
      `).bind(id).first();
    } catch {
      saved = await env.DB.prepare(`
        SELECT id, document_type, document_number, document_date, customer_code,
               customer_name, contact_number, subtotal, discount, total, advance,
               balance, status, created_at
        FROM business_documents WHERE id = ?
      `).bind(id).first();
      if (saved && saved.device_id === undefined) saved.device_id = deviceId;
    }
    return json({ success: true, message: `${type === "QUOTATION" ? "Quotation" : "Invoice"} saved successfully.`, document: saved, businessProfile }, 201);
  } catch (error) {
    if (/UNIQUE constraint failed/i.test(error.message || "")) {
      return json({ error: "This document number already exists. Please use a different number." }, 409);
    }
    return json({ error: "Could not save the document to D1.", detail: error.message }, 500);
  }
}
