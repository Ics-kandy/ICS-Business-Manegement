import { json, readJson } from "../auth/_crypto.js";
import { requireOperator, migrationMissing, USER_ROLES } from "../users.js";

const USERNAME_RE = /^[A-Za-z0-9._-]{3,50}$/;
function clean(v, m) { return String(v ?? "").trim().slice(0, m); }
function isColumnError(e) { return /role|is_active|no such column/i.test(String(e?.message || "")); }

async function loadTarget(env, id) {
  try {
    return await env.DB.prepare(
      "SELECT id, username, role, is_active FROM auth_users WHERE id = ? LIMIT 1"
    ).bind(id).first();
  } catch (e) {
    if (isColumnError(e)) return "MIGRATION";
    throw e;
  }
}
async function activeOperatorsExcluding(env, excludeId) {
  try {
    const row = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM auth_users WHERE role = 'operator' AND is_active = 1 AND id <> ?"
    ).bind(excludeId).first();
    return Number(row?.total || 0);
  } catch (e) {
    if (isColumnError(e)) return 999; // legacy single-owner DB: never block as "last operator"
    throw e;
  }
}
const userOut = u => ({ id: u.id, username: u.username, role: u.role, isActive: Number(u.is_active || 0) === 1 });

export async function onRequest({ request, env, params }) {
  if (!env.DB) return json({ success: false, error: "D1 binding 'DB' is missing." }, 500);
  const gate = await requireOperator(request, env);
  if (gate.error) return gate.error;
  const me = gate.me;
  const id = Number(params?.id);
  if (!Number.isInteger(id) || id < 1) return json({ success: false, error: "Invalid user ID." }, 400);

  let target;
  try { target = await loadTarget(env, id); }
  catch (e) { return json({ success: false, error: "Could not load user.", detail: e.message }, 500); }
  if (target === "MIGRATION") return migrationMissing();
  if (!target) return json({ success: false, error: "User not found." }, 404);

  const currentRole = USER_ROLES.includes(target.role) ? target.role : "assistant";
  const currentActive = Number(target.is_active || 0) === 1;

  if (request.method === "PUT") {
    const body = await readJson(request);
    if (!body || typeof body !== "object") return json({ success: false, error: "Invalid JSON request." }, 400);
    const sets = [], binds = [];
    let newRole = currentRole, newActive = currentActive;
    if (body.username !== undefined) {
      const username = clean(body.username, 50);
      if (!USERNAME_RE.test(username)) return json({ success: false, error: "Username must be 3-50 characters (letters, numbers, dot, underscore or hyphen)." }, 400);
      sets.push("username = ?"); binds.push(username);
    }
    if (body.role !== undefined) {
      const role = clean(body.role, 20);
      if (!USER_ROLES.includes(role)) return json({ success: false, error: "Invalid role." }, 400);
      newRole = role;
      sets.push("role = ?"); binds.push(role);
    }
    const activeInput = body.isActive !== undefined ? body.isActive : body.is_active;
    if (activeInput !== undefined) {
      newActive = activeInput === true || activeInput === 1 || activeInput === "1";
      sets.push("is_active = ?"); binds.push(newActive ? 1 : 0);
    }
    if (!sets.length) return json({ success: false, error: "Nothing to update." }, 400);
    if (target.id === me.id && (newActive === false || newRole !== "operator")) {
      return json({ success: false, error: "You cannot disable your own account or remove your own Operator role." }, 400);
    }
    if (currentRole === "operator" && currentActive && (newRole !== "operator" || newActive === false)) {
      const others = await activeOperatorsExcluding(env, target.id);
      if (others === 0) return json({ success: false, error: "At least one active Operator account is required." }, 400);
    }
    try {
      await env.DB.prepare(
        `UPDATE auth_users SET ${sets.join(", ")}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`
      ).bind(...binds, target.id).run();
    } catch (e) {
      if (/UNIQUE constraint/i.test(String(e?.message || ""))) return json({ success: false, error: "That username already exists." }, 409);
      if (isColumnError(e)) return migrationMissing();
      return json({ success: false, error: "Could not update user.", detail: e.message }, 500);
    }
    const updated = await loadTarget(env, target.id);
    return json({ success: true, user: userOut(updated) });
  }

  if (request.method === "DELETE") {
    // Soft-disable: account and history are preserved; login is blocked by is_active.
    const disable = async () => {
      await env.DB.prepare(
        "UPDATE auth_users SET is_active = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?"
      ).bind(target.id).run();
    };
    if (target.id === me.id) return json({ success: false, error: "You cannot disable your own account." }, 400);
    if (currentRole === "operator" && currentActive) {
      const others = await activeOperatorsExcluding(env, target.id);
      if (others === 0) return json({ success: false, error: "At least one active Operator account is required." }, 400);
    }
    try { await disable(); }
    catch (e) {
      if (isColumnError(e)) return migrationMissing();
      return json({ success: false, error: "Could not disable user.", detail: e.message }, 500);
    }
    return json({ success: true, user: { ...userOut(target), isActive: false } });
  }

  return json({ success: false, error: "Method not allowed." }, 405);
}
