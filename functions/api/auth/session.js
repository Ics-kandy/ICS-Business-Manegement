import { getCookie, verifySession } from "./_session.js";
import { json } from "./_crypto.js";
export async function onRequestGet({ request, env }) {
  const session = await verifySession(getCookie(request), env.SESSION_SECRET);
  return session ? json({ authenticated: true, username: session.username }) : json({ authenticated: false }, 401);
}
