const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}});
const text=(v,n=160)=>String(v??"").trim().slice(0,n);
const categories = new Set(["Storage","Memory","Laptop Chargers","Laptop P.Code","PC P.Code","Speakers","Other"]);
export async function onRequest({request,env,params}){
 if(!env.DB)return json({error:"D1 binding 'DB' is missing."},500);
 const id=Number(params.id);if(!Number.isInteger(id)||id<1)return json({error:"Invalid product ID."},400);
 try{
  if(request.method==="GET"){
   const product=await env.DB.prepare(`SELECT id,product_code,product_name,category,brand,model,unit,cost_price,selling_price,quantity,reorder_level,created_at,updated_at FROM inventory_products WHERE id=? AND active=1`).bind(id).first();
   if(!product)return json({error:"Product was not found."},404);
   const movements=await env.DB.prepare(`SELECT id,movement_type,quantity_change,unit_cost,reference,notes,created_at FROM inventory_movements WHERE product_id=? ORDER BY created_at DESC,id DESC LIMIT 100`).bind(id).all();
    let serial_numbers = [];
    try { const serials = await env.DB.prepare("SELECT serial_number FROM inventory_serial_numbers WHERE product_id=? ORDER BY id ASC").bind(id).all(); serial_numbers = (serials.results||[]).map(x => x.serial_number); } catch (e) { if (!/no such table/i.test(String(e?.message||""))) throw e; }
    return json({success:true,product:{...product,serial_numbers},movements:movements.results||[]});
  }
  if(request.method==="PUT"){
    const d=await request.json();const name=text(d.productName),category=text(d.category,100),brand=text(d.brand,100),model=text(d.model,100),unit=text(d.unit,30)||"Unit",cost=Number(d.costPrice),selling=Number(d.sellingPrice),reorder=Number(d.reorderLevel);
     const hasSerialFields=Array.isArray(d.serialNumbers),incoming=hasSerialFields?d.serialNumbers.map(x=>text(x,120)).filter(Boolean):[];
     let knownSerials=new Set();
     if (incoming.length) {
      if (new Set(incoming.map(x=>x.toLocaleLowerCase())).size!==incoming.length)return json({error:"Duplicate serial number detected."},409);
      try {
       const all=await env.DB.prepare("SELECT product_id,serial_number FROM inventory_serial_numbers").all();
       for(const row of (all.results||[])) {
        const key=String(row.serial_number).toLocaleLowerCase();
        if(incoming.some(x=>x.toLocaleLowerCase()===key)&&Number(row.product_id)!==id)return json({error:"Duplicate serial number detected."},409);
        if(Number(row.product_id)===id)knownSerials.add(key);
       }
      } catch(e) {
       if(/no such table/i.test(String(e?.message||"")))return json({error:"Serial number storage is not installed. Apply inventory-serial-numbers-migration.sql before saving serial numbers."},503);
       throw e;
      }
     }
    const existing=await env.DB.prepare("SELECT cost_price FROM inventory_products WHERE id=? AND active=1").bind(id).first();
    const preservedCost=Number.isFinite(cost)?cost:Number(existing?.cost_price||0);
    if(!name||!category||!categories.has(category)||![preservedCost,selling,reorder].every(Number.isFinite)||preservedCost<0||selling<0||!Number.isInteger(reorder)||reorder<0)return json({error:"Check product name, category, prices and reorder level."},400);
     const update=env.DB.prepare(`UPDATE inventory_products SET product_name=?,category=?,brand=?,model=?,unit=?,cost_price=?,selling_price=?,reorder_level=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND active=1`).bind(name,category,brand||null,model||null,unit,preservedCost,selling,reorder,id);
     const statements=[update];
     if (incoming.length) {
      const current=await env.DB.prepare("SELECT quantity FROM inventory_products WHERE id=? AND active=1").bind(id).first();
      if (incoming.length>Number(current?.quantity||0))return json({error:"Serial numbers cannot exceed the available stock quantity."},400);
      for(const serial of incoming)if(!knownSerials.has(serial.toLocaleLowerCase()))statements.push(env.DB.prepare("INSERT INTO inventory_serial_numbers(product_id,serial_number) VALUES(?,?)").bind(id,serial));
     }
     const result=statements.length>1?((await env.DB.batch(statements))[0]||{}):await update.run();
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
