import {body,rate,type AuthDB} from './auth';
import {cjProductCall,cjFailure,safeError,type CJConfig} from './cj-connection';
import {cataloguePricing} from './catalogue-pricing-math';
import {costKeys} from './truecost-math';
const json=(d:unknown,status=200,headers:Record<string,string>={})=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store',...headers}});
export function normalizeFreight(raw:unknown,fx:string){
 if(!Array.isArray(raw)||raw.length>200)throw Error('Unexpected CJ freight response');
 const zero={...Object.fromEntries(costKeys.map(k=>[k,0])),markup_bps:0,basis:'Freight conversion only'};
 return raw.flatMap((v:any)=>{
 if(typeof v?.logisticName!=='string'||!v.logisticName.trim()||typeof v.logisticPrice!=='number'||!Number.isFinite(v.logisticPrice)||v.logisticPrice<0||v.logisticPrice>1e9)return [];
 const usd=v.logisticPrice.toFixed(6).replace(/0+$/,'').replace(/\.$/,'');
 try{return [{method:v.logisticName.trim().slice(0,160),freight_usd:usd,freight_pesewas:cataloguePricing(usd,fx,zero).goods_pesewas,delivery_estimate:typeof v.logisticAging==='string'?v.logisticAging.slice(0,100):'Not confirmed'}];}catch{return [];}
 }).sort((a,b)=>a.freight_pesewas-b.freight_pesewas);
}
export async function cjShipping(req:Request,db:AuthDB,c:CJConfig,path:string,actor:string){
 const m=path.match(/^\/api\/admin\/product-imports\/([A-Za-z0-9_-]{1,100})\/shipping$/);if(!m)return json({error:'Not found'},404);
 const key=m[1];const item=await db.prepare("SELECT i.id,d.revision FROM product_imports i JOIN cj_import_details d ON d.import_id=i.id WHERE i.id=? AND i.provider='cj' AND i.product_id IS NOT NULL").bind(key).first<{id:string;revision:number}>();
 if(!item)return json({error:'Transfer the CJ product first'},404);
 const variants=(await db.prepare("SELECT m.external_variant_id AS vid,v.label,o.dispatch_country,e.inputs_json FROM import_variant_mappings m JOIN product_variants v ON v.id=m.variant_id LEFT JOIN cj_published_offers po ON po.import_id=m.import_id AND po.external_variant_id=m.external_variant_id LEFT JOIN supplier_offers o ON o.id=po.offer_id LEFT JOIN cj_variant_pricing e ON e.import_id=m.import_id AND e.external_variant_id=m.external_variant_id WHERE m.import_id=? ORDER BY v.label,m.external_variant_id").bind(key).all<{vid:string;label:string;dispatch_country:string|null;inputs_json:string|null}>()).results;
 const fx=await db.prepare('SELECT rate_decimal,revision,effective_date FROM catalogue_fx WHERE id=1').first<{rate_decimal:string;revision:number;effective_date:string}>();
 if(req.method==='GET')return json({variants:variants.map(v=>({vid:v.vid,label:v.label,dispatch_country:v.dispatch_country,freight_budget_pesewas:v.inputs_json?JSON.parse(v.inputs_json).freight:null})),fx,revision:item.revision});
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Request origin not allowed'},403);
 const d=await body(req,4096);if(!d||d.revision!==item.revision||!fx||d.fx_revision!==fx.revision)return json({error:'Source or exchange rate changed; refresh first'},409);
 const v=variants.find(v=>v.vid===d.vid);
 if(!v||!Number.isSafeInteger(d.quantity)||d.quantity<1||d.quantity>99||typeof d.origin!=='string'||!/^[A-Z]{2}$/.test(d.origin))return json({error:'Select a mapped variant, quantity 1–99 and reviewed dispatch country'},400);
 if(v.dispatch_country&&v.dispatch_country!==d.origin)return json({error:'Dispatch country must match the existing supplier offer'},400);
 if(!await rate(db,'cj:shipping:'+actor,15))return json({error:'Shipping quotation limit reached; retry later'},429);
 try{
 const raw=await cjProductCall(db,c,'/logistic/freightCalculate',new URLSearchParams(),undefined,{startCountryCode:d.origin,endCountryCode:'GH',products:[{quantity:d.quantity,vid:v.vid}]});
 const quotes=normalizeFreight(raw,fx.rate_decimal);
 return json({quotes,origin:d.origin,destination:'GH',quantity:d.quantity,vid:v.vid,fx,quoted_at:new Date().toISOString(),freight_budget_pesewas:v.inputs_json?JSON.parse(v.inputs_json).freight:null});
 }catch(e){const failure=cjFailure(e);return json({error:e instanceof Error&&e.message==='Unexpected CJ freight response'?e.message:safeError(e)},failure.status,failure.headers);}
}
