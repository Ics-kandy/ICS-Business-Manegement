import { getCookie, verifySession, isSessionRevoked } from "./auth/_session.js";
import { hashSecret, randomSalt, json, readJson } from "./auth/_crypto.js";

export const USER_ROLES = ["operator", "admin", "assistant"];
const USERNAME_RE = /^[A-Za-z0-9._-]{3,50}$/;

function clean(v, m) { return String(v ?? "").trim().slice(0, m); }
function isColumnError(e) { return /role|is_active|no such column/i.test(String(e?.message || "")); }

export function migrationMissing() {
  return json({ success: false, error: "User roles are not available yet. Run user-management-migration.sql on the D1 database bound as DB." }, 500);
}

// Resolve the signed-in user from the DB on every request (server-side role
// check). Pre-migration databases have no role columns: the single legacy
// owner account is treated as an active operator so login keeps working.
export async function loadCurrentUser(request, env) {
  const session = await verifySession(getCookie(request), env.SESSION_SECRET);
  if (!session) return null;
  try {
    if (await isSessionRevoked(getCookie(request), env.DB)) return null;
  } catch (revokeError) {
    if (/no such table/i.test(String(revokeError?.message || ""))) return null;
    throw revokeError;
  }
  try {
    const row = await env.DB.prepare(
      "SELECT id, username, role, is_active, sessions_valid_after FROM auth_users WHERE username = ? COLLATE NOCASE LIMIT 1"
    ).bind(session.username).first();
    if (!row) return null;
    if (row.sessions_valid_after != null && (session.issuedAt == null || session.issuedAt < Number(row.sessions_valid_after))) return null;
    return {
      id: row.id, username: row.username,
      role: USER_ROLES.includes(row.role) ? row.role : "assistant",
      isActive: Number(row.is_active || 0) === 1
    };
  } catch (e) {
    if (!isColumnError(e)) throw e;
    const row = await env.DB.prepare(
      "SELECT id, username FROM auth_users WHERE username = ? COLLATE NOCASE LIMIT 1"
    ).bind(session.username).first();
    if (!row) return null;
    return { id: row.id, username: row.username, role: "operator", isActive: true };
  }
}

export async function requireOperator(request, env) {
  if (!env.DB) return { error: json({ success: false, error: "D1 binding 'DB' is missing." }, 500) };
  let me;
  try { me = await loadCurrentUser(request, env); }
  catch { return { error: json({ success: false, error: "Could not verify the current user." }, 500) }; }
  if (!me || !me.isActive) return { error: json({ success: false, error: "Unauthorized. Please log in." }, 401) };
  if (me.role !== "operator") return { error: json({ success: false, error: "Only an Operator can manage users." }, 403) };
  return { me };
}

const publicUser = u => ({
  id: u.id, username: u.username,
  role: USER_ROLES.includes(u.role) ? u.role : "assistant",
  isActive: u.is_active === undefined ? true : Number(u.is_active || 0) === 1,
  created_at: u.created_at || null, updated_at: u.updated_at || null
});

export async function onRequest({ request, env }) {
  if (!env.DB) return json({ success: false, error: "D1 binding 'DB' is missing." }, 500);

  if (request.method === "GET") {
    // View users: Operator and Admin (view-only). Assistant is denied.
    let me;
    try { me = await loadCurrentUser(request, env); }
    catch { return json({ success: false, error: "Could not verify the current user." }, 500); }
    if (!me || !me.isActive) return json({ success: false, error: "Unauthorized. Please log in." }, 401);
    if (me.role === "assistant") return json({ success: false, error: "Assistants cannot access user management." }, 403);
    let rows;
    try {
      rows = (await env.DB.prepare(
        "SELECT id, username, role, is_active, created_at, updated_at FROM auth_users ORDER BY username COLLATE NOCASE"
      ).all()).results || [];
    } catch (e) {
      if (!isColumnError(e)) return json({ success: false, error: "Could not load users.", detail: e.message }, 500);
      rows = (await env.DB.prepare(
        "SELECT id, username, created_at, updated_at FROM auth_users ORDER BY username COLLATE NOCASE"
      ).all()).results || [];
    }
    return json({ success: true, users: rows.map(publicUser), currentUser: me });
  }

  if (request.method === "POST") {
    const gate = await requireOperator(request, env);
    if (gate.error) return gate.error;
    const body = await readJson(request);
    const username = clean(body?.username, 50);
    const password = String(body?.password || "");
    const role = clean(body?.role, 20) || "assistant";
    if (!USERNAME_RE.test(username)) return json({ success: false, error: "Username must be 3-50 characters (letters, numbers, dot, underscore or hyphen)." }, 400);
    if (password.length < 10) return json({ success: false, error: "Password must be at least 10 characters." }, 400);
    if (!USER_ROLES.includes(role)) return json({ success: false, error: "Invalid role." }, 400);
    try {
      const salt = randomSalt();
      const hash = await hashSecret(password, salt);
      const r = await env.DB.prepare(
        "INSERT INTO auth_users (username, password_salt, password_hash, role, is_active) VALUES (?, ?, ?, ?, 1)"
      ).bind(username, salt, hash, role).run();
      const id = r.meta?.last_row_id;
      if (!id) throw new Error("The database did not return the new user ID.");
      return json({ success: true, user: { id, username, role, isActive: true } }, 201);
    } catch (e) {
      if (/UNIQUE constraint/i.test(String(e?.message || ""))) return json({ success: false, error: "That username already exists." }, 409);
      if (isColumnError(e)) return migrationMissing();
      return json({ success: false, error: "Could not create user.", detail: e.message }, 500);
    }
  }

  return json({ success: false, error: "Method not allowed." }, 405);
}
