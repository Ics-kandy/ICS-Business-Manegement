import { hashSecret, randomSalt, json, readJson } from "../../auth/_crypto.js";
import { requireOperator } from "../../users.js";

// Password changes through User Management are Operator-only.
// (The existing security-question recovery flow in /api/auth/reset is unchanged.)
export async function onRequest({ request, env, params }) {
  if (!env.DB) return json({ success: false, error: "D1 binding 'DB' is missing." }, 500);
  if (request.method !== "POST") return json({ success: false, error: "Method not allowed." }, 405);
  const gate = await requireOperator(request, env);
  if (gate.error) return gate.error;
  const id = Number(params?.id);
  if (!Number.isInteger(id) || id < 1) return json({ success: false, error: "Invalid user ID." }, 400);
  const body = await readJson(request);
  const newPassword = String(body?.newPassword || "");
  if (newPassword.length < 10) return json({ success: false, error: "New password must be at least 10 characters." }, 400);
  try {
    const salt = randomSalt();
    const hash = await hashSecret(newPassword, salt);
    const r = await env.DB.prepare(
      "UPDATE auth_users SET password_salt = ?, password_hash = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?"
    ).bind(salt, hash, id).run();
    if (!(r.meta?.changes > 0)) return json({ success: false, error: "User not found." }, 404);
    return json({ success: true, message: "Password changed successfully." });
  } catch (e) {
    return json({ success: false, error: "Could not change password.", detail: e.message }, 500);
  }
}
