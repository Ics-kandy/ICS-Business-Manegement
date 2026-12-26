const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}});
const n=(v,d=0)=>Number.isFinite(Number(v))?Number(v):d;
const s=(v,m=300)=>String(v??"").trim().slice(0,m);
const err=(message,status=400)=>json({error:message},status);
async function load(DB){
 const [p,m,a,r,c]=await Promise.all([
  DB.prepare("SELECT * FROM products WHERE is_active=1 ORDER BY product_name COLLATE NOCASE").all(),
  DB.prepare("SELECT m.*,p.product_name,p.product_code FROM stock_movements m JOIN products p ON p.id=m.product_id ORDER BY m.id DESC LIMIT 150").all(),
  DB.prepare("SELECT a.*,p.product_name FROM stock_adjustments a JOIN products p ON p.id=a.product_id ORDER BY a.id DESC LIMIT 100").all(),
  DB.prepare("SELECT r.*,p.product_name,p.product_code FROM stock_returns r JOIN products p ON p.id=r.product_id ORDER BY r.id DESC LIMIT 100").all(),
  DB.prepare("SELECT * FROM product_categories WHERE is_active=1 ORDER BY name").all()
 ]);
 const products=p.results||[];
 return {products,movements:m.results||[],adjustments:a.results||[],returns:r.results||[],categories:c.results||[],summary:{
  total_products:products.length,total_units:products.reduce((x,v)=>x+n(v.quantity_on_hand),0),
  low_stock:products.filter(v=>n(v.quantity_on_hand)<=n(v.reorder_level)).length,
  stock_value:products.reduce((x,v)=>x+n(v.quantity_on_hand)*n(v.average_cost),0)
 }};
}
export async function onRequest({request,env}){
 if(!env.DB)return err("D1 binding 'DB' is missing.",500);
 const DB=env.DB;
 if(request.method==="GET"){try{return json(await load(DB));}catch{return err("Inventory tables are not ready. Run inventory-migration.sql against your D1 database.",500);}}
 if(request.method!=="POST")return err("Method not allowed.",405);
 let d;try{d=await request.json();}catch{return err("Invalid JSON request.");}
 try{
  if(d.action==="create_product"){
   const code=s(d.product_code,40),name=s(d.product_name,120);if(!code||!name)return err("Product code and product name are required.");
   const opening=Math.max(0,n(d.opening_stock)),cost=Math.max(0,n(d.unit_cost)),reorder=Math.max(0,n(d.reorder_level)),cat=s(d.category,80);
   if(cat)await DB.prepare("INSERT OR IGNORE INTO product_categories(name) VALUES(?)").bind(cat).run();
   const r=await DB.prepare("INSERT INTO products(product_code,product_name,category,brand,model,unit,barcode,description,track_serials,quantity_on_hand,reorder_level,average_cost) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)")
    .bind(code,name,cat||null,s(d.brand,80)||null,s(d.model,100)||null,s(d.unit,20)||"Unit",s(d.barcode,100)||null,s(d.description,500)||null,d.track_serials?1:0,opening,reorder,cost).run();
   const id=r.meta.last_row_id;
   if(opening>0)await DB.prepare("INSERT INTO stock_movements(product_id,movement_type,quantity,unit_cost,reference,note,balance_after,created_by) VALUES(?,'OPENING',?,?,?,'Opening stock',?,'Operator')").bind(id,opening,cost,"OPENING",opening).run();
   return json({success:true,id},201);
  }
  if(d.action==="adjust_stock"){
   const id=n(d.product_id),qty=n(d.quantity),direction=s(d.direction,12),p=await DB.prepare("SELECT * FROM products WHERE id=? AND is_active=1").bind(id).first();
   if(!p)return err("Product not found.",404);if(direction==="SET"?qty<0:qty<=0)return err(direction==="SET"?"Stock count cannot be negative.":"Quantity must be greater than zero.");
   const old=n(p.quantity_on_hand),change=direction==="INCREASE"?qty:direction==="DECREASE"?-qty:direction==="SET"?qty-old:NaN;
   if(!Number.isFinite(change))return err("Invalid adjustment type.");
   const next=old+change,allow=!!d.allow_negative;if(next<0&&!allow)return err("This adjustment will make stock negative. Check the quantity or select the negative-stock override.");
   const cost=Math.max(0,n(d.unit_cost,p.average_cost));let avg=n(p.average_cost);if(change>0)avg=old>0?(old*avg+change*cost)/(old+change):cost;
   const reason=s(d.reason,300);if(!reason)return err("Adjustment reason is required.");
   await DB.prepare("UPDATE products SET quantity_on_hand=?,average_cost=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(next,avg,id).run();
   await DB.prepare("INSERT INTO stock_adjustments(product_id,change_quantity,previous_quantity,new_quantity,reason,allow_negative,recorded_by) VALUES(?,?,?,?,?,?,?)").bind(id,change,old,next,reason,allow?1:0,"Operator").run();
   await DB.prepare("INSERT INTO stock_movements(product_id,movement_type,quantity,unit_cost,reference,note,balance_after,created_by) VALUES(?,?,?,?,?,?,?,'Operator')").bind(id,change>=0?"ADJUSTMENT_IN":"ADJUSTMENT_OUT",change,cost,s(d.reference,80)||null,reason,next).run();
   return json({success:true,previous_quantity:old,new_quantity:next});
  }
  if(d.action==="record_return"){
   const id=n(d.product_id),qty=n(d.quantity),reason=s(d.reason,300),p=await DB.prepare("SELECT id FROM products WHERE id=? AND is_active=1").bind(id).first();
   if(!p)return err("Product not found.",404);if(qty<=0||!reason)return err("Return quantity and reason are required.");
   const r=await DB.prepare("INSERT INTO stock_returns(product_id,customer_name,quantity,unit_cost,reference,reason) VALUES(?,?,?,?,?,?)").bind(id,s(d.customer_name,120)||null,qty,Math.max(0,n(d.unit_cost)),s(d.reference,80)||null,reason).run();
   return json({success:true,id:r.meta.last_row_id,status:"PENDING"},201);
  }
  if(d.action==="inspect_return"){
   const id=n(d.return_id),decision=s(d.decision,12),note=s(d.inspection_note,300);if(!["APPROVED","REJECTED"].includes(decision))return err("Choose an inspection decision.");
   const r=await DB.prepare("SELECT * FROM stock_returns WHERE id=?").bind(id).first();if(!r)return err("Return record not found.",404);if(r.status!=="PENDING")return err("This return has already been inspected.");
   if(decision==="APPROVED"){
    const p=await DB.prepare("SELECT * FROM products WHERE id=?").bind(r.product_id).first(),old=n(p.quantity_on_hand),qty=n(r.quantity),cost=n(r.unit_cost,p.average_cost);
    const avg=old>0?(old*n(p.average_cost)+qty*cost)/(old+qty):cost;
    await DB.prepare("UPDATE products SET quantity_on_hand=?,average_cost=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(old+qty,avg,r.product_id).run();
    await DB.prepare("INSERT INTO stock_movements(product_id,movement_type,quantity,unit_cost,reference,note,balance_after,created_by) VALUES(?,'RETURN_IN',?,?,?,?,?,'Operator')").bind(r.product_id,qty,r.unit_cost,r.reference,note||"Inspected customer return",old+qty).run();
   }
   await DB.prepare("UPDATE stock_returns SET status=?,inspection_note=?,inspected_by='Operator',inspected_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=? AND status='PENDING'").bind(decision,note||null,id).run();
   return json({success:true,status:decision});
  }
  return err("Unknown inventory action.");
 }catch(e){
  const m=String(e.message||"");if(m.includes("UNIQUE constraint failed: products.product_code"))return err("That product code already exists.");
  if(m.includes("no such table"))return err("Inventory database tables are missing. Run inventory-migration.sql on D1.",500);
  return err("Could not save inventory record: "+m,500);
 }
}
