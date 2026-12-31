import { getCookie, verifySession } from "../auth/_session.js";

// POST /api/receipts/share  (authenticated)
// Stores a browser-generated receipt PDF (base64) in D1 behind an
// unguessable token and returns the public path. The PDF is rendered by
// the browser from the real receipt DOM (Sinhala fonts, logo and print
// layout preserved), so the stored file matches the printed receipt.
// Re-sharing identical PDF content for the same receipt reuses the link.

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});
const clean = (v, m) => String(v ?? "").trim().slice(0, m);
const MAX_PDF_BYTES = 4000000;

// Normalize a saved Sri Lankan mobile number to international format for
// wa.me links (country code 94, no trunk 0). Accepts forms such as
// 0771234567, +94 77 123 4567, 0094771234567 and bare 77xxxxxxx numbers;
// returns null when the number is not a plausible SL mobile.
export function normalizeSriLankaPhone(raw) {
  let digits = String(raw ?? "").replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("0094")) digits = digits.slice(2);
  else if (digits.startsWith("94") && digits.length >= 10) { /* already international */ }
  else if (digits.startsWith("0")) digits = "94" + digits.slice(1);
  else if (digits.startsWith("7")) digits = "94" + digits;
  else return null;
  const subscriber = digits.slice(2);
  if (!/^7\d{7,8}$/.test(subscriber)) return null;
  return digits;
}

function randomToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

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
  if (!customerCode) return json({ success: false, error: "A saved customer reference is required to create a share link." }, 400);
  const pdfBytes = decodeBase64ToBytes(data?.pdfBase64);
  if (!pdfBytes) return json({ success: false, error: "A valid generated PDF is required to create a share link." }, 400);
  if (pdfBytes.length > MAX_PDF_BYTES) return json({ success: false, error: "Generated PDF is too large to share." }, 413);
  const isPdf = pdfBytes.length >= 5 && pdfBytes[0] === 0x25 && pdfBytes[1] === 0x50 && pdfBytes[2] === 0x44 && pdfBytes[3] === 0x46 && pdfBytes[4] === 0x2d;
  if (!isPdf || pdfBytes.length < 100) return json({ success: false, error: "Uploaded file is not a valid PDF." }, 400);

  try {
    const customer = await env.DB.prepare(
      "SELECT * FROM customers WHERE customer_code = ? OR CAST(id AS TEXT) = ? LIMIT 1"
    ).bind(customerCode, customerCode).first();
    if (!customer) return json({ success: false, error: "Customer not found." }, 404);
    const receiptRef = customer.customer_code || String(customer.id);
    // WhatsApp destination comes from the saved D1 customer record.
    const customerName = clean(customer.customer_name, 160);
    const whatsappPhone = normalizeSriLankaPhone(customer.contact_number);
    const pdfHash = await sha256Hex(pdfBytes);
    const nowIso = new Date().toISOString();

    let expiresAt = null;
    const days = Number(data?.expiresInDays);
    if (Number.isInteger(days) && days >= 1 && days <= 90) {
      expiresAt = new Date(Date.now() + days * 86400000).toISOString();
    }

    const existing = await env.DB.prepare(
      "SELECT token, expires_at FROM receipt_shares WHERE receipt_ref = ? AND pdf_hash = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?) ORDER BY id DESC LIMIT 1"
    ).bind(receiptRef, pdfHash, nowIso).first();
    if (existing) {
      return json({
        success: true, token: existing.token,
        path: `/api/receipts/share/${existing.token}`,
        expiresAt: existing.expires_at, reused: true,
        customerName, whatsappPhone
      });
    }

    const token = randomToken();
    await env.DB.prepare(
      "INSERT INTO receipt_shares (token, receipt_ref, pdf_data, pdf_hash, expires_at, created_by) VALUES (?, ?, ?, ?, ?, ?)"
    ).bind(token, receiptRef, pdfBytes, pdfHash, expiresAt, session.username).run();
    return json({
      success: true, token,
      path: `/api/receipts/share/${token}`,
      expiresAt, reused: false,
      customerName, whatsappPhone
    }, 201);
  } catch (e) {
    if (/no such table: receipt_shares/i.test(String(e?.message || ""))) {
      return json({ success: false, error: "Receipt sharing is not ready. Run receipt-shares-migration.sql on the D1 database bound as DB." }, 500);
    }
    return json({ success: false, error: "Could not create the receipt share link.", detail: e.message }, 500);
  }
}
