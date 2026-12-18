import { getCookie, verifySession } from "../auth/_session.js";

// POST /api/receipts/share  (authenticated)
// Generates the collection-receipt PDF server-side, stores the binary in
// D1 (receipt_shares) behind an unguessable token and returns the public
// path. Re-sharing the same receipt content reuses the existing live link.

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});
const clean = (v, m) => String(v ?? "").trim().slice(0, m);

// Mirror of the settings API defaults, used only when app_settings has no
// stored profile row yet. A failed profile query propagates as an error
// instead of silently falling back (see loadShareProfile).
const DEFAULT_BUSINESS_PROFILE = {
  businessName: "INET COMPUTER SYSTEMS",
  phone: "077 236 3599",
  email: "mail4inets@gmail.com",
  logo: ""
};

async function loadShareProfile(DB) {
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
    businessName: clean(profile.businessName, 100) || DEFAULT_BUSINESS_PROFILE.businessName,
    phone: clean(profile.phone, 40),
    email: clean(profile.email, 160)
  };
}

function randomToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function pdfEscape(text) {
  return String(text ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)")
    .replace(/[^\x20-\x7E]/g, "?");
}
function wrapText(text, width = 92) {
  const words = String(text ?? "").split(/\s+/).filter(Boolean);
  const lines = [];
  let current = "";
  for (const word of words) {
    if (!current) current = word;
    else if ((current + " " + word).length <= width) current += " " + word;
    else { lines.push(current); current = word; }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [""];
}

export function buildReceiptPdf({ profile, customer, device, accessories, receiptRef, dateLabel }) {
  const ops = [];
  let y = 800;
  const text = (value, { bold = false, size = 11, gap = 6 } = {}) => {
    ops.push(`BT /${bold ? "F2" : "F1"} ${size} Tf 1 0 0 1 48 ${y} Tm (${pdfEscape(value)}) Tj ET`);
    y -= size + gap;
  };
  const rule = () => { ops.push(`48 ${y + 8} m 547 ${y + 8} l 1 w S`); y -= 12; };

  text(profile.businessName || "INET COMPUTER SYSTEMS", { bold: true, size: 16, gap: 4 });
  text(`Phone: ${profile.phone || "-"}   Email: ${profile.email || "-"}`, { size: 10, gap: 2 });
  rule();
  text("PRODUCT COLLECTION RECEIPT", { bold: true, size: 15, gap: 8 });
  text(`Receipt ID: ${receiptRef}`, { gap: 2 });
  text(`Date: ${dateLabel}`, { gap: 10 });
  text("Customer Details", { bold: true, size: 12, gap: 4 });
  text(`Customer Name: ${customer.customer_name || "-"}`);
  text(`Contact Number: ${customer.contact_number || "-"}`);
  if (customer.second_phone) text(`Other Number: ${customer.second_phone}`);
  if (customer.nic) text(`NIC / ID: ${customer.nic}`);
  text(`Business Type: ${customer.business_type || "-"}`);
  if (customer.subcategory) text(`Service: ${customer.subcategory}`);
  y -= 6;
  text("Device Details", { bold: true, size: 12, gap: 4 });
  const deviceLine = [device.deviceType, device.brand, device.model].filter(Boolean).join(" ");
  text(`Product: ${deviceLine || "-"}`);
  if (device.serialNumber) text(`Serial Number: ${device.serialNumber}`);
  if (device.fault) for (const line of wrapText(`Fault / Required Work: ${device.fault}`)) text(line);
  y -= 6;
  text("Accessories Received", { bold: true, size: 12, gap: 4 });
  if (accessories.length) for (const a of accessories) text(`- ${a}`);
  else text("No accessories specified");
  y -= 10;
  rule();
  for (const line of wrapText("Terms: Please bring this receipt when collecting your device. Uncollected devices and items should be collected within the period stated on the original receipt.", 92)) text(line, { size: 9, gap: 3 });
  y -= 4;
  text("Thank you for choosing " + (profile.businessName || "INET COMPUTER SYSTEMS"), { size: 9 });

  const content = ops.join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefStart = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += `${String(off).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
  return new TextEncoder().encode(pdf);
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

  try {
    const customer = await env.DB.prepare(
      "SELECT * FROM customers WHERE customer_code = ? OR CAST(id AS TEXT) = ? LIMIT 1"
    ).bind(customerCode, customerCode).first();
    if (!customer) return json({ success: false, error: "Customer not found." }, 404);
    const receiptRef = customer.customer_code || String(customer.id);

    const seen = new Set();
    const accessories = (Array.isArray(data.accessories) ? data.accessories : [])
      .map(x => clean(x, 100))
      .filter(x => { const k = x.toLocaleLowerCase(); if (!k || seen.has(k)) return false; seen.add(k); return true; })
      .slice(0, 50);
    const device = {
      deviceType: clean(data?.device?.deviceType, 100),
      brand: clean(data?.device?.brand, 100),
      model: clean(data?.device?.model, 100),
      serialNumber: clean(data?.device?.serialNumber, 100),
      fault: clean(data?.device?.fault, 1000)
    };

    const profile = await loadShareProfile(env.DB);
    const dateLabel = new Date().toLocaleString("en-GB");
    const pdfBytes = buildReceiptPdf({ profile, customer, device, accessories, receiptRef, dateLabel });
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
        expiresAt: existing.expires_at, reused: true
      });
    }

    const token = randomToken();
    await env.DB.prepare(
      "INSERT INTO receipt_shares (token, receipt_ref, pdf_data, pdf_hash, expires_at, created_by) VALUES (?, ?, ?, ?, ?, ?)"
    ).bind(token, receiptRef, pdfBytes, pdfHash, expiresAt, session.username).run();
    return json({
      success: true, token,
      path: `/api/receipts/share/${token}`,
      expiresAt, reused: false
    }, 201);
  } catch (e) {
    if (/no such table: receipt_shares/i.test(String(e?.message || ""))) {
      return json({ success: false, error: "Receipt sharing is not ready. Run receipt-shares-migration.sql on the D1 database bound as DB." }, 500);
    }
    if (/no such table: app_settings/i.test(String(e?.message || ""))) {
      return json({ success: false, error: "Business profile is unavailable. Run settings-migration.sql on the D1 database bound as DB." }, 500);
    }
    return json({ success: false, error: "Could not create the receipt share link.", detail: e.message }, 500);
  }
}
