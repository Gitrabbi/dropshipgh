import {body,rate,type AuthDB} from './auth';
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function vendorInventory(req:Request,db:AuthDB,actor:string){
 if(req.method!=='PATCH')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Request origin not allowed'},403);
 if(!await rate(db,'vendor-inventory:'+actor,100))return json({error:'Too many requests'},429);
 const d=await body(req);if(!d||typeof d.vendor_id!=='string'||typeof d.offer_id!=='string'||typeof d.version!=='string'||d.vendor_id.length>100||d.offer_id.length>100||d.version.length>100||!Number.isSafeInteger(d.stock_quantity)||d.stock_quantity<0||d.stock_quantity>1000000||!Number.isSafeInteger(d.price_pesewas)||d.price_pesewas<1||d.price_pesewas>100000000)return json({error:'Invalid inventory values'},400);
 const key=crypto.randomUUID(),version=new Date().toISOString()+'-'+key;
 try{await db.batch([db.prepare("UPDATE supplier_offers SET stock_quantity=?,stock_status=?,price_pesewas=?,updated_at=? WHERE id=? AND updated_at=? AND status IN ('draft','active') AND dispatch_country='GH' AND EXISTS(SELECT 1 FROM marketplace_listing_links l JOIN marketplace_vendor_listings vl ON vl.id=l.listing_id JOIN marketplace_vendor_eligible_members e ON e.vendor_id=vl.vendor_id AND e.supplier_id=supplier_offers.supplier_id WHERE l.offer_id=supplier_offers.id AND e.vendor_id=? AND e.user_id=?)").bind(d.stock_quantity,d.stock_quantity>0?'in_stock':'out_of_stock',d.price_pesewas,version,d.offer_id,d.version,d.vendor_id,actor),db.prepare("INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,metadata_json) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM supplier_offers WHERE id=? AND updated_at=?)").bind(key,actor,'inventory_update','supplier_offers',d.offer_id,JSON.stringify({stock_quantity:d.stock_quantity,price_pesewas:d.price_pesewas}),d.offer_id,version)]);
 const row=await db.prepare("SELECT id,updated_at FROM supplier_offers WHERE id=? AND updated_at=?").bind(d.offer_id,version).first();
 if(!row)return json({error:'Offer changed or unavailable. Refresh and retry.'},409);
 return json({data:row});
 }catch{return json({error:'Unable to confirm inventory update. Refresh before retrying.'},503);}
}
