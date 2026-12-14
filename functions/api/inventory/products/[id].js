const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});

export async function onRequest({ request, env, params }) {
  if (!env.DB) return json({ error: "D1 binding 'DB' is missing." }, 500);
  if (request.method !== "GET") return json({ error: "Method not allowed." }, 405);

  const id = Number(params.id);
  if (!Number.isInteger(id) || id < 1) return json({ error: "Invalid product ID." }, 400);

  try {
    const product = await env.DB.prepare(
      `SELECT id, product_code, product_name, category, brand, model, unit,
              cost_price, selling_price, quantity, reorder_level, created_at, updated_at
       FROM inventory_products WHERE id = ? AND active = 1`
    ).bind(id).first();

    if (!product) return json({ error: "Product was not found." }, 404);

    const movements = await env.DB.prepare(
      `SELECT id, movement_type, quantity_change, unit_cost, reference, notes, created_at
       FROM inventory_movements WHERE product_id = ?
       ORDER BY created_at DESC, id DESC LIMIT 100`
    ).bind(id).all();

    return json({
      success: true,
      product,
      movements: movements.results || []
    });
  } catch (error) {
    return json({ error: "Could not load product details.", detail: error.message }, 500);
  }
}
