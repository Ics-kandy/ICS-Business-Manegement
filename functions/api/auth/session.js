import { getCookie, verifySession, isSessionRevoked, clearSessionCookie, clearLegacySessionCookie } from "./_session.js";
import { json } from "./_crypto.js";
export async function onRequestGet({ request, env }) {
  const session = await verifySession(getCookie(request), env.SESSION_SECRET);
  if (!session) return json({ authenticated: false }, 401);
  let revoked = false;
  try { revoked = await isSessionRevoked(getCookie(request), env.DB); }
  catch (e) {
    // Any revocation-check failure (missing table, locked DB,
    // connection failure) is a 503: the session cannot be proven valid.
    return json({ authenticated: false, error: "Session store unavailable. Run session-revocation-migration.sql in D1, then log in again.", code: "SESSION_STORE_UNAVAILABLE" }, 503);
  }
  if (revoked) {
    const resp = json({ authenticated: false, revoked: true }, 401);
    resp.headers.append("Set-Cookie", clearSessionCookie());
    resp.headers.append("Set-Cookie", clearLegacySessionCookie());
    return resp;
  }
  if (!env.DB) return json({ authenticated: true, username: session.username, role: session.role || "operator" });
  // Role always comes from the DB row (fresh), never trusting the token
  // claim alone. Disabled accounts are treated as signed out.
  try {
    const row = await env.DB.prepare(
      "SELECT role, is_active, sessions_valid_after FROM auth_users WHERE username = ? COLLATE NOCASE LIMIT 1"
    ).bind(session.username).first();
    if (!row) return json({ authenticated: false }, 401);
    if (Number(row.is_active ?? 1) === 0) return json({ authenticated: false }, 401);
    if (row.sessions_valid_after != null && (session.issuedAt == null || session.issuedAt < Number(row.sessions_valid_after))) return json({ authenticated: false }, 401);
    const role = ["operator", "admin", "assistant"].includes(row.role) ? row.role : "assistant";
    return json({ authenticated: true, username: session.username, role });
  } catch (e) {
    // Pre-migration fallback (no role columns yet): legacy owner = operator.
    if (/role|is_active|no such column/i.test(String(e?.message || ""))) {
      return json({ authenticated: true, username: session.username, role: session.role || "operator" });
    }
    return json({ authenticated: false }, 401);
  }
}
