import type {AuthDB,AuthStatement} from './auth';
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const str=(v:unknown,max=120)=>typeof v==='string'&&v.trim().length>0&&v.trim().length<=max?v.trim():null;
const country=(v:unknown)=>typeof v==='string'&&/^[A-Z]{2}$/.test(v);
const integer=(v:unknown,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=max;
async function payload(req:Request){if(req.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase()!=='application/json')return null;const reader=req.body?.getReader();if(!reader)return null;let n=0,s='';const decoder=new TextDecoder();try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>16384){await reader.cancel();return null;}s+=decoder.decode(value,{stream:true});}const d=JSON.parse(s+decoder.decode());return d&&typeof d==='object'&&!Array.isArray(d)?d:null;}catch{return null;}}
export async function manageSuppliers(req:Request,db:AuthDB,path:string,actor:string):Promise<Response>{
 if(path==='/api/admin/offer-options'&&req.method==='GET'){
 const q=(new URL(req.url).searchParams.get('q')||'').trim().slice(0,100),like='%'+q.replace(/[!%_]/g,c=>'!'+c)+'%';
 const suppliers=await db.prepare("SELECT id,name,country_code,verification_status FROM suppliers WHERE name LIKE ? ESCAPE '!' OR id=? ORDER BY name,id LIMIT 100").bind(like,q).all();
 const variants=await db.prepare("SELECT v.id,v.sku,v.label,p.name AS product FROM product_variants v JOIN products p ON p.id=v.product_id WHERE p.name LIKE ? ESCAPE '!' OR v.sku LIKE ? ESCAPE '!' OR v.id=? ORDER BY p.name,v.sku LIMIT 100").bind(like,like,q).all();
 return reply({suppliers:suppliers.results,variants:variants.results});
 }
 const m=path.match(/^\/api\/admin\/(suppliers|offers)(?:\/([a-zA-Z0-9_-]{1,100}))?$/);if(!m)return reply({error:'Not found'},404);
 const [,kind,id]=m,table=kind==='suppliers'?'suppliers':'supplier_offers';
 if(req.method==='GET'){if(!id)return reply({error:'Not found'},404);const row=await db.prepare('SELECT * FROM '+table+' WHERE id=?').bind(id).first();return row?reply({data:row}):reply({error:'Not found'},404);}
 if(req.method!=='POST'&&req.method!=='PATCH')return reply({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return reply({error:'Request origin not allowed'},403);
 const create=req.method==='POST';if(create===!!id)return reply({error:'Invalid resource path'},400);
 const d=await payload(req);if(!d)return reply({error:'Invalid JSON request'},400);
 const key=id||crypto.randomUUID(),old=create?null:await db.prepare('SELECT * FROM '+table+' WHERE id=?').bind(key).first();if(!create&&!old)return reply({error:'Not found'},404);
 let stmt:AuthStatement,extra:AuthStatement[]=[];let metadata:Record<string,unknown>={};
 if(kind==='suppliers'){
 const name=str(d.name),code=d.country_code,status=d.verification_status;
 if(!name||!country(code)||!['pending','verified','rejected','suspended'].includes(status))return reply({error:'Invalid supplier fields'},400);
 if(status==='verified'&&old?.verification_status!=='verified'&&d.confirm_review!==true)return reply({error:'Confirm supplier review before verification'},400);
 if(status==='verified'&&old&&old.country_code!==code&&d.confirm_review!==true)return reply({error:'Confirm review of changed supplier country'},400);
 stmt=create?db.prepare('INSERT INTO suppliers(id,name,country_code,verification_status) VALUES (?,?,?,?)').bind(key,name,code,status):db.prepare('UPDATE suppliers SET name=?,country_code=?,verification_status=? WHERE id=?').bind(name,code,status,key);
 if(status!=='verified'||(old&&(old.country_code!==code||old.name!==name)))extra.push(db.prepare("UPDATE supplier_offers SET status='suspended',verified_at=NULL,updated_at=CURRENT_TIMESTAMP WHERE supplier_id=? AND status='active'").bind(key));
 metadata={previous_status:old?.verification_status??null,status,country_code:code,review_confirmed:d.confirm_review===true};
 }else{
 const supplier=str(d.supplier_id,100),variant=str(d.variant_id,100),sku=str(d.supplier_sku,100),dispatch=d.dispatch_country,region=d.source_region,price=d.price_pesewas,stock=d.stock_status,quantity=d.stock_quantity??null,min=d.delivery_min_days??null,max=d.delivery_max_days??null,status=d.status;
 if(!supplier||!variant||!sku||!country(dispatch)||region!==(dispatch==='GH'?'local':'international')||!integer(price,100000000000)||!['unknown','in_stock','out_of_stock','on_request'].includes(stock)||!['draft','active','suspended','archived'].includes(status))return reply({error:'Invalid offer fields'},400);
 if(quantity!==null&&!integer(quantity,100000000))return reply({error:'Invalid stock quantity'},400);
 if((stock==='in_stock'&&quantity===0)||(stock==='out_of_stock'&&quantity!==null&&quantity!==0))return reply({error:'Stock status conflicts with quantity'},400);
 if(!((min===null&&max===null)||(integer(min,3650)&&integer(max,3650)&&max>=min)))return reply({error:'Invalid delivery range'},400);
 if(old&&(old.supplier_id!==supplier||old.variant_id!==variant))return reply({error:'Supplier and variant cannot be reassigned; create a new offer'},400);
 const s=await db.prepare('SELECT verification_status FROM suppliers WHERE id=?').bind(supplier).first<{verification_status:string}>();
 if(!s||!await db.prepare('SELECT id FROM product_variants WHERE id=?').bind(variant).first())return reply({error:'Supplier or variant not found'},400);
 if(status==='active'&&(s.verification_status!=='verified'||d.confirm_review!==true))return reply({error:'Active offers require a verified supplier and explicit offer review'},400);
 const verified=status==='active'?new Date().toISOString():null;
 const values=[sku,dispatch,region,price,stock,quantity,min,max,status,verified] as (string|number|null)[];
 stmt=create?db.prepare('INSERT INTO supplier_offers(id,supplier_id,variant_id,supplier_sku,dispatch_country,source_region,price_pesewas,stock_status,stock_quantity,delivery_min_days,delivery_max_days,status,verified_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(key,supplier,variant,...values):db.prepare('UPDATE supplier_offers SET supplier_sku=?,dispatch_country=?,source_region=?,price_pesewas=?,stock_status=?,stock_quantity=?,delivery_min_days=?,delivery_max_days=?,status=?,verified_at=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(...values,key);
 metadata={previous_status:old?.status??null,status,supplier_id:supplier,variant_id:variant,price_pesewas:price,review_confirmed:d.confirm_review===true};
 }
 try{await db.batch([stmt,...extra,db.prepare('INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,metadata_json) VALUES (?,?,?,?,?,?)').bind(crypto.randomUUID(),actor,create?'create':'update',table,key,JSON.stringify(metadata))]);}catch{return reply({error:'Unable to save record; check references and unique supplier SKU'},409);}
 return reply({id:key,ok:true},create?201:200);
}
