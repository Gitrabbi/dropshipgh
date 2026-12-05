import {body,rate,type AuthDB} from './auth';
import {cjProductCall,safeError,cjFailure,type CJConfig} from './cj-connection';
const json=(d:unknown,status=200,headers:Record<string,string>={})=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}});
const str=(v:unknown,max=200)=>typeof v==='string'?v.trim().slice(0,max):'';
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(v);
export function safeCJImage(v:unknown){if(typeof v!=='string'||v.length>2048)return null;try{const u=new URL(v),h=u.hostname;return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&(h==='cjdropshipping.com'||h.endsWith('.cjdropshipping.com')||/^cc-[a-z0-9-]+\.oss-[a-z0-9-]+\.aliyuncs\.com$/.test(h))?u.href:null;}catch{return null;}}
function numeric(v:unknown){if(typeof v!=='number'&&!(typeof v==='string'&&/^\d+(?:\.\d+)?$/.test(v)))return null;const n=Number(v);return Number.isFinite(n)&&n>=0&&n<=1e9?n:null;}
function price(v:unknown){const n=numeric(v);return n===null?null:String(v);}
function plain(v:unknown,max=16000){return str(v,100000).replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ').replace(/<\/(p|div|li|h[1-6])\s*>|<br\s*\/?\s*>/gi,'\n').replace(/<[^>]*>/g,' ').replace(/&nbsp;/gi,' ').replace(/&amp;/gi,'&').replace(/&lt;/gi,'<').replace(/&gt;/gi,'>').replace(/&quot;/gi,'"').replace(/&#39;/gi,"'").trim().slice(0,max);}
export type CJVariant={vid:string;sku:string;label:string;image:string|null;price_usd:string|null;weight_g:number|null;length_mm:number|null;width_mm:number|null;height_mm:number|null;standard:string;unit:string;combined:boolean};
export type CJDetailSnapshot={pid:string;title:string;sku:string;description:string;images:string[];category:string;unit:string;weight_g:number|null;variants:CJVariant[]};
export function normalizeCJDetails(raw:any):CJDetailSnapshot{
 if(!id(raw?.pid)||!str(raw.productNameEn)||!Array.isArray(raw.variants))throw Error('CJ did not return complete product details');
 if(raw.variants.length>150)throw Error('Product exceeds the 150-variant review limit');
 const seen=new Set<string>();
 const variants:CJVariant[]=raw.variants.map((v:any):CJVariant=>{
 if(!id(v?.vid)||(v.pid!=null&&v.pid!==raw.pid)||seen.has(v.vid))throw Error('CJ returned missing, duplicate or mismatched variant identity');
 seen.add(v.vid);
 return {vid:v.vid,sku:str(v.variantSku),label:str(v.variantKey)||str(v.variantNameEn)||str(v.variantSku)||v.vid,image:safeCJImage(v.variantImage),price_usd:price(v.variantSellPrice),weight_g:numeric(v.variantWeight),length_mm:numeric(v.variantLength),width_mm:numeric(v.variantWidth),height_mm:numeric(v.variantHeight),standard:plain(v.variantStandard,1000),unit:str(v.variantUnit,80),combined:Number(v.combineNum)>0||(Array.isArray(v.combineVariants)&&v.combineVariants.length>0)};
 });
 const images=Array.from(new Set([raw.bigImage,raw.productImage,...(Array.isArray(raw.productImageSet)?raw.productImageSet:[])].map(safeCJImage).filter((x):x is string=>x!==null))).slice(0,30);
 return {pid:raw.pid,title:str(raw.productNameEn),sku:str(raw.productSku),description:plain(raw.description),images,category:str(raw.categoryName,300),unit:str(raw.productUnit,80),weight_g:numeric(raw.productWeight),variants};
}
type Snapshot=ReturnType<typeof normalizeCJDetails>;
type ImportRow={id:string;external_id:string;status:string;revision:number;product_id:string|null};
export async function cjDetails(req:Request,db:AuthDB,c:CJConfig,path:string,actor:string){
 const m=path.match(/^\/api\/admin\/product-imports\/([A-Za-z0-9_-]{1,100})\/cj-details$/);if(!m)return json({error:'Not found'},404);
 const key=m[1],item=await db.prepare("SELECT id,external_id,status,revision,product_id FROM product_imports WHERE id=? AND provider='cj'").bind(key).first<ImportRow>();
 if(!item)return json({error:'CJ import not found'},404);
 if(req.method==='GET'){
 const row=await db.prepare('SELECT snapshot_json,fetched_at,revision FROM cj_import_details WHERE import_id=?').bind(key).first<{snapshot_json:string;fetched_at:string;revision:number}>();
 const mapped=await db.prepare('SELECT external_variant_id,variant_id FROM import_variant_mappings WHERE import_id=?').bind(key).all();
 return json({data:row?JSON.parse(row.snapshot_json):null,fetched_at:row?.fetched_at??null,revision:row?.revision??null,mappings:mapped.results});
 }
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Request origin not allowed'},403);
 if(item.status==='rejected'||item.product_id)return json({error:'Only untransferred, non-rejected drafts may be enriched. Existing catalogue records are preserved.'},409);
 const d=await body(req,4096);if(!d||d.revision!==item.revision)return json({error:'Draft changed. Refresh before enriching.'},409);
 if(!await rate(db,'cj:products:'+actor,30))return json({error:'Product request limit reached. Retry later.'},429);
 let snap:Snapshot;
 try{snap=normalizeCJDetails(await cjProductCall(db,c,'/product/query',new URLSearchParams({pid:item.external_id})));}catch(e){const failure=cjFailure(e);return json({error:e instanceof Error&&e.message.startsWith('CJ ')&&!(e.message==='CJ request failed')?e.message:safeError(e)},failure.status,failure.headers);}
 if(snap.pid!==item.external_id)return json({error:'CJ returned a different product'},502);
 if(!snap.variants.length)return json({error:'CJ did not supply any variants. Draft unchanged.'},422);
 const data=JSON.stringify(snap);if(data.length>500000)return json({error:'Product details exceed the review size limit'},422);
 try{
 await db.batch([
 db.prepare("UPDATE product_imports SET revision=revision+1,status='draft',actor_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND revision=? AND product_id IS NULL AND status<>'rejected'").bind(actor,key,item.revision),
 db.prepare("INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) VALUES (?,?,'enrich_guard','product_imports',CASE WHEN changes()=1 THEN ? ELSE NULL END)").bind(crypto.randomUUID(),actor,key),
 db.prepare("INSERT INTO cj_import_details(import_id,snapshot_json,actor_id) VALUES (?,?,?) ON CONFLICT(import_id) DO UPDATE SET snapshot_json=excluded.snapshot_json,actor_id=excluded.actor_id,revision=cj_import_details.revision+1,fetched_at=CURRENT_TIMESTAMP").bind(key,data,actor)
 ]);
 }catch{return json({error:'Draft changed or enrichment could not be saved. Refresh and retry.'},409);}
 return json({data:snap,variant_count:snap.variants.length,image_count:snap.images.length},200);
}
