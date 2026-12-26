const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}});
const clean=(v,n=500)=>String(v??"").trim().slice(0,n);
export async function onRequest({request,env}){
 if(!env.DB)return json({error:"D1 binding 'DB' is missing."},500);
 if(request.method!=="POST")return json({error:"Method not allowed."},405);
 let d;try{d=await request.json()}catch{return json({error:"Invalid JSON request."},400)}
  const id=Number(d.productId),qty=Number(d.quantity),cost=Number(d.unitCost??0),type=clean(d.movementType||"RECEIVE",20).toUpperCase(),direction=clean(d.direction||"ADD",10).toUpperCase(),ref=clean(d.reference,100),notes=clean(d.notes,500);
 if(!Number.isInteger(id)||id<1||!Number.isInteger(qty)||qty<1)return json({error:"Select a product and enter a whole-number quantity greater than zero."},400);
 if(!["RECEIVE","ISSUE","ADJUSTMENT"].includes(type))return json({error:"Invalid stock movement type."},400);
 if(type==="RECEIVE"&&(!Number.isFinite(cost)||cost<0))return json({error:"Enter a valid unit cost."},400);
 if(type==="ADJUSTMENT"&&!['ADD','REMOVE'].includes(direction))return json({error:"Choose whether to add or remove stock."},400);
 try{
   const p=await env.DB.prepare("SELECT id,product_name,quantity,cost_price FROM inventory_products WHERE id=? AND active=1").bind(id).first();
   if(!p)return json({error:"Product was not found."},404);
   if (ref && ref.startsWith("PURCHASE:")) {
    const prior=await env.DB.prepare("SELECT id FROM inventory_movements WHERE reference=? LIMIT 1").bind(ref).first();
    if (prior) {
     const current=await env.DB.prepare("SELECT id,product_code,product_name,quantity,cost_price FROM inventory_products WHERE id=?").bind(id).first();
     return json({success:true,duplicate:true,message:"Purchase stock was already applied.",product:current},200);
    }
   }
  let delta=qty,movement=type;
  if(type==="ISSUE"||(type==="ADJUSTMENT"&&direction==="REMOVE"))delta=-qty;
  if(type==="ADJUSTMENT")movement="ADJUSTMENT";
  if(delta<0){
   const upd=await env.DB.prepare("UPDATE inventory_products SET quantity=quantity-?, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND active=1 AND quantity>=?").bind(qty,id,qty).run();
   if(!(upd.meta?.changes>0))return json({error:`Insufficient stock. Available quantity: ${p.quantity}.`},409);
  }else if(type==="RECEIVE"){
   const upd=await env.DB.prepare("UPDATE inventory_products SET cost_price=CASE WHEN quantity+?>0 THEN ((quantity*cost_price)+(?*?))/(quantity+?) ELSE ? END, quantity=quantity+?, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND active=1").bind(qty,cost,qty,cost,qty,id).run();
   if(!(upd.meta?.changes>0))throw new Error("Product could not be updated.");
  }else{
   await env.DB.prepare("UPDATE inventory_products SET quantity=quantity+?, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND active=1").bind(qty,id).run();
  }
  const current=await env.DB.prepare("SELECT quantity,cost_price FROM inventory_products WHERE id=?").bind(id).first();
  await env.DB.prepare("INSERT INTO inventory_movements(product_id,movement_type,quantity_change,unit_cost,reference,notes) VALUES(?,?,?,?,?,?)").bind(id,movement,delta,type==="RECEIVE"?cost:Number(current.cost_price||0),ref||null,notes|| (type==="ADJUSTMENT"?`Physical count adjustment (${direction})`:null)).run();
  const product=await env.DB.prepare("SELECT id,product_code,product_name,quantity,cost_price FROM inventory_products WHERE id=?").bind(id).first();
  return json({success:true,message:type==="RECEIVE"?"Stock received successfully.":type==="ISSUE"?"Stock issued successfully.":"Stock adjusted successfully.",product},201);
 }catch(e){return json({error:"Could not save stock movement.",detail:e.message},500)}
}
