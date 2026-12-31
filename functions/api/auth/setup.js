import { json, readJson, randomSalt, hashSecret } from "./_crypto.js";

export async function onRequest({ request, env }) {
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  if (!env.DB) return json({ error: "D1 binding 'DB' is missing." }, 500);
  if (!env.INITIAL_OWNER_PASSWORD) return json({ error: "Set INITIAL_OWNER_PASSWORD as a Pages secret before first-time setup." }, 500);

  const data = await readJson(request);
  if (!data) return json({ error: "Invalid request." }, 400);
  const username = String(data.username || "").trim();
  const initialPassword = String(data.initialPassword || "");
  const newPassword = String(data.newPassword || "");
  const questions = Array.isArray(data.questions) ? data.questions : [];

  if (username.toLowerCase() !== "bishara") return json({ error: "The owner username is not valid." }, 400);
  if (initialPassword !== env.INITIAL_OWNER_PASSWORD) return json({ error: "Initial password is incorrect." }, 401);
  if (newPassword.length < 10) return json({ error: "Choose a password with at least 10 characters." }, 400);
  if (questions.length !== 3) return json({ error: "Exactly three security questions are required." }, 400);

  const normalized = questions.map(q => ({
    question: String(q.question || "").trim().slice(0, 240),
    answer: String(q.answer || "").trim().toLowerCase().replace(/\s+/g, " ").slice(0, 200)
  }));
  if (normalized.some(q => !q.question || q.answer.length < 2)) return json({ error: "Select three questions and enter all answers." }, 400);
  if (new Set(normalized.map(q => q.question)).size !== 3) return json({ error: "Choose three different security questions." }, 400);

  try {
    const existing = await env.DB.prepare("SELECT COUNT(*) AS total FROM auth_users").first();
    if (Number(existing?.total || 0) > 0) return json({ error: "Initial setup has already been completed." }, 409);

    const passwordSalt = randomSalt();
    const passwordHash = await hashSecret(newPassword, passwordSalt);
    const result = await env.DB.prepare("INSERT INTO auth_users (username, password_salt, password_hash) VALUES (?, ?, ?)")
      .bind(username, passwordSalt, passwordHash).run();
    const userId = result.meta.last_row_id;

    for (let i = 0; i < normalized.length; i++) {
      const salt = randomSalt();
      const answerHash = await hashSecret(normalized[i].answer, salt);
      await env.DB.prepare("INSERT INTO auth_security_questions (user_id, question_order, question_text, answer_salt, answer_hash) VALUES (?, ?, ?, ?, ?)")
        .bind(userId, i + 1, normalized[i].question, salt, answerHash).run();
    }
    return json({ success: true, message: "Owner account security setup completed." }, 201);
  } catch (error) {
    return json({ error: "Could not complete setup. Apply the auth migration and try again.", detail: error.message }, 500);
  }
}
