import { clearSessionCookie, clearLegacySessionCookie, getCookie, verifySession, revokeSession, hashSessionToken } from "./_session.js";

export async function onRequestPost({ request, env }) {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  headers.append("Set-Cookie", clearSessionCookie());
  headers.append("Set-Cookie", clearLegacySessionCookie());

  const token = getCookie(request);
  const session = token ? await verifySession(token, env.SESSION_SECRET) : null;
  if (session && env.DB) {
    try { await env.DB.prepare("DELETE FROM app_sessions WHERE token_hash = ?").bind(await hashSessionToken(token)).run(); } catch {}
    try {
      await revokeSession(token, env.DB, session.username);
    } catch (e) {
      // Revocation table missing/unavailable: the cookie is still cleared
      // on this device, but say so plainly instead of claiming the server
      // session was invalidated. Run session-revocation-migration.sql.
      return new Response(JSON.stringify({ success: false, error: "Signed out on this device, but server-side session revocation is unavailable. Run session-revocation-migration.sql in D1.", revocationUnavailable: true }), {
        status: 500,
        headers
      });
    }
  }
  return new Response(JSON.stringify({ success: true }), { status: 200, headers });
}
