import { requireOperator } from "../users.js";
import { json } from "../auth/_crypto.js";
import { accessoryOut } from "../accessories.js";

const missing = () => json({ success: false, error: "Accessories library is not installed. Run accessories-library-migration.sql on the D1 database bound as DB." }, 503);

export async function onRequest({ request, env, params }) {
  if (!env.DB) return json({ success: false, error: "D1 binding 'DB' is missing." }, 500);
  const id = Number(params.id);
  if (!Number.isInteger(id) || id < 1) return json({ success: false, error: "Invalid accessory ID." }, 400);
  if (request.method !== "DELETE") return json({ success: false, error: "Method not allowed." }, 405);

  const gate = await requireOperator(request, env);
  if (gate.error) return gate.error;
  try {
    const row = await env.DB.prepare(
      "SELECT id, name, is_default, created_at FROM accessories WHERE id = ?"
    ).bind(id).first();
    if (!row) return json({ success: false, error: "Accessory was not found." }, 404);
    if (Number(row.is_default) === 1) return json({ success: false, error: "Default accessories cannot be removed." }, 400);
    // Only the shared option is removed. Accessory names already saved on
    // customer/device records are historical data and are never touched.
    await env.DB.prepare("DELETE FROM accessories WHERE id = ?").bind(id).run();
    return json({ success: true, message: "Accessory removed from shared options.", accessory: accessoryOut(row) });
  } catch (e) {
    if (/no such table/i.test(String(e?.message || ""))) return missing();
    return json({ success: false, error: "Could not remove accessory.", detail: e.message }, 500);
  }
}
