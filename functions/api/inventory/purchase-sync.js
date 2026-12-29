const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}});
const text=(v,n=80)=>String(v??"").trim().slice(0,n);

const normalizeItems = value => {
  if (!Array.isArray(value)) return null;
  const out = [];
  for (const item of value) {
    const productId = Number(item?.productId);
    const qty = Number(item?.qty);
    const cost = Number(item?.cost);
    const selling = item?.sellingPrice === undefined || item?.sellingPrice === null || item?.sellingPrice === "" ? null : Number(item.sellingPrice);
    if (!Number.isInteger(productId) || productId < 1 || !Number.isInteger(qty) || qty < 1 || !Number.isFinite(cost) || cost < 0) return null;
    if (selling !== null && (!Number.isFinite(selling) || selling < 0)) return null;
    out.push({ productId, qty, cost, selling });
  }
  return out;
};

const grouped = items => {
  const map = new Map();
  for (const item of items) {
    const current = map.get(item.productId) || { qty: 0, value: 0, selling: null };
    current.qty += item.qty;
    current.value += item.qty * item.cost;
    if (item.selling !== null && item.selling !== undefined) current.selling = item.selling;
    map.set(item.productId, current);
  }
  return map;
};

export async function onRequest({ request, env }) {
  if (!env.DB) return json({ error: "D1 binding 'DB' is missing." }, 500);
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  let d;
  try { d = await request.json(); } catch { return json({ error: "Invalid JSON request." }, 400); }

  const purchaseId = text(d.purchaseId, 100);
  const operationKey = text(d.operationKey, 48);
  const oldItems = normalizeItems(d.oldItems);
  const newItems = normalizeItems(d.newItems);
  if (!purchaseId || !operationKey || !oldItems || !newItems || !oldItems.length && !newItems.length) {
    return json({ error: "A purchase ID and at least one valid purchase item are required." }, 400);
  }

  const oldMap = grouped(oldItems);
  const newMap = grouped(newItems);
  const ids = [...new Set([...oldMap.keys(), ...newMap.keys()])];
  const marker = `PURCHASE_SYNC:${purchaseId}:${operationKey}:MARKER`;
  try {
    const latest = await env.DB.prepare(
      "SELECT reference FROM inventory_movements WHERE reference LIKE ? ORDER BY id DESC LIMIT 1"
    ).bind(`PURCHASE_SYNC:${purchaseId}:%:MARKER`).first();
    if (latest?.reference === marker) {
      return json({ success: true, duplicate: true, message: "Purchase inventory state was already applied." });
    }

    const placeholders = ids.map(() => "?").join(",");
    const products = await env.DB.prepare(
      `SELECT id,product_name,quantity,cost_price FROM inventory_products WHERE active=1 AND id IN (${placeholders})`
    ).bind(...ids).all();
    const byId = new Map((products.results || []).map(p => [Number(p.id), p]));
    if (byId.size !== ids.length) return json({ error: "One or more purchase products no longer exist in inventory." }, 409);
    for (const id of ids) {
      const old = oldMap.get(id);
      if (old && Number(byId.get(id).quantity) < old.qty) {
        return json({ error: `Cannot reverse ${old.qty} units of ${byId.get(id).product_name}; only ${byId.get(id).quantity} remain in stock.` }, 409);
      }
    }

    const statements = [];
    for (const [id, old] of oldMap) {
      statements.push(env.DB.prepare(
        "UPDATE inventory_products SET quantity=quantity-?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND active=1 AND quantity>=?"
      ).bind(old.qty, id, old.qty));
      statements.push(env.DB.prepare(
        "INSERT INTO inventory_movements(product_id,movement_type,quantity_change,unit_cost,reference,notes) VALUES(?,?,?,?,?,?)"
      ).bind(id, "ISSUE", -old.qty, old.value / old.qty, `${marker}:REV`, `Purchase ${purchaseId} reversal`));
    }
    for (const [id, next] of newMap) {
      const unitCost = next.value / next.qty;
      statements.push(env.DB.prepare(
        "UPDATE inventory_products SET cost_price=CASE WHEN ? IS NOT NULL THEN ? WHEN quantity+?>0 THEN ((quantity*cost_price)+(?*?))/(quantity+?) ELSE ? END,selling_price=CASE WHEN ? IS NOT NULL AND ? >= 0 THEN ? ELSE selling_price END,quantity=quantity+?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND active=1"
      ).bind(next.selling, next.selling, next.qty, unitCost, next.qty, unitCost, next.qty, next.selling, next.selling, next.selling, next.qty, id));
      statements.push(env.DB.prepare(
        "INSERT INTO inventory_movements(product_id,movement_type,quantity_change,unit_cost,reference,notes) VALUES(?,?,?,?,?,?)"
      ).bind(id, "RECEIVE", next.qty, unitCost, `${marker}:ADD`, `Purchase ${purchaseId} receipt`));
    }
    const markerProduct = ids[0];
    statements.push(env.DB.prepare(
      "INSERT INTO inventory_movements(product_id,movement_type,quantity_change,unit_cost,reference,notes) VALUES(?,?,?,?,?,?)"
    ).bind(markerProduct, "ADJUSTMENT", 0, 0, marker, `Purchase inventory sync ${purchaseId}`));
    await env.DB.batch(statements);
    return json({ success: true, message: "Purchase inventory state updated atomically." }, 201);
  } catch (e) {
    return json({ error: "Purchase inventory update failed; no purchase stock changes were committed.", detail: e.message }, 500);
  }
}
