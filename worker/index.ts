import {scheduledInbound} from './wix-inbound-monitor';
import {wixStatus} from './wix-connection';
import {publicWix} from './wix-public';
import type {WixConfig} from './wix-connection';
import {together} from './together';
import {paystackWebhook,type PaymentConfig} from './paystack';
import {eligible,joins,stockStatus,stockQuantity,availabilityReason} from './catalogue-eligibility';
import {customerVerification} from './customer-verification';
import {scheduledMonitor} from './cj-monitor';
import {scheduledWixStockGuard} from './wix-stock-activation';
import {publicDelivery} from './ghana-delivery';
import type {CJConfig} from './cj-connection';
import {passwordApi} from './password';
import type {EmailConfig} from './transactional-email';
import {adminSetup} from './admin-setup';
import {protectedApi} from './access';
import {auth, type AuthDB} from './auth';
interface Env extends CJConfig,PaymentConfig,EmailConfig,WixConfig {SOURCE_PHOTOS_ENABLED?:string; SOURCING_ENABLED?:string;PASSWORD_RECOVERY_ENABLED?:string; RECOVERY_ORIGIN?:string;ADMIN_SETUP_SECRET?:string; ADMIN_SETUP_EMAIL?:string; ADMIN_SETUP_ENABLED?:string; AUTH_ENABLED?:string; REGISTRATION_ENABLED?:string; DB: AuthDB; ASSETS:{fetch(request:Request):Promise<Response>}}
const json=(body:unknown,status=200,extra:Record<string,string>={})=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...extra}});
export default {async scheduled(_event:unknown,env:Env){try{await scheduledMonitor(env.DB,env);}finally{try{await scheduledWixStockGuard(env.DB,env);}finally{await scheduledInbound(env.DB,env);}}},async fetch(request:Request,env:Env):Promise<Response>{
 const url=new URL(request.url),path=url.pathname.replace(/\/$/,'')||'/';
 if(path!=='/api'&&!path.startsWith('/api/'))return env.ASSETS.fetch(request);
 try{
 if(path==='/api/paystack/webhook')return paystackWebhook(request,env.DB,env);
 if(path==='/api/admin-setup')return await adminSetup(request,env);
 if(['/api/auth/forgot-password','/api/auth/reset-password','/api/auth/change-password'].includes(path))return await passwordApi(request,env,path);
 if(['/api/auth/send-verification','/api/auth/verify-email'].includes(path))return customerVerification(request,env,path);
 if(path.startsWith('/api/auth/'))return await auth(request,env.DB,path,env.AUTH_ENABLED==='true',env.AUTH_ENABLED==='true'&&env.REGISTRATION_ENABLED==='true');
 if(/^\/api\/(account|admin|supplier)(\/|$)/.test(path))return await protectedApi(request,env.DB,path,env.AUTH_ENABLED==='true',env.SOURCING_ENABLED==='true',env.SOURCE_PHOTOS_ENABLED==='true',env);
 if(request.method!=='GET')return json({error:'Method not allowed'},405,{'Allow':'GET'});
 if(path==='/api/health'){const result=await env.DB.prepare("SELECT COUNT(*) AS n FROM roles WHERE id IN ('customer','admin','supplier')").first<{n:number}>();return result?.n===3?json({status:'ok',database:'ready',commerce:'disabled'}):json({status:'unavailable'},503);}
 if(path==='/api/together')return await together(request,env.DB,null,false,env.SOURCING_ENABLED==='true');
 if(path==='/api/ghana-delivery')return publicDelivery(request,env.DB);
 if(path==='/api/categories'){const result=await env.DB.prepare("SELECT id,slug,name,description,parent_id FROM categories WHERE active=1 ORDER BY name,id LIMIT 200").all();return json({data:result.results});}
 if(path==='/api/wix-products')return json({data:wixStatus(env).configured?await publicWix(env.DB,env.WIX_SITE_ID!.trim()):[]});
 if(path==='/api/products'){
 const raw=url.searchParams.get('limit')??'24',offsetRaw=url.searchParams.get('offset')??'0';
 if(!/^\d+$/.test(raw)||!/^\d+$/.test(offsetRaw))return json({error:'Invalid pagination'},400);
 const limit=Number(raw),offset=Number(offsetRaw);if(limit<1||limit>100||offset>100000)return json({error:'Invalid pagination'},400);
 const category=url.searchParams.get('category')||'',q=(url.searchParams.get('q')||'').trim();if(category.length>120||q.length>120)return json({error:'Invalid filter'},400);
 const region=url.searchParams.get('region')||'',stock=url.searchParams.get('stock')||'',sort=url.searchParams.get('sort')||'name-asc',delivery=url.searchParams.get('delivery')||'';
 const order:Record<string,string>={'name-asc':'p.name ASC,p.id','name-desc':'p.name DESC,p.id','price-asc':'from_price_pesewas ASC,p.id','price-desc':'from_price_pesewas DESC,p.id','relevance':'p.name ASC,p.id','newest':'p.created_at DESC,p.id'};
 const minRaw=url.searchParams.get('min'),maxRaw=url.searchParams.get('max');
 const validMoney=(x:string|null)=>x===null||(/^\d+$/.test(x)&&Number.isSafeInteger(Number(x))&&Number(x)<=100000000000);
 if(!validMoney(minRaw)||!validMoney(maxRaw)||(minRaw!==null&&maxRaw!==null&&Number(minRaw)>Number(maxRaw))||!['','local','international'].includes(region)||!['','in_stock','out_of_stock','on_request','unknown'].includes(stock)||!['','7','14','30','unknown'].includes(delivery)||!Object.hasOwn(order,sort))return json({error:'Invalid filter'},400);
 const terms=q.split(/\s+/).filter(Boolean).slice(0,12);
 const searchSql=terms.map(()=>"(p.name LIKE ? ESCAPE '!' OR p.description LIKE ? ESCAPE '!' OR c.name LIKE ? ESCAPE '!')").join(' AND ');
 const searchArgs=terms.flatMap(t=>{const x='%'+t.replace(/[!%_]/g,'!$&')+'%';return [x,x,x];});
 const min=minRaw===null?null:Number(minRaw),max=maxRaw===null?null:Number(maxRaw);
 const result=await env.DB.prepare("SELECT p.id,p.slug,p.name,p.description,c.slug AS category_slug,c.name AS category_name,(SELECT source_url FROM product_images WHERE product_id=p.id ORDER BY sort_order LIMIT 1) AS image_url,MIN(o.price_pesewas) AS from_price_pesewas,COUNT(DISTINCT o.id) AS offer_count,MAX(CASE WHEN o.source_region='local' THEN 1 ELSE 0 END) AS has_local,MAX(CASE WHEN o.source_region='international' THEN 1 ELSE 0 END) AS has_international,MAX(CASE WHEN ("+stockStatus+")='in_stock' THEN 1 ELSE 0 END) AS has_stock"+joins+"WHERE "+eligible+" AND (?='' OR c.slug=?) AND (?='' OR o.source_region=?) AND (?='' OR ("+stockStatus+")=?) AND (? IS NULL OR o.price_pesewas>=?) AND (? IS NULL OR o.price_pesewas<=?) AND (?='' OR (?='unknown' AND o.delivery_max_days IS NULL) OR (? IN ('7','14','30') AND o.delivery_max_days<=CAST(? AS INTEGER)))"+(searchSql?' AND '+searchSql:'')+" GROUP BY p.id,p.slug,p.name,p.description,c.slug,c.name ORDER BY "+order[sort]+" LIMIT ? OFFSET ?").bind(category,category,region,region,stock,stock,min,min,max,max,delivery,delivery,delivery,delivery,...searchArgs,limit+1,offset).all();
 return json({data:result.results.slice(0,limit),pagination:{limit,offset,has_more:result.results.length>limit},currency:'GHS',commerce:'disabled'});
 }
 const match=path.match(/^\/api\/products\/([a-z0-9-]{1,120})$/);
 if(match){const slug=match[1];const product=await env.DB.prepare("SELECT DISTINCT p.id,p.slug,p.name,p.description,c.slug AS category_slug,c.name AS category_name"+joins+"WHERE "+eligible+" AND p.slug=?").bind(slug).first<{id:string}>();if(!product)return json({error:'Product not found'},404);
 const offers=await env.DB.prepare("SELECT v.id AS variant_id,v.label,v.options_json,o.id AS offer_id,o.price_pesewas,o.currency,o.dispatch_country,o.source_region,("+stockStatus+") AS stock_status,("+stockQuantity+") AS stock_quantity,("+availabilityReason+") AS availability_reason,s.name AS seller_name,o.delivery_min_days,o.delivery_max_days"+joins+"WHERE "+eligible+" AND p.id=? ORDER BY o.price_pesewas,o.id LIMIT 200").bind(product.id).all();
 const specifications=await env.DB.prepare("SELECT name,value FROM product_specifications WHERE product_id=? ORDER BY name LIMIT 200").bind(product.id).all();
 const images=await env.DB.prepare('SELECT source_url FROM product_images WHERE product_id=? ORDER BY sort_order LIMIT 30').bind(product.id).all<{source_url:string}>();
 return json({data:{...product,offers:offers.results,specifications:specifications.results,images:images.results.map(x=>x.source_url)},commerce:'disabled'});}
 return json({error:'Not found'},404);
 }catch(error){console.error('API request failed',path.split('/').slice(0,3).join('/'),error instanceof Error?error.name:'unknown');return json({error:'Service temporarily unavailable'},503);}
}};
