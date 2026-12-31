import { getCookie, verifySession } from "./auth/_session.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});
const clean = (v, m) => String(v ?? "").trim().slice(0, m);
const roundMoney = v => Math.round((Number(v) + Number.EPSILON) * 100) / 100;

function missingTable(e) {
  return /no such table: home_expenses/i.test(String(e?.message || ""));
}
function tableMissingResponse() {
  return json({ success: false, error: "Home Expenses table is not ready. Run home-expenses-migration.sql on the D1 database bound as DB." }, 500);
}

export function validateHomeExpense(data) {
  const expenseDate = clean(data?.expenseDate, 10);
  const category = clean(data?.category, 60);
  const description = clean(data?.description, 200);
  const amount = roundMoney(Number(data?.amount));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expenseDate)) return { error: "Please select a valid expense date." };
  if (!category) return { error: "Expense category is required." };
  if (!description) return { error: "Expense description is required." };
  if (!Number.isFinite(amount) || amount <= 0) return { error: "Amount must be greater than zero." };
  return { expenseDate, category, description, amount };
}

export async function currentUsername(request, env) {
  try {
    const session = await verifySession(getCookie(request), env.SESSION_SECRET);
    return session?.username || null;
  } catch { return null; }
}

export async function onRequest({ request, env }) {
  if (!env.DB) return json({ success: false, error: "D1 binding 'DB' is missing." }, 500);
  const DB = env.DB;

  if (request.method === "GET") {
    try {
      const url = new URL(request.url);
      const month = clean(url.searchParams.get("month"), 7);
      const year = clean(url.searchParams.get("year"), 4);
      let sql = "SELECT * FROM home_expenses";
      const binds = [];
      if (/^\d{4}-\d{2}$/.test(month)) { sql += " WHERE substr(expense_date, 1, 7) = ?"; binds.push(month); }
      else if (/^\d{4}$/.test(year)) { sql += " WHERE substr(expense_date, 1, 4) = ?"; binds.push(year); }
      sql += " ORDER BY expense_date DESC, id DESC";
      const rows = (await DB.prepare(sql).bind(...binds).all()).results || [];
      const now = new Date();
      const curMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
      const curYear = String(now.getFullYear());
      const [m, y, c] = await Promise.all([
        DB.prepare("SELECT COALESCE(SUM(amount), 0) AS total FROM home_expenses WHERE substr(expense_date, 1, 7) = ?").bind(curMonth).first(),
        DB.prepare("SELECT COALESCE(SUM(amount), 0) AS total FROM home_expenses WHERE substr(expense_date, 1, 4) = ?").bind(curYear).first(),
        DB.prepare("SELECT COUNT(*) AS total FROM home_expenses").first()
      ]);
      return json({
        success: true, expenses: rows,
        summary: {
          month: curMonth, monthTotal: roundMoney(m?.total || 0),
          year: curYear, yearTotal: roundMoney(y?.total || 0),
          count: Number(c?.total || 0)
        }
      });
    } catch (e) {
      if (missingTable(e)) return tableMissingResponse();
      return json({ success: false, error: "Could not load home expenses.", detail: e.message }, 500);
    }
  }

  if (request.method === "POST") {
    let data;
    try { data = await request.json(); } catch { return json({ success: false, error: "Invalid JSON request." }, 400); }
    const v = validateHomeExpense(data);
    if (v.error) return json({ success: false, error: v.error }, 400);
    try {
      const createdBy = await currentUsername(request, env);
      const r = await DB.prepare(
        "INSERT INTO home_expenses (expense_date, category, description, amount, created_by) VALUES (?, ?, ?, ?, ?)"
      ).bind(v.expenseDate, v.category, v.description, v.amount, createdBy).run();
      const id = r.meta?.last_row_id;
      if (!id) throw new Error("The database did not return the new expense ID.");
      const expense = await DB.prepare("SELECT * FROM home_expenses WHERE id = ?").bind(id).first();
      return json({ success: true, expense }, 201);
    } catch (e) {
      if (missingTable(e)) return tableMissingResponse();
      return json({ success: false, error: "Could not save home expense.", detail: e.message }, 500);
    }
  }

  return json({ success: false, error: "Method not allowed." }, 405);
}
