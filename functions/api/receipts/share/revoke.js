import { getCookie, verifySession } from "../../auth/_session.js";

// POST /api/receipts/share/revoke  (authenticated, role-checked by middleware)
// Body: { "token": "..." } — revokes the public link (subsequent GETs 404).
export async function onRequest({ request, env }) {
  const json = (data, status = 200) => new Response(JSON.stringify(data), {
    status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
  if (!env.DB) return json({ success: false, error: "D1 binding 'DB' is missing." }, 500);
  if (request.method !== "POST") return json({ success: false, error: "Method not allowed." }, 405);
  const session = await verifySession(getCookie(request), env.SESSION_SECRET);
  if (!session) return json({ success: false, error: "Unauthorized. Please log in." }, 401);
  let data;
  try { data = await request.json(); } catch { return json({ success: false, error: "Invalid JSON request." }, 400); }
  const token = String(data?.token || "").trim();
  if (!/^[A-Za-z0-9_-]{20,80}$/.test(token)) return json({ success: false, error: "Invalid token." }, 400);
  try {
    const row = await env.DB.prepare("SELECT id FROM receipt_shares WHERE token = ? LIMIT 1").bind(token).first();
    if (!row) return json({ success: false, error: "Link not found." }, 404);
    await env.DB.prepare(
      "UPDATE receipt_shares SET revoked_at = ? WHERE token = ? AND revoked_at IS NULL"
    ).bind(new Date().toISOString(), token).run();
    return json({ success: true, message: "Share link revoked." });
  } catch (e) {
    if (/no such table: receipt_shares/i.test(String(e?.message || ""))) {
      return json({ success: false, error: "Receipt sharing is not ready. Run receipt-shares-migration.sql on the D1 database bound as DB." }, 500);
    }
    return json({ success: false, error: "Could not revoke the share link.", detail: e.message }, 500);
  }
}
