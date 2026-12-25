const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});

const cleanText = (value, max = 200) => String(value ?? "").trim().slice(0, max);
const roundMoney = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

export async function onRequest({ request, env }) {
  if (!env.DB) return json({ error: "D1 binding 'DB' is missing." }, 500);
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

    const prefix = type === "QUOTATION" ? "QTN" : "INV";
    const initialNumber = requestedNumber || null;
    const insert = await env.DB.prepare(`
      INSERT INTO business_documents (
        document_type, document_number, document_date, customer_id,
        customer_code, customer_name, contact_number, items_json,
        subtotal, discount, total, advance, balance, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SAVED')
    `).bind(
      type, initialNumber, documentDate, customerId, customerCode || null,
      customerName, contactNumber, JSON.stringify(items),
      subtotal, discount, total, advance, balance
    ).run();

    const id = insert.meta?.last_row_id;
    if (!id) throw new Error("The database did not return the saved document ID.");
    const documentNumber = initialNumber || `${prefix}-${documentDate.slice(0,4)}-${String(id).padStart(6, "0")}`;
    if (!initialNumber) {
      await env.DB.prepare("UPDATE business_documents SET document_number = ? WHERE id = ?")
        .bind(documentNumber, id).run();
    }
    const saved = await env.DB.prepare(`
      SELECT id, document_type, document_number, document_date, customer_code,
             customer_name, contact_number, subtotal, discount, total, advance,
             balance, status, created_at
      FROM business_documents WHERE id = ?
    `).bind(id).first();
    return json({ success: true, message: `${type === "QUOTATION" ? "Quotation" : "Invoice"} saved successfully.`, document: saved }, 201);
  } catch (error) {
    if (/UNIQUE constraint failed/i.test(error.message || "")) {
      return json({ error: "This document number already exists. Please use a different number." }, 409);
    }
    return json({ error: "Could not save the document to D1.", detail: error.message }, 500);
  }
}
