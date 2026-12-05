import {body,rate,type AuthDB} from './auth';
import {normalizeCJDetails} from './cj-details';
import {cjProductCall,safeError,cjFailure,type CJConfig} from './cj-connection';
const json=(d:unknown,status=200,headers:Record<string,string>={})=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}});
const text=(v:unknown,max:number)=>typeof v==='string'?v.trim().slice(0,max):'';
const pid=(v:unknown)=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(v);
function image(v:unknown){if(typeof v!=='string'||v.length>2048)return null;try{const u=new URL(v);const host=u.hostname;return u.protocol==='https:'&&!u.username&&!u.password&&(host==='cjdropshipping.com'||host.endsWith('.cjdropshipping.com')||/^cc-[a-z0-9-]+\.oss-[a-z0-9-]+\.aliyuncs\.com$/.test(host))?u.href:null;}catch{return null;}}
export function normalizeCJ(raw:any,detail=false){
 const id=detail?raw?.pid:raw?.id,title=text(detail?raw?.productNameEn:raw?.nameEn,160);
 if(!pid(id)||!title)return null;
 const price=detail?raw.sellPrice:raw.sellPrice;
 const display=typeof price==='number'?String(price):text(price,40);
 // A range is not an exact unit price. Preserve it verbatim if numeric.
 const priceDisplay=/^\d+(?:\.\d{1,4})?(?:\s*-\s*\d+(?:\.\d{1,4})?)?$/.test(display)?display:null;
 const single=priceDisplay&&/^\d+(?:\.\d{1,2})?$/.test(priceDisplay)?priceDisplay:null;
 let minor:number|null=null;
 if(single){const [a,b='']=single.split('.');const n=Number(a)*100+Number(b.padEnd(2,'0'));if(Number.isSafeInteger(n)&&n<=100000000000)minor=n;}
 return {external_id:id,title,source_sku:text(detail?raw.productSku:raw.sku,160)||null,source_image_url:image(detail?(raw.bigImage||raw.productImage):raw.bigImage),source_price_minor:minor,source_price_display:priceDisplay,source_currency:'USD',description:text(raw.description,4000).replace(/<[^>]*>/g,' ').trim(),source_url:'https://www.cjdropshipping.com/product/'+encodeURIComponent(id)+'.html'};
}
export function normalizeCJPage(data:any,page:number){
 if(!Array.isArray(data?.content))throw Error('Unexpected CJ search response');
 const raw=data.content.flatMap((group:any)=>Array.isArray(group?.productList)?group.productList:[]);
 const result=raw.slice(0,20).map((x:any)=>normalizeCJ(x)).filter((x:any)=>x!==null);
 return {data:result,page,has_more:Number.isInteger(data.totalPages)&&page<Math.min(data.totalPages,300),total_records:Number.isSafeInteger(data.totalRecords)?data.totalRecords:null};
}
export async function cjProducts(req:Request,db:AuthDB,c:CJConfig,path:string,actor:string){
 const url=new URL(req.url);
 if(req.method==='GET'&&path==='/api/admin/cj-products'){
 const q=(url.searchParams.get('q')||'').trim(),id=(url.searchParams.get('pid')||'').trim(),rawPage=url.searchParams.get('page')||'1';
 if((!q&&!id)||(q&&id)||q.length>200||(id&&!pid(id))||!/^\d+$/.test(rawPage)||Number(rawPage)<1||Number(rawPage)>300)return json({error:'Enter a keyword or exact CJ product ID and valid page'},400);
 if(!await rate(db,'cj:products:'+actor,30))return json({error:'Product request limit reached. Retry later.'},429);
 try{
 let result;
 if(id){const raw=await cjProductCall(db,c,'/product/query',new URLSearchParams({pid:id}));const item=normalizeCJ(raw,true);if(!item||item.external_id!==id)return json({error:'CJ returned no matching product'},404);result={data:[item],page:1,has_more:false,total_records:1};}
 else{const page=Number(rawPage);result=normalizeCJPage(await cjProductCall(db,c,'/product/listV2',new URLSearchParams({keyWord:q,page:String(page),size:'20'})),page);}
 const items=await Promise.all(result.data.map(async(item:any)=>({...item,imported:!!await db.prepare("SELECT id FROM product_imports WHERE provider='cj' AND external_id=?").bind(item.external_id).first()})));
 return json({...result,data:items});
 }catch(e){const failure=cjFailure(e);return json({error:safeError(e)},failure.status,failure.headers);}
 }
 if(req.method!=='POST'||path!=='/api/admin/cj-products/import')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==url.origin)return json({error:'Request origin not allowed'},403);
 const d=await body(req,4096);if(!d||!pid(d.pid))return json({error:'Valid CJ product ID required'},400);
 const existing=await db.prepare("SELECT id FROM product_imports WHERE provider='cj' AND external_id=?").bind(d.pid).first<{id:string}>();if(existing)return json({id:existing.id,existing:true});
 if(!await rate(db,'cj:products:'+actor,30))return json({error:'Product request limit reached. Retry later.'},429);
 try{
 // Fetch detail server-side; never trust browser-supplied title, price or provenance.
 const raw=await cjProductCall(db,c,'/product/query',new URLSearchParams({pid:d.pid}));const item=normalizeCJ(raw,true);
 if(!item||item.external_id!==d.pid)return json({error:'CJ returned no matching product'},404);
 const id=crypto.randomUUID();
 let snapshot:string|null=null;try{const detail=normalizeCJDetails(raw);const serialized=JSON.stringify(detail);if(detail.pid===d.pid&&detail.variants.length&&serialized.length<=500000)snapshot=serialized;}catch{/* basic import remains available if full detail is incomplete */}
 const inserted=await db.prepare("INSERT INTO product_imports(id,provider,external_id,source_url,title,description,source_currency,source_price_minor,origin,actor_id,source_image_url,source_sku,source_price_display,source_fetched_at) VALUES (?,'cj',?,?,?,?,?,?,'api',?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(provider,external_id) DO NOTHING RETURNING id").bind(id,item.external_id,item.source_url,item.title,item.description,item.source_currency,item.source_price_minor,actor,item.source_image_url,item.source_sku,item.source_price_display).first();
 if(inserted){if(snapshot)await db.prepare('INSERT INTO cj_import_details(import_id,snapshot_json,actor_id) VALUES (?,?,?) ON CONFLICT(import_id) DO NOTHING').bind(id,snapshot,actor).run();return json({id,status:'draft',details_cached:!!snapshot},201);}const saved=await db.prepare("SELECT id FROM product_imports WHERE provider='cj' AND external_id=?").bind(d.pid).first<{id:string}>();return saved?json({id:saved.id,existing:true}):json({error:'Import could not be saved'},409);
 }catch(e){const failure=cjFailure(e);return json({error:safeError(e)},failure.status,failure.headers);}
}
