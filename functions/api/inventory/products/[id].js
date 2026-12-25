const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}});
const text=(v,n=160)=>String(v??"").trim().slice(0,n);
export async function onRequest({request,env,params}){
 if(!env.DB)return json({error:"D1 binding 'DB' is missing."},500);
 const id=Number(params.id);if(!Number.isInteger(id)||id<1)return json({error:"Invalid product ID."},400);
 try{
  if(request.method==="GET"){
   const product=await env.DB.prepare(`SELECT id,product_code,product_name,category,brand,model,unit,cost_price,selling_price,quantity,reorder_level,created_at,updated_at FROM inventory_products WHERE id=? AND active=1`).bind(id).first();
   if(!product)return json({error:"Product was not found."},404);
   const movements=await env.DB.prepare(`SELECT id,movement_type,quantity_change,unit_cost,reference,notes,created_at FROM inventory_movements WHERE product_id=? ORDER BY created_at DESC,id DESC LIMIT 100`).bind(id).all();
   return json({success:true,product,movements:movements.results||[]});
  }
  if(request.method==="PUT"){
    const d=await request.json();const name=text(d.productName),category=text(d.category,100),brand=text(d.brand,100),model=text(d.model,100);
    const existing=await env.DB.prepare("SELECT unit,cost_price,selling_price,reorder_level FROM inventory_products WHERE id=? AND active=1").bind(id).first();
    if(!existing)return json({error:"Product was not found."},404);
    const unit=text(d.unit,30)||text(existing.unit,30)||"Unit",cost=d.costPrice===undefined?Number(existing.cost_price):Number(d.costPrice),selling=d.sellingPrice===undefined?Number(existing.selling_price):Number(d.sellingPrice),reorder=d.reorderLevel===undefined?Number(existing.reorder_level):Number(d.reorderLevel);
    if(!name||!category||![cost,selling,reorder].every(Number.isFinite)||cost<0||selling<0||!Number.isInteger(reorder)||reorder<0)return json({error:"Check product name, category, prices and reorder level."},400);
    const result=await env.DB.prepare(`UPDATE inventory_products SET product_name=?,category=?,brand=?,model=?,unit=?,cost_price=?,selling_price=?,reorder_level=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND active=1`).bind(name,category,brand||null,model||null,unit,cost,selling,reorder,id).run();
   if(!(result.meta?.changes>0))return json({error:"Product was not found or no changes were made."},404);
   const product=await env.DB.prepare("SELECT * FROM inventory_products WHERE id=?").bind(id).first();return json({success:true,message:"Product updated successfully.",product});
  }
  if(request.method==="DELETE"){
   const result=await env.DB.prepare("UPDATE inventory_products SET active=0,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND active=1").bind(id).run();
   if(!(result.meta?.changes>0))return json({error:"Product was not found."},404);return json({success:true,message:"Product disabled successfully."});
  }
  return json({error:"Method not allowed."},405);
 }catch(e){return json({error:"Inventory product request failed.",detail:e.message},500)}
}
