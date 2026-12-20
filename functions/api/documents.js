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
    for (let attempt = 0; attempt < 50 && !insert; attempt++) {
      const candidateNumber = await nextDocumentNumber(env.DB, type, documentDate);
      const coreValues = [type, candidateNumber, ...coreTail];
      try {
        insert = await env.DB.prepare(`
          INSERT INTO business_documents (
            document_type, document_number, document_date, customer_id,
            customer_code, customer_name, contact_number, items_json,
            subtotal, discount, total, advance, balance, status,
            business_name, business_phone, business_email, business_logo
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SAVED', ?, ?, ?, ?)
        `).bind(
          ...coreValues,
          businessProfile.businessName || null, businessProfile.phone || null,
          businessProfile.email || null, businessProfile.logo || null
        ).run();
      } catch (insertError) {
        const msg = String(insertError?.message || "");
        if (/UNIQUE constraint failed/i.test(msg) && /document_number/i.test(msg)) {
          lastUniqueError = insertError;
          continue; // a concurrent save took this sequence; recompute and retry
        }
        // Pre-migration databases have no snapshot columns yet: fall back
        // to the original insert so document creation keeps working.
        if (!/business_name|business_phone|business_email|business_logo|no such column/i.test(msg)) throw insertError;
        try {
          insert = await env.DB.prepare(`
            INSERT INTO business_documents (
              document_type, document_number, document_date, customer_id,
              customer_code, customer_name, contact_number, items_json,
              subtotal, discount, total, advance, balance, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SAVED')
          `).bind(...coreValues).run();
        } catch (fallbackError) {
          if (/UNIQUE constraint failed/i.test(String(fallbackError?.message || "")) && /document_number/i.test(String(fallbackError.message))) {
            lastUniqueError = fallbackError;
            continue;
          }
          throw fallbackError;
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
               balance, status, created_at,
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
    }
    return json({ success: true, message: `${type === "QUOTATION" ? "Quotation" : "Invoice"} saved successfully.`, document: saved, businessProfile }, 201);
  } catch (error) {
    if (/UNIQUE constraint failed/i.test(error.message || "")) {
      return json({ error: "This document number already exists. Please use a different number." }, 409);
    }
    return json({ error: "Could not save the document to D1.", detail: error.message }, 500);
  }
}
