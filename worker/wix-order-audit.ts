import {body,rate,type AuthDB} from './auth';
import {wixStatus,type WixConfig} from './wix-connection';
import {wix} from './wix-sync';
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
const token=(v:unknown)=>typeof v==='string'&&/^[A-Za-z0-9_.-]{1,100}$/.test(v)?v:null;
export function normalizeOrder(o:any){
 const id=token(o?.id),status=token(o?.status),payment=token(o?.paymentStatus),fulfillment=token(o?.fulfillmentStatus);
 if(!id||!status||!Array.isArray(o.lineItems)||o.lineItems.length>500)return null;
 const lines=o.lineItems.map((l:any)=>({id:token(l.id),product_id:token(l.catalogReference?.catalogItemId),variant_id:token(l.catalogReference?.options?.variantId),quantity:Number.isSafeInteger(l.quantity)&&l.quantity>0?l.quantity:null}));
 if(lines.some((l:any)=>!l.id||l.quantity===null)||new Set(lines.map((l:any)=>l.id)).size!==lines.length)return null;
 return {id,status,payment,fulfillment,lines};
}
export async function wixOrderAudit(req:Request,db:AuthDB,c:WixConfig,actor:string){
 const site=c.WIX_SITE_ID?.trim()||'';
 if(!wixStatus(c).configured)return json({error:'Wix configuration incomplete'},409);
 if(req.method==='GET'){
 const rows=await db.prepare("SELECT order_id,status,payment_status,fulfillment_status,line_count,lines_json,observed_at FROM wix_order_observations WHERE site_id=? ORDER BY observed_at DESC LIMIT 100").bind(site).all();
 return json({data:rows.results.map((row:any)=>{const {lines_json,...rest}=row;return {...rest,lines:JSON.parse(lines_json)};}),live_sales_enabled:false});
 }
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Origin not allowed'},403);
 const d=await body(req);if(!d||d.action!=='refresh')return json({error:'Invalid action'},400);
 if(!await rate(db,'wix:order-audit:'+actor,5))return json({error:'Order audit rate limit'},429);
 let count=0;
 try{
 // Separate pending and rejected orders because Wix default search omits them.
 for(const filter of [{},{status:'PENDING'},{status:'REJECTED'}]){
 let cursor:string|undefined;
 for(let page=0;page<10;page++){
 const response=await wix(c,'/ecom/v1/orders/search',{search:cursor?{cursorPaging:{limit:50,cursor}}:{filter,cursorPaging:{limit:50}}});
 if(!Array.isArray(response.orders)||typeof response.metadata?.hasNext!=='boolean')throw Error('Incomplete order response');
 for(const raw of response.orders){
 const o=normalizeOrder(raw);if(!o)throw Error('Unrecognized order structure');
 await db.prepare("INSERT INTO wix_order_observations(site_id,order_id,status,payment_status,fulfillment_status,line_count,lines_json) VALUES(?,?,?,?,?,?,?) ON CONFLICT(site_id,order_id) DO UPDATE SET status=excluded.status,payment_status=excluded.payment_status,fulfillment_status=excluded.fulfillment_status,line_count=excluded.line_count,lines_json=excluded.lines_json,observed_at=CURRENT_TIMESTAMP").bind(site,o.id,o.status,o.payment,o.fulfillment,o.lines.length,JSON.stringify(o.lines)).run();count++;
 }
 if(!response.metadata.hasNext)break;
 const next=response.metadata.cursors?.next;if(typeof next!=='string'||!next||next===cursor||page===9)throw Error('Order scan incomplete; continue reconciliation before enabling stock');
 cursor=next;
 }
 }
 return json({observations:count,live_sales_enabled:false,message:'Order scan recorded. No payments, fulfillment or stock balances changed.'});
 }catch(e){return json({error:e instanceof Error&&/^Wix HTTP /.test(e.message)?e.message:'Order scan incomplete; live stock remains disabled',observations:count},502);}
}
