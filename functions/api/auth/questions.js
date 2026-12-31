import { json, readJson } from "./_crypto.js";

export async function onRequest({ request, env }) {
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  if (!env.DB) return json({ error: "D1 binding 'DB' is missing." }, 500);
  const data = await readJson(request);
  const username = String(data?.username || "").trim();
  if (!username) return json({ error: "Enter your username." }, 400);

  try {
    const user = await env.DB.prepare("SELECT id FROM auth_users WHERE username = ? COLLATE NOCASE").bind(username).first();
    if (!user) return json({ error: "Account or recovery questions could not be found." }, 404);
    const rows = await env.DB.prepare("SELECT question_order, question_text FROM auth_security_questions WHERE user_id = ? ORDER BY question_order")
      .bind(user.id).all();
    if ((rows.results || []).length !== 3) return json({ error: "Security questions have not been configured for this account." }, 404);
    return json({ success: true, questions: rows.results });
  } catch (error) {
    return json({ error: "Could not load security questions. Apply the auth migration first.", detail: error.message }, 500);
  }
}
