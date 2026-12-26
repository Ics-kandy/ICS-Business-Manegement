import { loadCurrentUser, requireOperator } from "./users.js";
import { json, readJson } from "./auth/_crypto.js";

const clean = (v, m) => String(v ?? "").trim().slice(0, m);
const digits = v => String(v ?? "").replace(/\D/g, "");
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const missing = () => json({ success: false, error: "Supplier storage is not installed. Run suppliers-migration.sql on the D1 database bound as DB." }, 503);

export const supplierOut = s => ({
  id: s.id,
  supplierName: s.supplier_name,
  contactPerson: s.contact_person || "",
  phone: s.phone,
  altPhone: s.alt_phone || "",
  email: s.email || "",
  address: s.address || "",
  notes: s.notes || "",
  isActive: Number(s.active) === 1,
  created_at: s.created_at || null,
  updated_at: s.updated_at || null
});

const PHONE_RE = /^[+0-9][\d\s\-()]{6,29}$/;
const validPhone = v => PHONE_RE.test(v) && digits(v).length >= 7 && digits(v).length <= 15;

export function validateSupplier(body) {
  const supplierName = clean(body?.supplierName, 120);
  const phone = clean(body?.phone, 30);
  const altPhone = clean(body?.altPhone, 30);
  const email = clean(body?.email, 120);
  if (!supplierName) return { error: "Supplier name is required." };
  if (!phone) return { error: "Phone number is required." };
  if (!validPhone(phone)) return { error: "Enter a valid phone number." };
  if (altPhone && !validPhone(altPhone)) return { error: "Enter a valid alternative phone number." };
  if (email && !EMAIL_RE.test(email)) return { error: "Enter a valid email address." };
  return {
    supplierName,
    contactPerson: clean(body?.contactPerson, 80),
    phone,
    altPhone,
    email,
    address: clean(body?.address, 300),
    notes: clean(body?.notes, 1000)
  };
}

export async function findDuplicate(env, candidate, excludeId = null) {
  const rows = (await env.DB.prepare(
    "SELECT id, supplier_name, phone, active FROM suppliers"
  ).all()).results || [];
  const nameKey = candidate.supplierName.toLowerCase();
  const phoneDigits = digits(candidate.phone);
  const byPhone = rows.find(r =>
    Number(r.id) !== Number(excludeId) && phoneDigits && digits(r.phone) === phoneDigits
  );
  if (byPhone) return { type: Number(byPhone.active) === 1 ? "phone" : "phone-inactive", supplier: byPhone };
  const byName = rows.find(r =>
    Number(r.id) !== Number(excludeId) && Number(r.active) === 1 &&
    String(r.supplier_name || "").trim().toLowerCase() === nameKey
  );
  return byName ? { type: "name", supplier: byName } : null;
}

export function duplicateMessage(match) {
  return match?.type === "phone-inactive"
    ? "A supplier with this phone number already exists but is inactive. Reactivate it from the supplier list instead."
    : "A supplier with this name or phone number already exists.";
}

export async function onRequest({ request, env }) {
  if (!env.DB) return json({ success: false, error: "D1 binding 'DB' is missing." }, 500);

  if (request.method === "GET") {
    let me;
    try { me = await loadCurrentUser(request, env); }
    catch { return json({ success: false, error: "Could not verify the current user." }, 500); }
    if (!me || !me.isActive) return json({ success: false, error: "Unauthorized. Please log in." }, 401);
    if (me.role === "assistant") return json({ success: false, error: "Assistants cannot access supplier management." }, 403);
    try {
      const rows = (await env.DB.prepare(
        "SELECT id, supplier_name, contact_person, phone, alt_phone, email, address, notes, active, created_at, updated_at FROM suppliers ORDER BY supplier_name COLLATE NOCASE"
      ).all()).results || [];
      return json({ success: true, suppliers: rows.map(supplierOut), currentUser: me });
    } catch (e) {
      if (/no such table/i.test(String(e?.message || ""))) return missing();
      return json({ success: false, error: "Could not load suppliers.", detail: e.message }, 500);
    }
  }

  if (request.method === "POST") {
    const gate = await requireOperator(request, env);
    if (gate.error) return gate.error;
    const body = await readJson(request);
    const v = validateSupplier(body);
    if (v.error) return json({ success: false, error: v.error }, 400);
    try {
      const dup = await findDuplicate(env, v);
      if (dup) return json({ success: false, error: duplicateMessage(dup) }, 409);
      const r = await env.DB.prepare(
        "INSERT INTO suppliers (supplier_name, contact_person, phone, alt_phone, email, address, notes) VALUES (?, ?, ?, ?, ?, ?, ?)"
      ).bind(v.supplierName, v.contactPerson || null, v.phone, v.altPhone || null, v.email || null, v.address || null, v.notes || null).run();
      const id = r.meta?.last_row_id;
      if (!id) throw new Error("The database did not return the new supplier ID.");
      const row = await env.DB.prepare(
        "SELECT id, supplier_name, contact_person, phone, alt_phone, email, address, notes, active, created_at, updated_at FROM suppliers WHERE id = ?"
      ).bind(id).first();
      return json({ success: true, supplier: supplierOut(row) }, 201);
    } catch (e) {
      if (/no such table/i.test(String(e?.message || ""))) return missing();
      if (/UNIQUE constraint/i.test(String(e?.message || ""))) return json({ success: false, error: "A supplier with this name or phone number already exists." }, 409);
      return json({ success: false, error: "Could not save supplier.", detail: e.message }, 500);
    }
  }

  return json({ success: false, error: "Method not allowed." }, 405);
}
