import { validateHomeExpense } from "../home-expenses.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});
function missingTable(e) {
  return /no such table: home_expenses/i.test(String(e?.message || ""));
}
function tableMissingResponse() {
  return json({ success: false, error: "Home Expenses table is not ready. Run home-expenses-migration.sql on the D1 database bound as DB." }, 500);
}

export async function onRequest({ request, env, params }) {
  if (!env.DB) return json({ success: false, error: "D1 binding 'DB' is missing." }, 500);
  const id = Number(params?.id);
  if (!Number.isInteger(id) || id < 1) return json({ success: false, error: "Invalid expense ID." }, 400);
  const DB = env.DB;
  try {
    if (request.method === "PUT") {
      let data;
      try { data = await request.json(); } catch { return json({ success: false, error: "Invalid JSON request." }, 400); }
      const v = validateHomeExpense(data);
      if (v.error) return json({ success: false, error: v.error }, 400);
      const r = await DB.prepare(
        "UPDATE home_expenses SET expense_date = ?, category = ?, description = ?, amount = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?"
      ).bind(v.expenseDate, v.category, v.description, v.amount, id).run();
      if (!(r.meta?.changes > 0)) return json({ success: false, error: "Home expense not found." }, 404);
      const expense = await DB.prepare("SELECT * FROM home_expenses WHERE id = ?").bind(id).first();
      return json({ success: true, expense });
    }
    if (request.method === "DELETE") {
      const r = await DB.prepare("DELETE FROM home_expenses WHERE id = ?").bind(id).run();
      if (!(r.meta?.changes > 0)) return json({ success: false, error: "Home expense not found." }, 404);
      return json({ success: true, message: "Home expense deleted." });
    }
    return json({ success: false, error: "Method not allowed." }, 405);
  } catch (e) {
    if (missingTable(e)) return tableMissingResponse();
    return json({ success: false, error: "Could not process home expense request.", detail: e.message }, 500);
  }
}
