import type {AuthDB} from './auth';
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const scope=" FROM marketplace_vendor_eligible_members e JOIN marketplace_vendors v ON v.id=e.vendor_id WHERE e.user_id=?";
export async function sellerCentre(req:Request,db:AuthDB,actor:string){
 if(req.method!=='GET')return json({error:'Method not allowed'},405);
 const params=new URL(req.url).searchParams,id=params.get('vendor_id'),raw=params.get('offset')||'0';
 if(!/^\d{1,5}$/.test(raw)||id!==null&&!/^[a-zA-Z0-9_-]{1,100}$/.test(id))return json({error:'Invalid store or pagination'},400);
 const stores=await db.prepare("SELECT v.id,v.store_name,v.slug,e.membership_role"+scope+" ORDER BY v.store_name,v.id LIMIT 100").bind(actor).all();
 if(!id)return json({stores:stores.results});
 const store=await db.prepare("SELECT v.id,v.store_name,v.slug,v.status,e.membership_role,v.created_at"+scope+" AND v.id=?").bind(actor,id).first();
 if(!store)return json({error:'Store access unavailable'},404);
 // Each query rechecks live membership and supplier verification. No customer/order data or private supplier evidence.
 const metrics=await db.prepare("SELECT count(o.id) AS offers,count(CASE WHEN o.status='active' THEN 1 END) AS active_offers,count(CASE WHEN o.status='draft' THEN 1 END) AS draft_offers,count(CASE WHEN o.stock_status='unknown' THEN 1 END) AS unknown_stock_offers,count(CASE WHEN o.stock_status='out_of_stock' OR o.stock_quantity=0 THEN 1 END) AS out_of_stock_offers FROM marketplace_vendor_eligible_members e LEFT JOIN supplier_offers o ON o.supplier_id=e.supplier_id WHERE e.user_id=? AND e.vendor_id=? GROUP BY e.vendor_id").bind(actor,id).first();
 if(!metrics)return json({error:'Store access unavailable'},404);
 const offers=await db.prepare("SELECT o.id,p.name AS product,p.status AS product_status,v.label AS variant,v.active AS variant_active,o.supplier_sku,o.price_pesewas,o.stock_status,o.stock_quantity,o.status,o.dispatch_country,o.updated_at,(SELECT count(*) FROM marketplace_listing_links l WHERE l.offer_id=o.id) AS linked FROM marketplace_vendor_eligible_members e JOIN supplier_offers o ON o.supplier_id=e.supplier_id JOIN product_variants v ON v.id=o.variant_id JOIN products p ON p.id=v.product_id WHERE e.user_id=? AND e.vendor_id=? ORDER BY o.updated_at DESC,o.id LIMIT 26 OFFSET ?").bind(actor,id,Number(raw)).all();
 return json({store,metrics,offers:offers.results.slice(0,25),has_more:offers.results.length>25});
}
