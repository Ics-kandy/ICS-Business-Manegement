import { hashSecret, safeEqual, json, readJson } from "./_crypto.js";
import { createSession, sessionCookie } from "./_session.js";

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ error: "Database binding DB is not configured." }, 500);
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) return json({ error: "SESSION_SECRET is not configured. Add a secret of at least 32 characters in Cloudflare Pages settings." }, 500);
  const body = await readJson(request);
  const username = String(body?.username || "").trim();
  const password = String(body?.password || "");
  if (!username || !password || username.length > 100 || password.length > 200) return json({ error: "Enter your username and password." }, 400);

  try {
    const user = await env.DB.prepare("SELECT username, password_salt, password_hash FROM auth_users WHERE username = ? COLLATE NOCASE LIMIT 1").bind(username).first();
    // Perform a hash even for an unknown username to reduce obvious timing differences.
    const salt = user?.password_salt || "0c71fd9ad5301d7b8f024b1435de7129";
    const candidate = await hashSecret(password, salt);
    if (!user || !safeEqual(candidate, user.password_hash)) return json({ error: "Username or password is incorrect." }, 401);

    const token = await createSession(user.username, env.SESSION_SECRET);
    return new Response(JSON.stringify({ success: true, redirect: "dashboard.html" }), {
      status: 200,
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Set-Cookie": sessionCookie(token), "X-Content-Type-Options": "nosniff" }
    });
  } catch (error) {
    return json({ error: "Login could not be completed. Check the D1 database and try again." }, 500);
  }
}
