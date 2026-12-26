import {preview} from './wix-public';
import {body,rate,type AuthDB} from './auth';
import {wixStatus,type WixConfig} from './wix-connection';
import {completeListing} from './wix-listing';
import {stockEvidence} from './wix-stock';
import {activateWixStock} from './wix-stock-activation';
import {eligible,joins} from './catalogue-eligibility';
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
type Variant={variant_id:string;sku:string;options_json:string;price_pesewas:number|null};
type Product={id:string;name:string;description:string;status:string};
// Wix Stores V3 Product.name requires 1–80 characters. Keep the local catalogue untouched.
export function wixProductName(value:string){const cleaned=value.trim().replace(/\s+/g,' ');if(cleaned.length<=80)return cleaned;const prefix=cleaned.slice(0,80).trim();const last=prefix.lastIndexOf(' ');return last>=50&&cleaned[80]!==' '?prefix.slice(0,last):prefix;}
export function buildDraft(p:Product,rows:Variant[]){
 const fail=(reason:string)=>({reason,payload:null});
 if(!wixProductName(p.name))return fail('Missing product name');
 if(p.status!=='active')return fail('Approve the product for publication first');
 if(!rows.length||rows.length>100)return fail('Requires 1–100 active variants');
 const skus=new Set<string>(), combos=new Set<string>(), choices=new Map<string,Set<string>>();
 const variants=[];let keys:string[]|null=null;
 for(const v of rows){
 if(!v.sku||skus.has(v.sku)||!Number.isSafeInteger(v.price_pesewas)||Number(v.price_pesewas)<=0)return fail('Missing approved price, ambiguous supplier offer or duplicate SKU');
 skus.add(v.sku);let o:Record<string,string>;try{o=JSON.parse(v.options_json);if(!o||typeof o!=='object'||Array.isArray(o)||Object.entries(o).some(([k,x])=>!k.trim()||typeof x!=='string'||!x.trim()))throw Error();}catch{return fail('Invalid variant options');}
 const names=Object.keys(o).sort();
 if(keys===null)keys=names;else if(JSON.stringify(keys)!==JSON.stringify(names))return fail('Variants use inconsistent option names');
 const combo=JSON.stringify(names.map(k=>o[k]));if(combos.has(combo))return fail('Duplicate option combination');combos.add(combo);
 for(const k of names){if(!choices.has(k))choices.set(k,new Set());choices.get(k)!.add(o[k]);}
 variants.push({sku:v.sku,price:{actualPrice:{amount:(Number(v.price_pesewas)/100).toFixed(2)}},physicalProperties:{},visible:false,...(names.length?{choices:names.map(k=>({optionChoiceNames:{optionName:k,choiceName:o[k],renderType:'TEXT_CHOICES'}}))}:{})});
 }
 if(choices.size>6)return fail('Too many option groups');
 const combinations=[...choices.values()].reduce((n,s)=>n*s.size,1);
 if(combinations!==rows.length)return fail('Incomplete option combinations; needs explicit Wix mapping');
 const options=[...choices].map(([name,values])=>({name,optionRenderType:'TEXT_CHOICES',choicesSettings:{choices:[...values].map(name=>({choiceType:'CHOICE_TEXT',name}))}}));
 return {reason:'Ready',payload:{product:{name:wixProductName(p.name),plainDescription:p.description.replace(/<[^>]*>/g,' '),productType:'PHYSICAL',physicalProperties:{},visible:false,visibleInPos:false,...(options.length?{options}:{}),variantsInfo:{variants}}}};
}
async function prepare(db:AuthDB,p:Product){
 const variants=(await db.prepare("SELECT v.id AS variant_id,v.sku,v.options_json,(SELECT CASE WHEN COUNT(*)=1 THEN MIN(o.price_pesewas) ELSE NULL END"+joins+" WHERE "+eligible+" AND v.id=outerv.id) AS price_pesewas FROM product_variants outerv JOIN product_variants v ON v.id=outerv.id WHERE outerv.product_id=? AND outerv.active=1 ORDER BY outerv.id LIMIT 101").bind(p.id).all<Variant>()).results;
 const d=buildDraft(p,variants);
 const fingerprint=d.payload?Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(d.payload)))),x=>x.toString(16).padStart(2,'0')).join(''):null;
 return {...p,variants,reason:d.reason,eligible:!!d.payload,payload:d.payload,fingerprint};
}
export function wixFailure(status:number,data:unknown,requestId:string|null){
 const d=data as any;
 // Only structured validation paths and symbolic codes; never echo provider messages or request values.
 const clean=(v:unknown)=>typeof v==='string'&&/^[A-Za-z0-9_.\[\]-]{1,120}$/.test(v)?v:'';
 const fields=Array.isArray(d?.details?.validationError?.fieldViolations)?d.details.validationError.fieldViolations.slice(0,8).map((x:any)=>[clean(x.field),clean(x.ruleName)].filter(Boolean).join(':')).filter(Boolean):[];
 const code=clean(d?.details?.applicationError?.code)||clean(d?.code);
 return ['Wix HTTP '+status,code,...fields,requestId&&clean(requestId)?'request '+clean(requestId):''].filter(Boolean).join(' · ');
}
export async function wix(c:WixConfig,path:string,payload?:unknown,method='POST'){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
 try{const res=await fetch('https://www.wixapis.com'+path,{method,headers:{Authorization:c.WIX_API_KEY!.trim(),'wix-site-id':c.WIX_SITE_ID!.trim(),'Content-Type':'application/json',Accept:'application/json'},...(payload===undefined?{}:{body:JSON.stringify(payload)}),redirect:'manual',signal:controller.signal});if(!res.ok){let data:unknown=null;try{data=await res.json();}catch{}throw Error(wixFailure(res.status,data,res.headers.get('x-wix-request-id')));}return await res.json() as any;}finally{clearTimeout(timer);}
}
export async function wixSync(req:Request,db:AuthDB,c:WixConfig,actor:string){
 const site=c.WIX_SITE_ID?.trim()||'';
 if(!wixStatus(c).configured)return json({error:'Wix connection is not configured'},409);
 if(req.method==='GET'){
 const u=new URL(req.url),page=Math.max(0,Math.min(10000,Number(u.searchParams.get('page'))||0));
 const rows=await db.prepare("SELECT id,name,description,status FROM products WHERE status<>'archived' ORDER BY name,id LIMIT 21 OFFSET ?").bind(Math.floor(page)*20).all<Product>();
 const history=await db.prepare('SELECT product_id,wix_product_id,state,detail,updated_at FROM wix_draft_sync WHERE site_id=? ORDER BY updated_at DESC LIMIT 100').bind(site).all();
 const data=await Promise.all(rows.results.slice(0,20).map(async p=>{const {payload,...rest}=await prepare(db,p);const mapping=await db.prepare('SELECT product_id,wix_product_id,state,detail FROM wix_draft_sync WHERE site_id=? AND product_id=?').bind(site,p.id).first();const activation=await db.prepare('SELECT state,detail FROM wix_stock_activations WHERE site_id=? AND product_id=?').bind(site,p.id).first();return {...rest,mapping,activation,stock:await stockEvidence(db,p.id)};}));
 return json({data,has_more:rows.results.length>20,history:history.results});
 }
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Origin not allowed'},403);
 const d=await body(req);if(!d)return json({error:'Invalid request'},400);
 if(!await rate(db,'wix:sync:'+actor,20))return json({error:'Request limit reached'},429);
 if(d.action==='inbound_publish'||d.action==='inbound_hide'){
 const id=d.wix_product_id;
 if(typeof id!=='string'||d.confirm!==true)return json({error:'Confirm product'},400);
 if(d.action==='inbound_hide'){await db.prepare('UPDATE wix_inbound_products SET published=0 WHERE site_id=? AND wix_product_id=?').bind(site,id).run();return json({ok:true});}
 if(typeof d.evidence!=='string'||d.evidence.trim().length<10||d.evidence.length>1000)return json({error:'Record verified Ghana delivery evidence'},400);
 const row=await db.prepare("SELECT snapshot_json FROM wix_inbound_products WHERE site_id=? AND wix_product_id=? AND checked_at>=datetime('now','-24 hours')").bind(site,id).first<{snapshot_json:string}>();
 if(!row||!preview(JSON.parse(row.snapshot_json)))return json({error:'Refresh visible product for review'},409);
 const saved=await db.prepare("UPDATE wix_inbound_products SET published=1,sync_status='verified',delivery_evidence=?,approved_at=CURRENT_TIMESTAMP WHERE site_id=? AND wix_product_id=? AND snapshot_json=? AND NOT EXISTS(SELECT 1 FROM wix_draft_sync WHERE site_id=? AND wix_product_id=?) RETURNING wix_product_id").bind(d.evidence.trim(),site,id,row.snapshot_json,site,id).first();
 return saved?json({ok:true}):json({error:'Product changed or mapped to export'},409);
 }
 if(d.action==='inbound_list'||d.action==='inbound_import'){
 try{
 if(d.action==='inbound_list'){
 const x=await wix(c,'/stores/v3/products/query',{query:{cursorPaging:{limit:50,...(typeof d.cursor==='string'&&d.cursor.length<=16000?{cursor:d.cursor}:{})}}});
 if(!Array.isArray(x.products))throw Error('Invalid catalogue');
 const data=await Promise.all(x.products.map(async(p:any)=>{
 const mapped=await db.prepare('SELECT product_id FROM wix_draft_sync WHERE site_id=? AND wix_product_id=?').bind(site,p.id).first();
 const saved=await db.prepare('SELECT checked_at,published,sync_status,sync_attempt_at FROM wix_inbound_products WHERE site_id=? AND wix_product_id=?').bind(site,p.id).first();
 return {id:p.id,name:p.name,visible:p.visible,availability:p.inventory?.availabilityStatus,mapped:!!mapped,saved};
 }));
 return json({data,next:x.pagingMetadata?.cursors?.next||null});
 }
 if(d.confirm!==true||typeof d.wix_product_id!=='string'||!/^[0-9a-f-]{36}$/i.test(d.wix_product_id))return json({error:'Select and confirm a Wix product'},400);
 const id=d.wix_product_id;
 const p=(await wix(c,'/stores/v3/products/'+id+'?fields=CURRENCY&fields=MEDIA_ITEMS_INFO&fields=DESCRIPTION&fields=URL&fields=VARIANT_OPTION_CHOICE_NAMES',undefined,'GET')).product;
 if(p?.id!==id||p.currency!=='GHS'||p.productType!=='PHYSICAL'||!Array.isArray(p.variantsInfo?.variants)||!p.variantsInfo.variants.length)return json({error:'Unsupported or incomplete Wix product'},409);
 const snapshot=JSON.stringify({id:p.id,name:p.name,visible:p.visible,currency:p.currency,description:p.description,media:p.media,options:p.options,variants:p.variantsInfo.variants,inventory:p.inventory,url:p.url,price:p.actualPriceRange,revision:p.revision});
 if(snapshot.length>750000)return json({error:'Product snapshot too large'},409);
 const saved=await db.prepare("INSERT INTO wix_inbound_products(site_id,wix_product_id,snapshot_json,actor_id) SELECT ?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM wix_draft_sync WHERE site_id=? AND wix_product_id=?) AND NOT EXISTS(SELECT 1 FROM wix_draft_sync WHERE site_id=? AND wix_product_id IS NULL AND state IN ('pending','review_required')) ON CONFLICT(site_id,wix_product_id) DO UPDATE SET snapshot_json=excluded.snapshot_json,actor_id=excluded.actor_id,published=0,sync_status='pending',sync_attempt_at=NULL,checked_at=CURRENT_TIMESTAMP RETURNING wix_product_id").bind(site,id,snapshot,actor,site,id,site).first();
 if(!saved)return json({error:'Existing export or unresolved export mapping; reconcile before importing'},409);
 return json({ok:true,name:p.name,variants:p.variantsInfo.variants.length,availability:p.inventory?.availabilityStatus});
 }catch(e){return json({error:e instanceof Error&&e.message.startsWith('Wix HTTP ')?e.message:'Unable to read Wix product'},502);}
 }
 if(d.action==='list'){try{const x=await wix(c,'/stores/v3/products/query',{query:{cursorPaging:{limit:50,...(typeof d.cursor==='string'&&d.cursor.length<=16000?{cursor:d.cursor}:{})}}});if(!Array.isArray(x.products))throw Error('Unexpected response');return json({data:x.products.map((p:any)=>({id:p.id,name:p.name,visible:p.visible})),next:x.pagingMetadata?.cursors?.next||null});}catch{return json({error:'Unable to read Wix catalogue'},502);}}
 if(!['create','complete','activate_stock'].includes(d.action)||typeof d.product_id!=='string'||d.product_id.length>100||d.confirm!==true)return json({error:'Confirm a specific draft export'},400);
 const product=await db.prepare('SELECT id,name,description,status FROM products WHERE id=?').bind(d.product_id).first<Product>();
 if(!product)return json({error:'Product not found'},404);
 const row=await prepare(db,product),payload=row.payload;
 if(!payload)return json({error:row.reason},409);
 if(d.fingerprint!==row.fingerprint)return json({error:'Product or price changed. Refresh and review again.'},409);
 if(d.action==='activate_stock')return activateWixStock(db,c,actor,row.id,payload.product.name,row.variants);
 if(d.action==='complete')return completeListing(db,c,actor,row.id,payload.product.name,row.description,row.variants,payload);
 const claimed=await db.prepare("INSERT INTO wix_draft_sync(site_id,product_id,state,snapshot_json,actor_id) VALUES (?,?,'pending',?,?) ON CONFLICT(site_id,product_id) DO UPDATE SET state='pending',snapshot_json=excluded.snapshot_json,actor_id=excluded.actor_id,detail='',updated_at=CURRENT_TIMESTAMP WHERE wix_draft_sync.state='review_required' AND wix_draft_sync.wix_product_id IS NULL AND (wix_draft_sync.detail='Wix HTTP 400' OR wix_draft_sync.detail LIKE 'Wix HTTP 400 · %') RETURNING product_id").bind(site,row.id,JSON.stringify(payload),actor).first();
 if(!claimed)return json({error:'Already exported or awaiting reconciliation. No duplicate request sent.'},409);
 let id:string|null=null;
 try{
 const result=await wix(c,'/stores/v3/products',payload);const p=result.product;
 if(typeof p?.id==='string')id=p.id;
 if(!id||p.visible!==false||p.name!==payload.product.name||!Array.isArray(p.variantsInfo?.variants)||p.variantsInfo.variants.length!==row.variants.length||!row.variants.every(v=>p.variantsInfo.variants.some((x:any)=>x.sku===v.sku&&Number(x.price?.actualPrice?.amount)===Number(v.price_pesewas)/100)))throw Error('Creation response requires review');
 await db.prepare("UPDATE wix_draft_sync SET state='created',wix_product_id=?,detail='Hidden draft created; inventory and media not transferred',updated_at=CURRENT_TIMESTAMP WHERE site_id=? AND product_id=?").bind(id,site,row.id).run();
 return completeListing(db,c,actor,row.id,payload.product.name,row.description,row.variants,payload);
 }catch(e){
 const detail=e instanceof Error&&/^Wix HTTP [0-9]{3}(?: · |$)/.test(e.message)?e.message:'Outcome uncertain; check Wix before any retry';
 await db.prepare("UPDATE wix_draft_sync SET state='review_required',wix_product_id=?,detail=?,updated_at=CURRENT_TIMESTAMP WHERE site_id=? AND product_id=?").bind(id,detail,site,row.id).run();
 return json({error:detail},502);
 }
}
