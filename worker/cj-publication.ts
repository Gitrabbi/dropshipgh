import {body,type AuthDB,type AuthStatement} from './auth';
import type {CJDetailSnapshot} from './cj-details';
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
type Item={id:string;product_id:string;name:string;description:string;slug:string;status:string;supplier_id:string|null;verification_status:string|null;category_active:number;country_code:string|null};
type Mapped={variant_id:string;external_variant_id:string;label:string;revision:number|null;snapshot_revision:number|null;fx_revision:number|null;usd_price:string|null;totals_json:string|null};
export async function publication(req:Request,db:AuthDB,path:string,actor:string){
 const m=path.match(/^\/api\/admin\/product-imports\/([A-Za-z0-9_-]{1,100})\/publication$/);if(!m)return json({error:'Not found'},404);
 const key=m[1];
 const item=await db.prepare("SELECT i.id,i.product_id,i.supplier_id,p.name,p.description,p.slug,p.status,s.verification_status,s.country_code,c.active AS category_active FROM product_imports i JOIN products p ON p.id=i.product_id JOIN categories c ON c.id=p.category_id LEFT JOIN suppliers s ON s.id=i.supplier_id WHERE i.id=? AND i.provider='cj'").bind(key).first<Item>();
 if(!item)return json({error:'Transfer the reviewed CJ draft to the catalogue first'},404);
 if(req.method!=='GET'&&req.method!=='POST')return json({error:'Method not allowed'},405);
 if(req.method==='POST'&&req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Request origin not allowed'},403);
 const current=await db.prepare('SELECT approved FROM cj_publications WHERE import_id=?').bind(key).first<{approved:number}>();
 const detail=await db.prepare('SELECT snapshot_json,revision FROM cj_import_details WHERE import_id=?').bind(key).first<{snapshot_json:string;revision:number}>();
 const fx=await db.prepare('SELECT revision FROM catalogue_fx WHERE id=1').first<{revision:number}>();
 const images=(await db.prepare('SELECT source_url FROM product_images WHERE product_id=? ORDER BY sort_order LIMIT 30').bind(item.product_id).all<{source_url:string}>()).results.map(x=>x.source_url);
 const mappings=(await db.prepare("SELECT m.variant_id,m.external_variant_id,v.label,e.revision,e.snapshot_revision,e.fx_revision,e.usd_price,e.totals_json FROM import_variant_mappings m JOIN product_variants v ON v.id=m.variant_id AND v.product_id=? LEFT JOIN cj_variant_pricing e ON e.import_id=m.import_id AND e.external_variant_id=m.external_variant_id WHERE m.import_id=? ORDER BY m.external_variant_id").bind(item.product_id,key).all<Mapped>()).results;
 const snap=detail?JSON.parse(detail.snapshot_json) as CJDetailSnapshot:null;
 const variants=mappings.map(v=>{const source=snap?.variants.find(x=>x.vid===v.external_variant_id&&!x.combined);const amount=v.totals_json?JSON.parse(v.totals_json).selling_pesewas:null;const valid=!!source&&source.price_usd!==null&&source.price_usd===v.usd_price&&!!fx&&!!detail&&v.fx_revision===fx.revision&&v.snapshot_revision===detail.revision&&v.revision!==null&&Number.isSafeInteger(amount)&&amount>0&&amount<=100000000000;return {...v,amount:valid?Number(amount):null};});
 const checks=[{label:'Verified registered supplier',ok:item.verification_status==='verified'},{label:'Active category and non-archived product',ok:item.category_active===1&&item.status!=='archived'},{label:'Product title and description',ok:!!item.name.trim()&&!!item.description.trim()},{label:'Product images',ok:images.length>0},{label:'Selected variants mapped to supported supplier options',ok:!!snap&&variants.length>0&&new Set(variants.map(v=>v.external_variant_id)).size===variants.length&&variants.every(v=>snap.variants.some(x=>x.vid===v.external_variant_id&&!x.combined))},{label:'Current positive GHS price for every selected variant',ok:variants.length>0&&variants.every(v=>v.amount!==null)}];
 const ready=checks.every(c=>c.ok);
 const state={ready,approved:current?.approved===1,slug:item.slug,name:item.name,description:item.description,images,checks,variants:variants.map(v=>({vid:v.external_variant_id,label:v.label,price_pesewas:v.amount})),fx_revision:fx?.revision??null,snapshot_revision:detail?.revision??null};
 if(req.method==='GET')return json(state);
 const d=await body(req,4096);if(!d)return json({error:'Invalid request'},400);
 if(d.action==='unpublish'){
 await db.batch([db.prepare('UPDATE cj_publications SET approved=0,actor_id=?,updated_at=CURRENT_TIMESTAMP WHERE import_id=?').bind(actor,key),db.prepare("UPDATE supplier_offers SET status='suspended',verified_at=NULL WHERE id IN (SELECT offer_id FROM cj_published_offers WHERE import_id=?)").bind(key),db.prepare("UPDATE products SET status='draft' WHERE id=? AND status='active'").bind(item.product_id),db.prepare("INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) VALUES (?,?,'unpublish','product_imports',?)").bind(crypto.randomUUID(),actor,key)]);
 return json({approved:false});
 }
 if(d.action!=='publish'||d.confirm!==true||!ready||!fx||!detail||d.fx_revision!==fx.revision||d.snapshot_revision!==detail.revision)return json({error:'Complete readiness checks and explicitly approve current prices'},409);
 const dispatch=d.dispatch_country;
 if(typeof dispatch!=='string'||!/^[A-Z]{2}$/.test(dispatch))return json({error:'Enter a reviewed dispatch country (two-letter country code)'},400);
 // Each write is in a single D1 batch. NOT NULL audit guards roll back concurrent changes.
 const guard="EXISTS(SELECT 1 FROM catalogue_fx WHERE id=1 AND revision=?) AND EXISTS(SELECT 1 FROM cj_import_details WHERE import_id=? AND revision=?) AND EXISTS(SELECT 1 FROM suppliers WHERE id=? AND verification_status='verified') AND EXISTS(SELECT 1 FROM products p JOIN categories c ON c.id=p.category_id WHERE p.id=? AND p.status<>'archived' AND c.active=1 AND trim(p.name)<>'' AND trim(p.description)<>'')";
 const stmts:AuthStatement[]=[db.prepare("INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) SELECT ?,?,'publish_guard','product_imports',CASE WHEN "+guard+" THEN ? ELSE NULL END").bind(crypto.randomUUID(),actor,fx.revision,key,detail.revision,item.supplier_id,item.product_id,key),db.prepare("INSERT INTO cj_publications(import_id,approved,actor_id) VALUES (?,1,?) ON CONFLICT(import_id) DO UPDATE SET approved=1,actor_id=excluded.actor_id,updated_at=CURRENT_TIMESTAMP").bind(key,actor)];
 const existing=(await db.prepare('SELECT offer_id,external_variant_id FROM cj_published_offers WHERE import_id=?').bind(key).all<{offer_id:string;external_variant_id:string}>()).results;
 for(const v of variants){
 const previous=existing.find(x=>x.external_variant_id===v.external_variant_id),offer=previous?.offer_id??crypto.randomUUID();
 stmts.push(db.prepare("INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) SELECT ?,?,'price_guard','product_imports',CASE WHEN EXISTS(SELECT 1 FROM cj_variant_pricing WHERE import_id=? AND external_variant_id=? AND revision=? AND fx_revision=? AND snapshot_revision=?) THEN ? ELSE NULL END").bind(crypto.randomUUID(),actor,key,v.external_variant_id,v.revision,fx.revision,detail.revision,key));
 if(previous)stmts.push(db.prepare("UPDATE supplier_offers SET dispatch_country=?,source_region=?,price_pesewas=?,stock_status='unknown',stock_quantity=NULL,delivery_min_days=NULL,delivery_max_days=NULL,status='active',verified_at=CURRENT_TIMESTAMP WHERE id=? AND supplier_id=? AND variant_id=?").bind(dispatch,dispatch==='GH'?'local':'international',v.amount,offer,item.supplier_id,v.variant_id));
 else stmts.push(db.prepare("INSERT INTO supplier_offers(id,supplier_id,variant_id,supplier_sku,dispatch_country,source_region,price_pesewas,stock_status,status,verified_at) VALUES (?,?,?,?,?,?,?,'unknown','active',CURRENT_TIMESTAMP)").bind(offer,item.supplier_id,v.variant_id,'cj-'+offer,dispatch,dispatch==='GH'?'local':'international',v.amount));
 stmts.push(db.prepare("INSERT INTO cj_published_offers(offer_id,import_id,external_variant_id,price_revision) VALUES (?,?,?,?) ON CONFLICT(import_id,external_variant_id) DO UPDATE SET price_revision=excluded.price_revision").bind(offer,key,v.external_variant_id,v.revision));
 stmts.push(db.prepare('UPDATE product_variants SET active=1 WHERE id=? AND product_id=?').bind(v.variant_id,item.product_id));
 }
 stmts.push(db.prepare("UPDATE products SET status='active',updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(item.product_id),db.prepare("INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) VALUES (?,?,'publish','product_imports',?)").bind(crypto.randomUUID(),actor,key));
 try{await db.batch(stmts);}catch{return json({error:'Publication failed; refresh readiness and check supplier offers'},409);}
 return json({approved:true,slug:item.slug});
}
