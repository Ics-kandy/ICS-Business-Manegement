const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
export async function onRequest({ request, env }) {
  if (!env.DB) return json({ error: "D1 binding 'DB' is missing." }, 500);
  if (request.method !== "GET") return json({ error: "Method not allowed." }, 405);
  try {
    const [stats, products, alerts] = await Promise.all([
      env.DB.prepare(`SELECT COUNT(*) total_products, COALESCE(SUM(quantity),0) total_quantity, COALESCE(SUM(quantity*cost_price),0) stock_value, SUM(CASE WHEN quantity > 0 AND quantity <= reorder_level THEN 1 ELSE 0 END) low_stock, SUM(CASE WHEN quantity = 0 THEN 1 ELSE 0 END) out_of_stock FROM inventory_products WHERE active=1`).first(),
      env.DB.prepare(`SELECT id,product_code,product_name,category,brand,model,unit,cost_price,selling_price,quantity,reorder_level,created_at FROM inventory_products WHERE active=1 ORDER BY product_name COLLATE NOCASE`).all(),
      env.DB.prepare(`SELECT movement_type, COUNT(*) total FROM inventory_movements WHERE date(created_at)=date('now') GROUP BY movement_type`).all()
    ]);
    return json({ success:true, stats: stats || {}, products: products.results || [], today_movements: alerts.results || [] });
  } catch (e) { return json({ error:"Could not load inventory.", detail:e.message },500); }
}
