import {body,rate,type AuthDB} from './auth';
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function vendorCatalogue(req:Request,db:AuthDB,actor:string){
 if(req.method==='GET'){
 const q=(new URL(req.url).searchParams.get('q')||'').trim().slice(0,120),like='%'+q.replace(/[!%_]/g,c=>'!'+c)+'%';
 const rows=await db.prepare("SELECT v.id,v.label,v.sku,p.name AS product,p.status,c.name AS category,p.category_id FROM product_variants v JOIN products p ON p.id=v.product_id JOIN categories c ON c.id=p.category_id WHERE c.active=1 AND p.status<>'archived' AND (p.name LIKE ? ESCAPE '!' OR v.sku LIKE ? ESCAPE '!' OR v.id=?) ORDER BY p.name,v.label LIMIT 100").bind(like,like,q).all();
 return json({data:rows.results});
 }
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Request origin not allowed'},403);
 if(!await rate(db,'vendor-catalogue:'+actor,100))return json({error:'Too many requests'},429);
 const d=await body(req);if(!d||typeof d.listing_id!=='string'||typeof d.variant_id!=='string'||d.confirm_review!==true||d.listing_id.length>100||d.variant_id.length>100)return json({error:'Confirm matching product and variant'},400);
 const existing=await db.prepare('SELECT offer_id,variant_id FROM marketplace_listing_links WHERE listing_id=?').bind(d.listing_id).first();
 if(existing)return existing.variant_id===d.variant_id?json({data:existing}):json({error:'Listing already linked'},409);
 const id=crypto.randomUUID();
 try{await db.prepare('INSERT INTO marketplace_listing_links(listing_id,variant_id,offer_id,actor_id) VALUES (?,?,?,?)').bind(d.listing_id,d.variant_id,id,actor).run();return json({data:{offer_id:id,variant_id:d.variant_id}},201);}catch{return json({error:'Unable to link: check approval, category, supplier SKU and vendor eligibility'},409);}
}
