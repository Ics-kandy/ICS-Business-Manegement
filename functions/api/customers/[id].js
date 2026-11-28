const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
export async function onRequest({ request, env, params }) {
  if (!env.DB) return json({ error: "D1 binding 'DB' is missing." }, 500);
  if (request.method !== "GET") return json({ error: "Method not allowed." }, 405);
  const id = String(params.id || "");
  try {
    const customer = await env.DB.prepare("SELECT * FROM customers WHERE customer_code = ? OR CAST(id AS TEXT) = ?").bind(id, id).first();
    if (!customer) return json({ error: "Customer not found." }, 404);
    try { customer.accessories = JSON.parse(customer.accessories_json || "[]"); } catch { customer.accessories = []; }
    return json({ customer });
  } catch (error) { return json({ error: "Could not load customer.", detail: error.message }, 500); }
}
