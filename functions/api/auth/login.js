
import {
  hashSecret,
  safeEqual,
  json,
  readJson
} from "./_crypto.js";

import {
  createSession,
  sessionCookie
} from "./_session.js";

export async function onRequestPost({ request, env }) {
  if (!env.DB) {
    return json({
      error: "Database binding DB is not configured."
    }, 500);
  }

  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) {
    return json({
      error: "SESSION_SECRET is not configured."
    }, 500);
  }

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
      error: "Enter your username and password."
    }, 400);
  }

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
    console.error("INET_AUTH_D1_QUERY_FAILED", error);
    return json({
      error: "Could not read login account."
    }, 500);
  }

  try {
    if (!user) {
      return json({
        error: "Username or password is incorrect."
      }, 401);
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
    console.error("INET_AUTH_PASSWORD_VERIFY_FAILED", error);
    return json({
      error: "Password verification failed on the server."
    }, 500);
  }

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
    console.error("INET_AUTH_SESSION_CREATE_FAILED", error);

    return json({
      error: "Secure login session could not be created."
    }, 500);
  }
}
