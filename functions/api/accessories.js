import { loadCurrentUser, requireOperator } from "./users.js";
import { json, readJson } from "./auth/_crypto.js";

const clean = (v, m) => String(v ?? "").trim().slice(0, m);
const missing = () => json({ success: false, error: "Accessories library is not installed. Run accessories-library-migration.sql on the D1 database bound as DB." }, 503);

export const accessoryOut = a => ({
  id: a.id,
  name: a.name,
  isDefault: Number(a.is_default) === 1,
  created_at: a.created_at || null
});

export function validateAccessoryName(body) {
  const name = clean(body?.name, 100);
  if (!name) return { error: "Accessory name is required." };
  return { name };
}

export async function onRequest({ request, env }) {
  if (!env.DB) return json({ success: false, error: "D1 binding 'DB' is missing." }, 500);

  if (request.method === "GET") {
    let me;
    try { me = await loadCurrentUser(request, env); }
    catch { return json({ success: false, error: "Could not verify the current user." }, 500); }
    if (!me || !me.isActive) return json({ success: false, error: "Unauthorized. Please log in." }, 401);
    try {
      const rows = (await env.DB.prepare(
        "SELECT id, name, is_default, created_at FROM accessories ORDER BY is_default DESC, name COLLATE NOCASE"
      ).all()).results || [];
      return json({ success: true, accessories: rows.map(accessoryOut), currentUser: me });
    } catch (e) {
      if (/no such table/i.test(String(e?.message || ""))) return missing();
      return json({ success: false, error: "Could not load accessories.", detail: e.message }, 500);
    }
  }

  if (request.method === "POST") {
    const gate = await requireOperator(request, env);
    if (gate.error) return gate.error;
    const body = await readJson(request);
    const v = validateAccessoryName(body);
    if (v.error) return json({ success: false, error: v.error }, 400);
    try {
      const dup = await env.DB.prepare(
        "SELECT id FROM accessories WHERE lower(trim(name)) = lower(?) LIMIT 1"
      ).bind(v.name).first();
      if (dup) return json({ success: false, error: "That accessory already exists." }, 409);
      const r = await env.DB.prepare(
        "INSERT INTO accessories (name, is_default) VALUES (?, 0)"
      ).bind(v.name).run();
      const id = r.meta?.last_row_id;
      if (!id) throw new Error("The database did not return the new accessory ID.");
      const row = await env.DB.prepare(
        "SELECT id, name, is_default, created_at FROM accessories WHERE id = ?"
      ).bind(id).first();
      return json({ success: true, accessory: accessoryOut(row) }, 201);
    } catch (e) {
      if (/no such table/i.test(String(e?.message || ""))) return missing();
      if (/UNIQUE constraint/i.test(String(e?.message || ""))) return json({ success: false, error: "That accessory already exists." }, 409);
      return json({ success: false, error: "Could not save accessory.", detail: e.message }, 500);
    }
  }

  return json({ success: false, error: "Method not allowed." }, 405);
}
