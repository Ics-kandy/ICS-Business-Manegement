
import { hashSecret, safeEqual, json, readJson } from "./_crypto.js";
import { createSession, sessionCookie } from "./_session.js";

export async function onRequestPost({ request, env }) {
  // 1. Check D1 database binding
  if (!env.DB) {
    return json({
      error: "Database binding DB is not configured.",
      stage: "binding"
    }, 500);
  }

  // 2. Check session secret
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) {
    return json({
      error: "SESSION_SECRET is not configured.",
      stage: "session_secret"
    }, 500);
  }

  // 3. Read login details
  const body = await readJson(request);
  const username = String(body?.username || "").trim();
  const password = String(body?.password || "");

  if (
    !username ||
    !password ||
    username.length > 100 ||
    password.length > 200
  ) {
    return json({
      error: "Enter your username and password.",
      stage: "input"
    }, 400);
  }

  // 4. Find user in D1 database
  let user;

  try {
    user = await env.DB.prepare(
      `SELECT username, password_salt, password_hash
       FROM auth_users
       WHERE username = ? COLLATE NOCASE
       LIMIT 1`
    )
      .bind(username)
      .first();

  } catch (error) {
    console.error(
      "INET_AUTH_D1_QUERY_FAILED",
      error?.stack || error
    );

    return json({
      error: "Could not read the login account from D1.",
      stage: "d1_query",
      debug: {
        name: error?.name || "UnknownError",
        message: error?.message || String(error)
      }
    }, 500);
  }

  // 5. Verify password
  try {
    if (!user) {
      return json({
        error: "Username or password is incorrect."
      }, 401);
    }

    if (!user.password_salt || !user.password_hash) {
      throw new Error("Password salt or hash is missing in D1.");
    }

    const candidate = await hashSecret(
      password,
      user.password_salt
    );

    if (!safeEqual(candidate, user.password_hash)) {
      return json({
        error: "Username or password is incorrect."
      }, 401);
    }

  } catch (error) {
    console.error(
      "INET_AUTH_PASSWORD_VERIFY_FAILED",
      error?.stack || error
    );

    return json({
      error: "Password verification failed.",
      stage: "password_verify",
      debug: {
        name: error?.name || "UnknownError",
        message: error?.message || String(error)
      }
    }, 500);
  }

  // 6. Create secure login session
  try {
    const token = await createSession(
      user.username,
      env.SESSION_SECRET
    );

    return new Response(
      JSON.stringify({
        success: true,
        redirect: "/dashboard.html"
      }),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "Set-Cookie": sessionCookie(token),
          "X-Content-Type-Options": "nosniff"
        }
      }
    );

  } catch (error) {
    console.error(
      "INET_AUTH_SESSION_CREATE_FAILED",
      error?.stack || error
    );

    return json({
      error: "The account was verified, but the secure login session could not be created.",
      stage: "session_create",
      debug: {
        name: error?.name || "UnknownError",
        message: error?.message || String(error)
      }
    }, 500);
  }
}
