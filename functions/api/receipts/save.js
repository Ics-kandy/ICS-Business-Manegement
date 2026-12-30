import { getCookie, verifySession } from "../auth/_session.js";

// POST /api/receipts/save  (authenticated)
// Privately stores a browser-generated collection receipt PDF in D1.
// Unlike POST /api/receipts/share, this NEVER creates or returns a public
// share token/link: the row is stored with a deterministic internal
// sentinel derived from the PDF hash, which is never disclosed to clients.
// Identical content for the same customer reuses the existing row, so
// repeated saves do not create duplicates.

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});
const clean = (v, m) => String(v ?? "").trim().slice(0, m);
const MAX_PDF_BYTES = 4000000;

function decodeBase64ToBytes(value) {
  const compact = String(value ?? "").replace(/\s+/g, "");
  if (!compact || !/^[A-Za-z0-9+/]+={0,2}$/.test(compact) || compact.length % 4 === 1) return null;
  try {
    const binary = atob(compact);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch { return null; }
}

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}

export async function onRequest({ request, env }) {
  if (!env.DB) return json({ success: false, error: "D1 binding 'DB' is missing." }, 500);
  if (request.method !== "POST") return json({ success: false, error: "Method not allowed." }, 405);
  const session = await verifySession(getCookie(request), env.SESSION_SECRET);
  if (!session) return json({ success: false, error: "Unauthorized. Please log in." }, 401);

  let data;
  try { data = await request.json(); } catch { return json({ success: false, error: "Invalid JSON request." }, 400); }
  const customerCode = clean(data?.customerCode || data?.receiptRef, 40);
  if (!customerCode) return json({ success: false, error: "A saved customer reference is required to save a collection receipt." }, 400);
  const pdfBytes = decodeBase64ToBytes(data?.pdfBase64);
  if (!pdfBytes) return json({ success: false, error: "A valid generated PDF is required to save a collection receipt." }, 400);
  if (pdfBytes.length > MAX_PDF_BYTES) return json({ success: false, error: "Generated PDF is too large to save." }, 413);
  const isPdf = pdfBytes.length >= 5 && pdfBytes[0] === 0x25 && pdfBytes[1] === 0x50 && pdfBytes[2] === 0x44 && pdfBytes[3] === 0x46 && pdfBytes[4] === 0x2d;
  if (!isPdf || pdfBytes.length < 100) return json({ success: false, error: "Uploaded file is not a valid PDF." }, 400);

  try {
    const customer = await env.DB.prepare(
      "SELECT * FROM customers WHERE customer_code = ? OR CAST(id AS TEXT) = ? LIMIT 1"
    ).bind(customerCode, customerCode).first();
    if (!customer) return json({ success: false, error: "Customer not found." }, 404);
    const receiptRef = customer.customer_code || String(customer.id);
    const pdfHash = await sha256Hex(pdfBytes);

    const existing = await env.DB.prepare(
      "SELECT id FROM receipt_shares WHERE receipt_ref = ? AND pdf_hash = ? ORDER BY id DESC LIMIT 1"
    ).bind(receiptRef, pdfHash).first();
    if (existing) {
      return json({ success: true, saved: true, reused: true });
    }

    const privateToken = `private-${pdfHash}`;
    await env.DB.prepare(
      "INSERT INTO receipt_shares (token, receipt_ref, pdf_data, pdf_hash, expires_at, created_by) VALUES (?, ?, ?, ?, ?, ?)"
    ).bind(privateToken, receiptRef, pdfBytes, pdfHash, null, session.username).run();
    return json({ success: true, saved: true, reused: false }, 201);
  } catch (e) {
    if (/no such table: receipt_shares/i.test(String(e?.message || ""))) {
      return json({ success: false, error: "Receipt saving is not ready. Run receipt-shares-migration.sql on the D1 database bound as DB." }, 500);
    }
    if (/UNIQUE constraint/i.test(String(e?.message || ""))) {
      return json({ success: true, saved: true, reused: true });
    }
    return json({ success: false, error: "Could not save the collection receipt.", detail: e.message }, 500);
  }
}
