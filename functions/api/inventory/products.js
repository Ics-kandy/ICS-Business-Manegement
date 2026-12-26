const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
const text = (v,n=160) => String(v ?? "").trim().slice(0,n);
const money = v => Math.round((Number(v)+Number.EPSILON)*100)/100;
const categories = new Set(["Storage","Memory","Laptop Chargers","Laptop P.Code","PC P.Code","Speakers","Other"]);
const serials = value => {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  return value.map(v => text(v,120)).filter(v => {
    const key = v.toLocaleLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key); return true;
  });
};
export async function onRequest({ request, env }) {
  if (!env.DB) return json({error:"D1 binding 'DB' is missing."},500);
  if (request.method !== "POST") return json({error:"Method not allowed."},405);
  let d; try { d=await request.json(); } catch { return json({error:"Invalid JSON request."},400); }
   const name=text(d.productName), category=text(d.category,100), brand=text(d.brand,100), model=text(d.model,100), unit=text(d.unit,30)||"Unit";
  const cost=money(d.costPrice), selling=money(d.sellingPrice), qty=Number(d.openingStock ?? 0), reorder=Number(d.reorderLevel ?? 0);
   if(!name||!category) return json({error:"Product name and category are required."},400);
   if(!categories.has(category)) return json({error:"Choose a valid inventory category."},400);
   if(!Number.isFinite(cost)||cost<0||!Number.isFinite(selling)||selling<0||!Number.isInteger(qty)||qty<0||!Number.isInteger(reorder)||reorder<0) return json({error:"Enter valid prices and whole-number stock quantities."},400);
   const rawSerials = Array.isArray(d.serialNumbers) ? d.serialNumbers.map(v => text(v,120)).filter(Boolean) : [];
   if (new Set(rawSerials.map(v => v.toLocaleLowerCase())).size !== rawSerials.length) return json({error:"Duplicate serial number detected."},409);
   const requestedSerials = serials(rawSerials);
   if (requestedSerials.length > qty) return json({error:"Serial numbers cannot exceed the available stock quantity."},400);
   if (requestedSerials.length) {
    try { await env.DB.prepare("SELECT id FROM inventory_serial_numbers LIMIT 1").first(); }
    catch (e) { if (/no such table/i.test(String(e?.message||""))) return json({error:"Serial number storage is not installed. Apply inventory-serial-numbers-migration.sql before saving serial numbers."},503); throw e; }
    for (const serial of requestedSerials) {
     const prior = await env.DB.prepare("SELECT id FROM inventory_serial_numbers WHERE lower(serial_number)=lower(?) LIMIT 1").bind(serial).first();
     if (prior) return json({error:"Duplicate serial number detected."},409);
    }
   }
  try {
    const dup=await env.DB.prepare("SELECT id FROM inventory_products WHERE lower(trim(product_name))=lower(?) AND lower(trim(COALESCE(brand,'')))=lower(?) AND lower(trim(COALESCE(model,'')))=lower(?) AND active=1 LIMIT 1").bind(name,brand,model).first();
    if(dup) return json({error:"A matching product already exists. Use Stock Receiving to add more quantity."},409);
     const identity = "product_name=? AND category=? AND COALESCE(brand,'')=COALESCE(?, '') AND COALESCE(model,'')=COALESCE(?, '') AND active=1";
     const identityArgs = [name,category,brand,model];
     const statements = [
       env.DB.prepare(`INSERT INTO inventory_products(product_name,category,brand,model,unit,cost_price,selling_price,quantity,reorder_level) VALUES(?,?,?,?,?,?,?,?,?)`).bind(name,category,brand||null,model||null,unit,cost,selling,qty,reorder),
       env.DB.prepare(`UPDATE inventory_products SET product_code='PRD-'||printf('%06d',id) WHERE ${identity}`).bind(...identityArgs)
     ];
     if(qty>0) statements.push(
       env.DB.prepare(`INSERT INTO inventory_movements(product_id,movement_type,quantity_change,unit_cost,notes) SELECT id,'OPENING',?,?,? FROM inventory_products WHERE ${identity} ORDER BY id DESC LIMIT 1`).bind(qty,cost,"Opening stock",...identityArgs)
     );
     for (const serial of requestedSerials) statements.push(
       env.DB.prepare(`INSERT INTO inventory_serial_numbers(product_id,serial_number) SELECT id,? FROM inventory_products WHERE ${identity} ORDER BY id DESC LIMIT 1`).bind(serial,...identityArgs)
     );
     await env.DB.batch(statements);
     const product=await env.DB.prepare(`SELECT * FROM inventory_products WHERE ${identity} ORDER BY id DESC LIMIT 1`).bind(...identityArgs).first();
     if (!product) throw new Error("Product was not returned after the atomic save.");
      return json({success:true,message:"Product added successfully.",product},201);
  } catch(e) { return json({error:"Could not save product to D1.",detail:e.message},500); }
}
