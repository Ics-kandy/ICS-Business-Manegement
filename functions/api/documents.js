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

export async function onRequest({ request, env }) {
  if (!env.DB) return json({ error: "D1 binding 'DB' is missing." }, 500);
  if (request.method === "GET") {
    // Preview of the next quotation number (display only). The number that
    // is actually saved is always assigned server-side from the inserted
    // row id, so concurrent saves can never collide or reuse a number.
    const url = new URL(request.url);
    const previewType = cleanText(url.searchParams.get("documentType"), 20).toUpperCase() || "QUOTATION";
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
    if (previewType !== "QUOTATION") return json({ error: "A preview number is only available for quotations." }, 400);
    const previewDate = cleanText(url.searchParams.get("date"), 10);
    const year = /^\d{4}-\d{2}-\d{2}$/.test(previewDate) ? previewDate.slice(0, 4) : String(new Date().getFullYear());
    try {
      const row = await env.DB.prepare("SELECT COALESCE(MAX(id), 0) AS max_id FROM business_documents").first();
      const nextId = Number(row?.max_id || 0) + 1;
      return json({ success: true, documentType: "QUOTATION", documentNumber: `QTN-${year}-${String(nextId).padStart(6, "0")}`, preview: true });
    } catch (e) {
      return json({ error: "Could not generate the next quotation number.", detail: e.message }, 500);
    }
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

    const prefix = type === "QUOTATION" ? "QTN" : "INV";
    // Quotations: the number is always assigned server-side from the new
    // row id (see below), so a client-sent preview/manual value can never
    // create a duplicate. Invoices keep their existing requested-number
    // behaviour unchanged.
    const initialNumber = type === "QUOTATION" ? null : (requestedNumber || null);
    const coreValues = [
      type, initialNumber, documentDate, customerId, customerCode || null,
      customerName, contactNumber, JSON.stringify(items),
      subtotal, discount, total, advance, balance
    ];
    let insert;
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
    } catch (snapshotError) {
      // Pre-migration databases have no snapshot columns yet: fall back to
      // the original insert so document creation keeps working unchanged.
      if (!/business_name|business_phone|business_email|business_logo|no such column/i.test(String(snapshotError?.message || ""))) throw snapshotError;
      insert = await env.DB.prepare(`
        INSERT INTO business_documents (
          document_type, document_number, document_date, customer_id,
          customer_code, customer_name, contact_number, items_json,
          subtotal, discount, total, advance, balance, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SAVED')
      `).bind(...coreValues).run();
    }

    const id = insert.meta?.last_row_id;
    if (!id) throw new Error("The database did not return the saved document ID.");
    let documentNumber = initialNumber;
    if (!documentNumber) {
      // Unique by construction: derived from this row's own database id.
      // Historical rows that manually carry the same number fall back to a
      // suffixed variant instead of failing the save.
      const baseNumber = `${prefix}-${documentDate.slice(0,4)}-${String(id).padStart(6, "0")}`;
      documentNumber = baseNumber;
      for (let attempt = 1; attempt <= 100; attempt++) {
        const clash = await env.DB.prepare("SELECT id FROM business_documents WHERE document_number = ? AND id <> ?").bind(documentNumber, id).first();
        if (!clash) break;
        documentNumber = `${baseNumber}-${attempt}`;
      }
      await env.DB.prepare("UPDATE business_documents SET document_number = ? WHERE id = ?")
        .bind(documentNumber, id).run();
    }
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
