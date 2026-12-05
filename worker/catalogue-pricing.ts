import {body,type AuthDB} from './auth';
import {cataloguePricing,validateFx} from './catalogue-pricing-math';
import {validateCosts} from './truecost-math';
import type {CJDetailSnapshot} from './cj-details';
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
type FX={rate_decimal:string;basis:string;effective_date:string;revision:number};
type SnapshotRow={snapshot_json:string;revision:number;fetched_at:string};
type PriceRow={external_variant_id:string;snapshot_revision:number;fx_revision:number;usd_price:string;fx_rate:string;inputs_json:string;totals_json:string;revision:number;updated_at:string};
export async function cataloguePricingApi(req:Request,db:AuthDB,path:string,actor:string){
 if(path==='/api/admin/cj-pricing-profiles'){
 if(req.method==='GET'){const rows=await db.prepare('SELECT p.scope,p.inputs_json,p.dispatch_country,p.revision,p.updated_at,c.name AS category_name FROM cj_pricing_profiles p LEFT JOIN categories c ON c.id=p.scope ORDER BY CASE WHEN p.scope='global' THEN 0 ELSE 1 END,c.name,p.scope').all<{scope:string;inputs_json:string;dispatch_country:string;revision:number;updated_at:string}>();return json({data:rows.results.map(x=>({...x,inputs:JSON.parse(x.inputs_json)}))});}
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Request origin not allowed'},403);
 const d=await body(req,8192);if(!d||typeof d.scope!=='string'||!d.scope||d.scope.length>100)return json({error:'Invalid profile scope'},400);
 if(d.action!=='delete'&&d.scope!=='global'&&!await db.prepare('SELECT id FROM categories WHERE id=? AND active=1').bind(d.scope).first())return json({error:'Choose an active category'},400);
 const old=await db.prepare('SELECT revision FROM cj_pricing_profiles WHERE scope=?').bind(d.scope).first<{revision:number}>();
 if(d.revision!==(old?.revision??null))return json({error:'Profile changed. Reload first.'},409);
 if(d.action==='delete'){if(!old)return json({saved:true});const deleted=await db.prepare('DELETE FROM cj_pricing_profiles WHERE scope=? AND revision=? RETURNING scope').bind(d.scope,old.revision).first();return deleted?json({saved:true}):json({error:'Profile changed. Reload first.'},409);}
 const inputs=validateCosts(d.inputs);if(!inputs||typeof d.dispatch_country!=='string'||!/^[A-Z]{2}$/.test(d.dispatch_country))return json({error:'Enter documented costs, markup and reviewed dispatch country'},400);
 const saved=old?await db.prepare('UPDATE cj_pricing_profiles SET inputs_json=?,dispatch_country=?,actor_id=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE scope=? AND revision=? RETURNING scope').bind(JSON.stringify(inputs),d.dispatch_country,actor,d.scope,old.revision).first():await db.prepare('INSERT INTO cj_pricing_profiles(scope,inputs_json,dispatch_country,actor_id) VALUES(?,?,?,?) ON CONFLICT(scope) DO NOTHING RETURNING scope').bind(d.scope,JSON.stringify(inputs),d.dispatch_country,actor).first();
 return saved?json({saved:true}):json({error:'Profile changed. Reload first.'},409);
 }
 const fx=await db.prepare('SELECT rate_decimal,basis,effective_date,revision FROM catalogue_fx WHERE id=1').first<FX>();
 if(req.method!=='GET'&&req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Request origin not allowed'},403);
 if(path==='/api/admin/catalogue-fx'){
 if(req.method==='GET')return json({data:fx});
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 const d=await body(req,4096);
 if(!d||!validateFx(d.rate)||typeof d.basis!=='string'||!d.basis.trim()||d.basis.length>1000||typeof d.effective_date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d.effective_date)||!Number.isFinite(Date.parse(d.effective_date))||new Date(d.effective_date).toISOString().slice(0,10)!==d.effective_date||d.effective_date>new Date().toISOString().slice(0,10))return json({error:'Enter a positive USD/GHS rate, actual effective date and evidence/source'},400);
 if(d.revision!==(fx?.revision??null))return json({error:'Rate changed. Reload first.'},409);
 const result=fx?await db.prepare('UPDATE catalogue_fx SET rate_decimal=?,basis=?,effective_date=?,actor_id=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=1 AND revision=? RETURNING revision').bind(d.rate,d.basis.trim(),d.effective_date,actor,fx.revision).first():await db.prepare('INSERT INTO catalogue_fx(id,rate_decimal,basis,effective_date,actor_id) VALUES(1,?,?,?,?) ON CONFLICT(id) DO NOTHING RETURNING revision').bind(d.rate,d.basis.trim(),d.effective_date,actor).first();
 return result?json({saved:true}):json({error:'Rate changed. Reload first.'},409);
 }
 const m=path.match(/^\/api\/admin\/product-imports\/([A-Za-z0-9_-]{1,100})\/pricing$/);if(!m)return json({error:'Not found'},404);
 const key=m[1],item=await db.prepare("SELECT status,product_id FROM product_imports WHERE id=? AND provider='cj'").bind(key).first<{status:string;product_id:string|null}>();
 if(!item)return json({error:'CJ import not found'},404);
 const snapshot=await db.prepare('SELECT snapshot_json,revision,fetched_at FROM cj_import_details WHERE import_id=?').bind(key).first<SnapshotRow>();
 const mapped=item.product_id?(await db.prepare('SELECT external_variant_id FROM import_variant_mappings WHERE import_id=?').bind(key).all<{external_variant_id:string}>()).results.map(x=>x.external_variant_id):null;
 const variants=snapshot?(JSON.parse(snapshot.snapshot_json) as CJDetailSnapshot).variants.filter(v=>!v.combined&&(!mapped||mapped.includes(v.vid))):[];
 if(req.method==='GET'){
 const rows=await db.prepare('SELECT * FROM cj_variant_pricing WHERE import_id=?').bind(key).all<PriceRow>();
 return json({fx,snapshot_revision:snapshot?.revision??null,fetched_at:snapshot?.fetched_at??null,editable:item.status!=='rejected',variants:variants.map(v=>{const p=rows.results.find(x=>x.external_variant_id===v.vid);return {...v,estimate:p?{...p,inputs:JSON.parse(p.inputs_json),totals:JSON.parse(p.totals_json),stale:p.snapshot_revision!==snapshot?.revision||p.fx_revision!==fx?.revision||p.usd_price!==v.price_usd}:null};})});
 }
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 if(item.status==='rejected'||!fx||!snapshot)return json({error:'Enrich product and configure exchange rate first; rejected imports cannot be priced'},409);
 const d=await body(req,16384);if(!d||d.fx_revision!==fx.revision||d.snapshot_revision!==snapshot.revision)return json({error:'Source details or FX changed. Reload first.'},409);
 const v=variants.find(x=>x.vid===d.vid);const inputs=validateCosts(d.inputs);
 if(!v||v.price_usd===null||!inputs)return json({error:'A supported variant with a source price and complete cost inputs is required'},400);
 let totals;try{totals=cataloguePricing(v.price_usd,fx.rate_decimal,inputs);}catch{return json({error:'Invalid or excessive price or cost amount'},400);}
 const old=await db.prepare('SELECT revision FROM cj_variant_pricing WHERE import_id=? AND external_variant_id=?').bind(key,v.vid).first<{revision:number}>();
 if(d.revision!==(old?.revision??null))return json({error:'Estimate changed. Reload first.'},409);
 const guard="EXISTS(SELECT 1 FROM cj_import_details WHERE import_id=? AND revision=?) AND EXISTS(SELECT 1 FROM catalogue_fx WHERE id=1 AND revision=?) AND EXISTS(SELECT 1 FROM product_imports WHERE id=? AND status<>'rejected')";
 const args=[snapshot.revision,fx.revision,v.price_usd,fx.rate_decimal,JSON.stringify(inputs),JSON.stringify(totals),actor] as const;
 const saved=old?await db.prepare("UPDATE cj_variant_pricing SET snapshot_revision=?,fx_revision=?,usd_price=?,fx_rate=?,inputs_json=?,totals_json=?,actor_id=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE import_id=? AND external_variant_id=? AND revision=? AND "+guard+" RETURNING revision").bind(...args,key,v.vid,old.revision,key,snapshot.revision,fx.revision,key).first():await db.prepare("INSERT INTO cj_variant_pricing(import_id,external_variant_id,snapshot_revision,fx_revision,usd_price,fx_rate,inputs_json,totals_json,actor_id) SELECT ?,?,?,?,?,?,?,?,? WHERE "+guard+" ON CONFLICT(import_id,external_variant_id) DO NOTHING RETURNING revision").bind(key,v.vid,...args,key,snapshot.revision,fx.revision,key).first();
 return saved?json({totals}):json({error:'Source details, rate or estimate changed. Reload first.'},409);
}
