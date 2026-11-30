import {auth, type AuthDB} from './auth';
interface Statement {bind(...values:(string|number|null)[]):Statement;all<T=Record<string,unknown>>():Promise<{results:T[]}>;first<T=Record<string,unknown>>():Promise<T|null>}
interface Env {AUTH_ENABLED?:string; DB: AuthDB & {prepare(sql:string):Statement}; ASSETS:{fetch(request:Request):Promise<Response>}}
const json=(body:unknown,status=200,extra:Record<string,string>={})=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...extra}});
const eligible="p.status='active' AND c.active=1 AND v.active=1 AND o.status='active' AND o.verified_at IS NOT NULL AND s.verification_status='verified'";
const joins=" FROM products p JOIN categories c ON c.id=p.category_id JOIN product_variants v ON v.product_id=p.id JOIN supplier_offers o ON o.variant_id=v.id JOIN suppliers s ON s.id=o.supplier_id ";
export default {async fetch(request:Request,env:Env):Promise<Response>{
 const url=new URL(request.url),path=url.pathname.replace(/\/$/,'')||'/';
 if(path!=='/api'&&!path.startsWith('/api/'))return env.ASSETS.fetch(request);
 try{
 if(path.startsWith('/api/auth/'))return await auth(request,env.DB,path,env.AUTH_ENABLED==='true');
 if(request.method!=='GET')return json({error:'Method not allowed'},405,{'Allow':'GET'});
 if(path==='/api/health'){const result=await env.DB.prepare("SELECT COUNT(*) AS n FROM roles WHERE id IN ('customer','admin','supplier')").first<{n:number}>();return result?.n===3?json({status:'ok',database:'ready',commerce:'disabled'}):json({status:'unavailable'},503);}
 if(path==='/api/categories'){const result=await env.DB.prepare("SELECT id,slug,name,description,parent_id FROM categories WHERE active=1 ORDER BY name,id LIMIT 200").all();return json({data:result.results});}
 if(path==='/api/products'){
 const raw=url.searchParams.get('limit')??'24',offsetRaw=url.searchParams.get('offset')??'0';
 if(!/^\d+$/.test(raw)||!/^\d+$/.test(offsetRaw))return json({error:'Invalid pagination'},400);
 const limit=Number(raw),offset=Number(offsetRaw);if(limit<1||limit>100||offset>100000)return json({error:'Invalid pagination'},400);
 const category=url.searchParams.get('category')||'',q=(url.searchParams.get('q')||'').trim();if(category.length>120||q.length>120)return json({error:'Invalid filter'},400);
 const pattern='%'+q.replace(/[!%_]/g,'!$&')+'%';
 const result=await env.DB.prepare("SELECT p.id,p.slug,p.name,p.description,c.slug AS category_slug,MIN(o.price_pesewas) AS from_price_pesewas"+joins+"WHERE "+eligible+" AND (?='' OR c.slug=?) AND (?='' OR p.name LIKE ? ESCAPE '!' OR p.description LIKE ? ESCAPE '!') GROUP BY p.id,p.slug,p.name,p.description,c.slug ORDER BY p.name,p.id LIMIT ? OFFSET ?").bind(category,category,q,pattern,pattern,limit+1,offset).all();
 return json({data:result.results.slice(0,limit),pagination:{limit,offset,has_more:result.results.length>limit},currency:'GHS',commerce:'disabled'});
 }
 const match=path.match(/^\/api\/products\/([a-z0-9-]{1,120})$/);
 if(match){const slug=match[1];const product=await env.DB.prepare("SELECT DISTINCT p.id,p.slug,p.name,p.description,c.slug AS category_slug"+joins+"WHERE "+eligible+" AND p.slug=?").bind(slug).first<{id:string}>();if(!product)return json({error:'Product not found'},404);
 const offers=await env.DB.prepare("SELECT v.id AS variant_id,v.label,o.id AS offer_id,o.price_pesewas,o.currency,o.dispatch_country,o.source_region,o.stock_status,o.delivery_min_days,o.delivery_max_days"+joins+"WHERE "+eligible+" AND p.id=? ORDER BY o.price_pesewas,o.id LIMIT 200").bind(product.id).all();
 const specifications=await env.DB.prepare("SELECT name,value FROM product_specifications WHERE product_id=? ORDER BY name LIMIT 200").bind(product.id).all();
 return json({data:{...product,offers:offers.results,specifications:specifications.results},commerce:'disabled'});}
 return json({error:'Not found'},404);
 }catch(error){console.error('API request failed',path.split('/').slice(0,3).join('/'),error instanceof Error?error.name:'unknown');return json({error:'Service temporarily unavailable'},503);}
}};
