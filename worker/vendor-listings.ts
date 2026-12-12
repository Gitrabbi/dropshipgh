import {body,rate,type AuthDB} from './auth';
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const str=(x:unknown,max:number)=>typeof x==='string'&&x.trim().length<=max?x.trim():null;
const int=(x:unknown,min:number,max:number):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;
export async function vendorListings(req:Request,db:AuthDB,actor:string,admin:boolean){
 const p=new URL(req.url).searchParams,vendor=p.get('vendor_id')||'',offset=p.get('offset')||'0';
 const gate='EXISTS(SELECT 1 FROM marketplace_vendor_eligible_members WHERE vendor_id=? AND user_id=?)';
 if(!admin&&(!vendor||!await db.prepare('SELECT 1 WHERE '+gate).bind(vendor,actor).first()))return json({error:'Store access unavailable'},404);
 if(req.method==='GET'){
 if(!/^\d{1,5}$/.test(offset))return json({error:'Invalid offset'},400);
 const rows=await db.prepare('SELECT l.*,v.store_name,c.name AS category_name,(SELECT offer_id FROM marketplace_listing_links WHERE listing_id=l.id) AS linked_offer_id FROM marketplace_vendor_listings l JOIN marketplace_vendors v ON v.id=l.vendor_id JOIN categories c ON c.id=l.category_id '+(admin?'':'WHERE l.vendor_id=? AND '+gate)+' ORDER BY l.updated_at DESC,l.id LIMIT 26 OFFSET ?').bind(...(admin?[Number(offset)]:[vendor,vendor,actor,Number(offset)])).all();
 const categories=admin?[]:(await db.prepare("SELECT id,name FROM categories WHERE active=1 ORDER BY name LIMIT 500").all()).results;
 return json({data:rows.results.slice(0,25),has_more:rows.results.length>25,categories});
 }
 if(!['POST','PATCH'].includes(req.method)||admin&&req.method!=='PATCH')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Request origin not allowed'},403);
 if(!await rate(db,'vendor-listings:'+actor,100))return json({error:'Too many requests'},429);
 const d=await body(req,16384);if(!d)return json({error:'Invalid request'},400);
 const id=str(d.id,100),rev=d.revision;
 if(req.method==='PATCH'&&(!id||!int(rev,1,100000000)))return json({error:'Listing and revision required'},400);
 try{
 if(admin){
 const note=str(d.review_note,1000);
 if(!note||!['accepted','rejected'].includes(d.status)||d.confirm_review!==true)return json({error:'Review note and confirmation required'},400);
 const row=await db.prepare("UPDATE marketplace_vendor_listings SET status=?,review_note=?,reviewed_by=?,actor_id=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND revision=? AND status='submitted' AND NOT EXISTS(SELECT 1 FROM marketplace_vendor_members m WHERE m.vendor_id=marketplace_vendor_listings.vendor_id AND m.user_id=? AND m.status<>'revoked') RETURNING id,status,revision").bind(d.status,note,actor,actor,id!,rev,actor).first();
 return row?json({data:row}):json({error:'Listing changed or review unavailable'},409);
 }
 const name=str(d.product_name,120),description=str(d.description,5000),label=str(d.variant_label,120),sku=str(d.seller_sku,100),cat=str(d.category_id,100),image=str(d.image_reference??'',2048);
 const price=d.price_pesewas,stock=d.stock_quantity,min=d.delivery_min_days,max=d.delivery_max_days;
 if(!name||description===null||!label||!sku||!cat||image===null||!int(price,1,100000000)||!int(stock,0,1000000)||!int(min,0,90)||!int(max,min,90))return json({error:'Check product, price, quantity and delivery fields'},400);
 if(image){try{const u=new URL(image);if(u.protocol!=='https:'||u.username||u.password)throw Error();}catch{return json({error:'Use an HTTPS image reference'},400);}}
 if(!await db.prepare('SELECT id FROM categories WHERE id=? AND active=1').bind(cat).first())return json({error:'Select an active category'},400);
 const values=[cat,name,description,label,sku,image,price,stock,min,max];
 if(req.method==='POST'){
 const row=await db.prepare('INSERT INTO marketplace_vendor_listings(id,vendor_id,category_id,product_name,description,variant_label,seller_sku,image_reference,price_pesewas,stock_quantity,delivery_min_days,delivery_max_days,actor_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id,status,revision').bind(crypto.randomUUID(),vendor,...values,actor).first();return json({data:row},201);
 }
 if(!['draft','submitted'].includes(d.status))return json({error:'Invalid listing status'},400);
 const row=await db.prepare("UPDATE marketplace_vendor_listings SET category_id=?,product_name=?,description=?,variant_label=?,seller_sku=?,image_reference=?,price_pesewas=?,stock_quantity=?,delivery_min_days=?,delivery_max_days=?,status=?,actor_id=?,reviewed_by=NULL,review_note=NULL,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND vendor_id=? AND revision=? AND status IN ('draft','rejected') AND "+gate+" RETURNING id,status,revision").bind(...values,d.status,actor,id!,vendor,rev,vendor,actor).first();
 return row?json({data:row}):json({error:'Listing changed or unavailable'},409);
 }catch{return json({error:'Unable to save listing; check SKU and current permissions'},409);}
}
