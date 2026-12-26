import { loadCurrentUser, requireOperator } from "../users.js";
import { json, readJson } from "../auth/_crypto.js";
import { supplierOut, validateSupplier, findDuplicate, duplicateMessage } from "../suppliers.js";

const missing = () => json({ success: false, error: "Supplier storage is not installed. Run suppliers-migration.sql on the D1 database bound as DB." }, 503);
const SELECT_ONE = "SELECT id, supplier_name, contact_person, phone, alt_phone, email, address, notes, active, created_at, updated_at FROM suppliers WHERE id = ?";

async function requireReader(request, env) {
  let me;
  try { me = await loadCurrentUser(request, env); }
  catch { return { error: json({ success: false, error: "Could not verify the current user." }, 500) }; }
  if (!me || !me.isActive) return { error: json({ success: false, error: "Unauthorized. Please log in." }, 401) };
  if (me.role === "assistant") return { error: json({ success: false, error: "Assistants cannot access supplier management." }, 403) };
  return { me };
}

export async function onRequest({ request, env, params }) {
  if (!env.DB) return json({ success: false, error: "D1 binding 'DB' is missing." }, 500);
  const id = Number(params.id);
  if (!Number.isInteger(id) || id < 1) return json({ success: false, error: "Invalid supplier ID." }, 400);

  try {
    if (request.method === "GET") {
      const gate = await requireReader(request, env);
      if (gate.error) return gate.error;
      const row = await env.DB.prepare(SELECT_ONE).bind(id).first();
      if (!row) return json({ success: false, error: "Supplier was not found." }, 404);
      return json({ success: true, supplier: supplierOut(row) });
    }

    if (request.method === "PUT") {
      const gate = await requireOperator(request, env);
      if (gate.error) return gate.error;
      const existing = await env.DB.prepare(SELECT_ONE).bind(id).first();
      if (!existing) return json({ success: false, error: "Supplier was not found." }, 404);
      const body = await readJson(request);
      const v = validateSupplier(body);
      if (v.error) return json({ success: false, error: v.error }, 400);
      const dup = await findDuplicate(env, v, id);
      if (dup) return json({ success: false, error: duplicateMessage(dup) }, 409);
      const active = body?.isActive === undefined && body?.active === undefined
        ? Number(existing.active)
        : ((body.isActive ?? body.active) ? 1 : 0);
      await env.DB.prepare(
        "UPDATE suppliers SET supplier_name = ?, contact_person = ?, phone = ?, alt_phone = ?, email = ?, address = ?, notes = ?, active = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?"
      ).bind(v.supplierName, v.contactPerson || null, v.phone, v.altPhone || null, v.email || null, v.address || null, v.notes || null, active, id).run();
      const row = await env.DB.prepare(SELECT_ONE).bind(id).first();
      return json({ success: true, supplier: supplierOut(row) });
    }

    if (request.method === "DELETE") {
      // Safe deletion: suppliers are deactivated, never hard-deleted, so
      // historical purchase references stay intact.
      const gate = await requireOperator(request, env);
      if (gate.error) return gate.error;
      const existing = await env.DB.prepare(SELECT_ONE).bind(id).first();
      if (!existing) return json({ success: false, error: "Supplier was not found." }, 404);
      if (Number(existing.active) === 0) return json({ success: true, alreadyInactive: true, message: "Supplier is already inactive.", supplier: supplierOut(existing) });
      const result = await env.DB.prepare(
        "UPDATE suppliers SET active = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?"
      ).bind(id).run();
      if (!(result.meta?.changes > 0)) return json({ success: false, error: "Supplier was not found." }, 404);
      const row = await env.DB.prepare(SELECT_ONE).bind(id).first();
      return json({ success: true, message: "Supplier deactivated.", supplier: supplierOut(row) });
    }

    return json({ success: false, error: "Method not allowed." }, 405);
  } catch (e) {
    if (/no such table/i.test(String(e?.message || ""))) return missing();
    if (/UNIQUE constraint/i.test(String(e?.message || ""))) return json({ success: false, error: "A supplier with this name or phone number already exists." }, 409);
    return json({ success: false, error: "Supplier request failed.", detail: e.message }, 500);
  }
}
