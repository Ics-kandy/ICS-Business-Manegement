import { json, readJson, hashSecret, safeEqual, randomSalt } from "./_crypto.js";

export async function onRequest({ request, env }) {
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  if (!env.DB) return json({ error: "D1 binding 'DB' is missing." }, 500);
  const data = await readJson(request);
  const username = String(data?.username || "").trim();
  const newPassword = String(data?.newPassword || "");
  const answers = Array.isArray(data?.answers) ? data.answers : [];
  if (!username || answers.length !== 3) return json({ error: "Complete the account verification fields." }, 400);
  if (newPassword.length < 10) return json({ error: "New password must contain at least 10 characters." }, 400);

  try {
    const user = await env.DB.prepare("SELECT id FROM auth_users WHERE username = ? COLLATE NOCASE").bind(username).first();
    if (!user) return json({ error: "The account details or answers are incorrect." }, 401);

    const attempts = await env.DB.prepare("SELECT COUNT(*) AS total FROM auth_recovery_attempts WHERE user_id = ? AND created_at > datetime('now','-15 minutes')").bind(user.id).first();
    if (Number(attempts?.total || 0) >= 5) return json({ error: "Too many attempts. Please try again in 15 minutes." }, 429);

    const saved = await env.DB.prepare("SELECT question_order, answer_salt, answer_hash FROM auth_security_questions WHERE user_id = ? ORDER BY question_order").bind(user.id).all();
    const rows = saved.results || [];
    let valid = rows.length === 3 && answers.length === 3;
    if (valid) {
      for (let i = 0; i < 3; i++) {
        const answer = String(answers[i] || "").trim().toLowerCase().replace(/\s+/g, " ");
        const candidate = await hashSecret(answer, rows[i].answer_salt);
        if (!safeEqual(candidate, rows[i].answer_hash)) valid = false;
      }
    }

    await env.DB.prepare("INSERT INTO auth_recovery_attempts (user_id, succeeded) VALUES (?, ?)").bind(user.id, valid ? 1 : 0).run();
    if (!valid) return json({ error: "The account details or answers are incorrect." }, 401);

    const salt = randomSalt();
    const hash = await hashSecret(newPassword, salt);
    await env.DB.prepare("UPDATE auth_users SET password_salt = ?, password_hash = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?")
      .bind(salt, hash, user.id).run();
    await env.DB.prepare("DELETE FROM auth_recovery_attempts WHERE user_id = ?").bind(user.id).run();
    // Invalidate every session issued before this password change.
    try { await env.DB.prepare("UPDATE auth_users SET sessions_valid_after = CAST(strftime('%s','now') AS INTEGER) WHERE id = ?").bind(user.id).run(); } catch {}
    return json({ success: true, message: "Password changed successfully. You can now return to Login." });
  } catch (error) {
    return json({ error: "Password reset failed. Check that the auth migration has been applied.", detail: error.message }, 500);
  }
}
