const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}});
export async function onRequest({request,env}){
 if(!env.DB)return json({error:"D1 binding 'DB' is missing."},500);
 if(request.method!=="POST")return json({error:"Method not allowed."},405);
 let d;try{d=await request.json()}catch{return json({error:"Invalid JSON request."},400)}
 const id=Number(d.productId),qty=Number(d.quantity),cost=Number(d.unitCost??0),ref=String(d.reference??"").trim().slice(0,100),notes=String(d.notes??"").trim().slice(0,500);
 if(!Number.isInteger(id)||id<1||!Number.isInteger(qty)||qty<1||!Number.isFinite(cost)||cost<0)return json({error:"Select a product and enter a valid received quantity and unit cost."},400);
 try{
  const p=await env.DB.prepare("SELECT id FROM inventory_products WHERE id=? AND active=1").bind(id).first();
  if(!p)return json({error:"Product was not found."},404);
  await env.DB.batch([
   env.DB.prepare("UPDATE inventory_products SET quantity=quantity+?, cost_price=?, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(qty,cost,id),
   env.DB.prepare("INSERT INTO inventory_movements(product_id,movement_type,quantity_change,unit_cost,reference,notes) VALUES(?,'RECEIVE',?,?,?,?)").bind(id,qty,cost,ref||null,notes||null)
  ]);
  const product=await env.DB.prepare("SELECT id,product_code,product_name,quantity FROM inventory_products WHERE id=?").bind(id).first();
  return json({success:true,message:"Stock received successfully.",product},201);
 }catch(e){return json({error:"Could not receive stock.",detail:e.message},500)}
}
