import { hashSecret, safeEqual, json, readJson } from "./_crypto.js";
import { createSession, sessionCookie, clearLegacySessionCookie, hashSessionToken } from "./_session.js";

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ error: "Database binding DB is not configured.", stage: "binding" }, 500);
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) {
    return json({ error: "SESSION_SECRET is not configured. Add a secret of at least 32 characters in Cloudflare Pages settings.", stage: "session_secret" }, 500);
  }

  const body = await readJson(request);
  const username = String(body?.username || "").trim();
  const password = String(body?.password || "");
  if (!username || !password || username.length > 100 || password.length > 200) {
    return json({ error: "Enter your username and password." }, 400);
  }

  let user;
  try {
    user = await env.DB.prepare(
      "SELECT username, password_salt, password_hash, role, is_active FROM auth_users WHERE username = ? COLLATE NOCASE LIMIT 1"
    ).bind(username).first();
  } catch (error) {
    if (!/role|is_active|no such column/i.test(String(error?.message || ""))) {
      console.error("INET_AUTH_D1_QUERY_FAILED", error?.stack || error);
      return json({ error: "Could not read the login account from the D1 database.", stage: "d1_query" }, 500);
    }
    // Pre-migration fallback: legacy accounts have no role columns and
    // behave as the active Operator (preserves the existing owner login).
    try {
      user = await env.DB.prepare(
        "SELECT username, password_salt, password_hash FROM auth_users WHERE username = ? COLLATE NOCASE LIMIT 1"
      ).bind(username).first();
      if (user) { user.role = "operator"; user.is_active = 1; }
    } catch (fallbackError) {
      console.error("INET_AUTH_D1_QUERY_FAILED", fallbackError?.stack || fallbackError);
      return json({ error: "Could not read the login account from the D1 database.", stage: "d1_query" }, 500);
    }
  }

  try {
    // Same PBKDF2-HMAC-SHA256 parameters as the account provisioning SQL.
    const salt = user?.password_salt || "0c71fd9ad5301d7b8f024b1435de7129";
    const candidate = await hashSecret(password, salt);
    if (!user || !safeEqual(candidate, user.password_hash)) {
      return json({ error: "Username or password is incorrect." }, 401);
    }
  } catch (error) {
    console.error("INET_AUTH_PASSWORD_VERIFY_FAILED", error?.stack || error);
    return json({ error: "Password verification failed on the server.", stage: "password_verify" }, 500);
  }

  // Disabled accounts cannot sign in (generic message, no account probing).
  if (Number(user?.is_active ?? 1) === 0) {
    return json({ error: "Username or password is incorrect." }, 401);
  }

  // Fail clearly instead of issuing a cookie that can never be used:
  // both session stores must exist before a session is created.
  try {
    await env.DB.prepare("SELECT COUNT(*) AS c FROM revoked_sessions").first();
    await env.DB.prepare("SELECT COUNT(*) AS c FROM app_sessions").first();
  } catch {
    return json({ error: "Session store unavailable. Run session-revocation-migration.sql and app-session-migration.sql in D1, then log in again.", stage: "session_store" }, 503);
  }

  try {
    const role = ["operator", "admin", "assistant"].includes(user.role) ? user.role : "operator";
    const token = await createSession(user.username, env.SESSION_SECRET, role);
    const appSessionId = globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16))).map(b => b.toString(16).padStart(2, "0")).join("");
    try {
      await env.DB.prepare("INSERT INTO app_sessions (token_hash, app_session_id_hash, username) VALUES (?, ?, ?)").bind(await hashSessionToken(token), await hashSessionToken(appSessionId), user.username).run();
    } catch (appSessionError) {
      // Never issue a usable session unless its app-session record was
      // confirmed saved. Log only the error message (no tokens/secrets).
      console.error("INET_AUTH_APP_SESSION_STORE_FAILED", appSessionError?.message || appSessionError);
      return json({ error: "Application session could not be created. Run app-session-migration.sql in D1, then log in again.", stage: "app_session_store" }, 503);
    }
    const headers = new Headers({
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    });
    headers.append("Set-Cookie", sessionCookie(token));
    headers.append("Set-Cookie", clearLegacySessionCookie());
    return new Response(JSON.stringify({ success: true, redirect: "/dashboard.html", role, appSessionId }), { status: 200, headers });
  } catch (error) {
    console.error("INET_AUTH_SESSION_CREATE_FAILED", error?.stack || error);
    return json({ error: "The account was verified, but the secure login session could not be created.", stage: "session_create" }, 500);
  }
}
