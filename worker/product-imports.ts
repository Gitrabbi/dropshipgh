import type {CJDetailSnapshot} from './cj-details';
import {body,type AuthDB,type AuthStatement} from './auth';
import {normalizeImport,providers} from './import-providers';
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
type Existing={id:string;provider:string;external_id:string;title:string;description:string;category_id:string|null;supplier_id:string|null;status:string;revision:number;product_id:string|null};
const statuses=['draft','reviewed','rejected','catalogue_draft'];
export async function productImports(req:Request,db:AuthDB,path:string,actor:string):Promise<Response>{
 if(path==='/api/admin/import-providers')return req.method==='GET'?json({data:providers}):json({error:'Method not allowed'},405);
 const m=path.match(/^\/api\/admin\/product-imports(?:\/([a-zA-Z0-9_-]{1,100}))?(?:\/(transfer))?$/);
 if(!m)return json({error:'Not found'},404);
 const [,id,action]=m;
 if(req.method==='GET'&&!action){
 if(id){const row=await db.prepare('SELECT * FROM product_imports WHERE id=?').bind(id).first();return row?json({data:row}):json({error:'Not found'},404);}
 const p=new URL(req.url).searchParams,provider=p.get('provider')||'',status=p.get('status')||'',q=(p.get('q')||'').trim(),offset=p.get('offset')||'0';
 if((provider&&!providers.some(x=>x.id===provider))||(status&&!statuses.includes(status))||q.length>160||!/^\d+$/.test(offset)||Number(offset)>100000)return json({error:'Invalid filter'},400);
 const like='%'+q.replace(/[!%_]/g,c=>'!'+c)+'%';
 const rows=await db.prepare("SELECT i.*,c.name AS category_name,c.active AS category_active,s.name AS supplier_name,s.verification_status AS supplier_verification_status, d.revision AS detail_revision, CASE WHEN d.import_id IS NULL THEN 0 ELSE (SELECT COUNT(*) FROM json_each(d.snapshot_json,'$.variants') j WHERE json_extract(j.value,'$.combined')=0 AND (i.product_id IS NULL OR EXISTS(SELECT 1 FROM import_variant_mappings m WHERE m.import_id=i.id AND m.external_variant_id=json_extract(j.value,'$.vid')))) END AS variant_count, CASE WHEN i.product_id IS NOT NULL THEN (SELECT COUNT(*) FROM product_images im WHERE im.product_id=i.product_id) WHEN d.import_id IS NULL THEN 0 ELSE json_array_length(d.snapshot_json,'$.images') END AS image_count, (SELECT COUNT(*) FROM cj_variant_pricing e JOIN catalogue_fx fx ON fx.id=1 AND fx.revision=e.fx_revision JOIN json_each(d.snapshot_json,'$.variants') j ON json_extract(j.value,'$.vid')=e.external_variant_id WHERE e.import_id=i.id AND e.snapshot_revision=d.revision AND json_extract(j.value,'$.combined')=0 AND (i.product_id IS NULL OR EXISTS(SELECT 1 FROM import_variant_mappings m WHERE m.import_id=i.id AND m.external_variant_id=e.external_variant_id)) AND json_extract(j.value,'$.price_usd')=e.usd_price AND json_extract(e.totals_json,'$.selling_pesewas') BETWEEN 1 AND 100000000000) AS priced_count, COALESCE(pub.approved,0) AS publication_approved, p.status AS catalogue_status FROM product_imports i LEFT JOIN categories c ON c.id=i.category_id LEFT JOIN suppliers s ON s.id=i.supplier_id LEFT JOIN cj_import_details d ON d.import_id=i.id LEFT JOIN cj_publications pub ON pub.import_id=i.id LEFT JOIN products p ON p.id=i.product_id WHERE (?='' OR i.provider=?) AND (?='' OR i.status=?) AND (i.title LIKE ? ESCAPE '!' OR i.external_id LIKE ? ESCAPE '!') ORDER BY i.updated_at DESC,i.id LIMIT 26 OFFSET ?").bind(provider,provider,status,status,like,like,Number(offset)).all();
 return json({data:rows.results.slice(0,25),pagination:{offset:Number(offset),has_more:rows.results.length>25}});
 }
 if(req.method!=='POST'&&req.method!=='PATCH')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Request origin not allowed'},403);
 const d=await body(req,16384);if(!d)return json({error:'Invalid request'},400);
 const old=id?await db.prepare('SELECT * FROM product_imports WHERE id=?').bind(id).first<Existing>():null;
 if(id&&!old)return json({error:'Not found'},404);
 if(old&&d.revision!==old.revision)return json({error:'Draft changed. Refresh before editing.'},409);
 if(old?.status==='catalogue_draft')return json({error:'Already transferred to catalogue'},409);
 if(action==='transfer'){
 if(req.method!=='POST'||!old||old.status!=='reviewed'||!old.category_id||!old.supplier_id)return json({error:'Review the import and assign category and supplier first'},400);
 const key=crypto.randomUUID(),slug='import-'+key;
 const extra:AuthStatement[]=[];
 if(old.provider==='cj'){
 const detail=await db.prepare('SELECT snapshot_json,revision FROM cj_import_details WHERE import_id=?').bind(id).first<{snapshot_json:string;revision:number}>();
 if(!detail)return json({error:'Fetch CJ product details before transferring this draft'},400);
 const snapshot=JSON.parse(detail.snapshot_json) as CJDetailSnapshot;
 if(!snapshot.variants.length||snapshot.variants.every(v=>v.combined))return json({error:'No supported individual variants are available'},400);
 const supported=snapshot.variants.filter(v=>!v.combined);
 const selective=d.variant_ids!==undefined||d.image_urls!==undefined;
 if(selective&&d.snapshot_revision!==detail.revision)return json({error:'Supplier details changed. Reopen listing and review selections.'},409);
 const ids=d.variant_ids===undefined?supported.map(v=>v.vid):d.variant_ids;
 const gallery=d.image_urls===undefined?snapshot.images:d.image_urls;
 if(!Array.isArray(ids)||!ids.length||ids.length>150||new Set(ids).size!==ids.length||!ids.every((v:unknown)=>typeof v==='string'&&supported.some(x=>x.vid===v)))return json({error:'Select at least one valid supported variant'},400);
 if(!Array.isArray(gallery)||gallery.length>30||new Set(gallery).size!==gallery.length||!gallery.every((u:unknown)=>typeof u==='string'&&snapshot.images.includes(u))||(selective&&!gallery.length))return json({error:'Select at least one valid supplier image'},400);
 extra.push(db.prepare("INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,metadata_json) SELECT ?,?,'cj_selection','product_imports',CASE WHEN EXISTS(SELECT 1 FROM cj_import_details WHERE import_id=? AND revision=?) THEN ? ELSE NULL END,?").bind(crypto.randomUUID(),actor,id,detail.revision,id,JSON.stringify({variant_ids:ids,image_urls:gallery})));
 for(const v of supported.filter(v=>ids.includes(v.vid))){
 const variant=crypto.randomUUID();
 extra.push(db.prepare("INSERT INTO product_variants(id,product_id,sku,label,options_json,active) VALUES (?,?,?,?,?,0)").bind(variant,key,'cj-'+variant,v.label,JSON.stringify({'CJ option':v.label})));
 extra.push(db.prepare('INSERT INTO import_variant_mappings(import_id,external_variant_id,variant_id) VALUES (?,?,?)').bind(id,v.vid,variant));
 }
 for(const [i,url] of (gallery as string[]).entries())extra.push(db.prepare('INSERT INTO product_images(id,product_id,source_url,sort_order) VALUES (?,?,?,?)').bind(crypto.randomUUID(),key,url,i));
 for(const [name,value] of [['Supplier category',snapshot.category],['Selling unit',snapshot.unit],['Product weight (g)',snapshot.weight_g===null?'':String(snapshot.weight_g)]])if(value)extra.push(db.prepare('INSERT INTO product_specifications(product_id,name,value) VALUES (?,?,?)').bind(key,name,value));
 }
 // A conditional update followed by a trigger-free insert would risk orphan products.
 // Insert and update in one batch; the NOT NULL guard below aborts the entire batch if the revision has changed.
 try{
 await db.batch([
 db.prepare("INSERT INTO products(id,category_id,slug,name,description,status) SELECT ?,category_id,?,title,description,'draft' FROM product_imports WHERE id=? AND revision=? AND status='reviewed'").bind(key,slug,id,old.revision),
 ...extra,
 db.prepare("UPDATE product_imports SET product_id=?,status='catalogue_draft',actor_id=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND revision=? AND status='reviewed'").bind(key,actor,id,old.revision),
 db.prepare("INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) SELECT ?,?,'import_draft','products',CASE WHEN EXISTS(SELECT 1 FROM product_imports WHERE id=? AND product_id=?) THEN ? ELSE NULL END").bind(crypto.randomUUID(),actor,id,key,key)
 ]);
 }catch{return json({error:'Transfer failed or draft changed. Refresh and retry.'},409);}
 return json({product_id:key,status:'catalogue_draft'},201);
 }
 if((req.method==='POST'&&id)||(req.method==='PATCH'&&!id))return json({error:'Invalid resource path'},400);
 const p=normalizeImport(d);if(!p)return json({error:'Check provider, product ID, HTTPS reference, title, currency and source price'},400);
 if(old&&(old.provider!==p.provider||old.external_id!==p.external_id))return json({error:'Provider and external ID cannot be changed'},400);
 const status=d.status??'draft',category=d.category_id||null,supplier=d.supplier_id||null,notes=typeof d.review_notes==='string'?d.review_notes.trim():'';
 if(typeof status!=='string'||!['draft','reviewed','rejected'].includes(status)||notes.length>2000||(category!==null&&(typeof category!=='string'||category.length>100))||(supplier!==null&&(typeof supplier!=='string'||supplier.length>100)))return json({error:'Invalid review fields'},400);
 if(category&&!await db.prepare('SELECT id FROM categories WHERE id=?').bind(category).first())return json({error:'Category not found'},400);
 if(supplier&&!await db.prepare('SELECT id FROM suppliers WHERE id=?').bind(supplier).first())return json({error:'Supplier not found'},400);
 if(status==='reviewed'&&(!category||!supplier||!notes||d.confirm_review!==true))return json({error:'Assign category and supplier, record review evidence and confirm review'},400);
 const key=id||crypto.randomUUID();
 try{
 const changed=old?await db.prepare("UPDATE product_imports SET source_url=?,title=?,description=?,source_currency=?,source_price_minor=?,category_id=?,supplier_id=?,status=?,review_notes=?,actor_id=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND revision=? AND status<>'catalogue_draft' RETURNING id").bind(p.source_url,p.title,p.description,p.source_currency,p.source_price_minor,category,supplier,status,notes,actor,key,old.revision).first():await db.prepare("INSERT INTO product_imports(id,provider,external_id,source_url,title,description,source_currency,source_price_minor,category_id,supplier_id,status,review_notes,actor_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id").bind(key,p.provider,p.external_id,p.source_url,p.title,p.description,p.source_currency,p.source_price_minor,category,supplier,status,notes,actor).first();
 if(!changed)return json({error:'Draft changed. Refresh and retry.'},409);
 }catch{return json({error:'Import already exists or references are invalid. Search the register for the external product ID.'},409);}
 return json({id:key,status},old?200:201);
}
