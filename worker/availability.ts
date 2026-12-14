import {body,rate,type AuthDB} from './auth';
import {eligible,joins,stockStatus,stockQuantity} from './catalogue-eligibility';
import {cjSync} from './cj-sync';
import type {CJConfig} from './cj-connection';
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function refreshAvailability(req:Request,db:AuthDB,c:CJConfig,actor:string){
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Origin not allowed'},403);
 const d=await body(req,2048);if(!d||typeof d.slug!=='string'||! /^[a-z0-9-]{1,120}$/.test(d.slug)||typeof d.offer_id!=='string'||! /^[a-zA-Z0-9_-]{1,120}$/.test(d.offer_id))return json({error:'Invalid product or offer'},400);
 const read=()=>db.prepare("SELECT o.id,("+stockStatus+") AS stock_status,("+stockQuantity+") AS stock_quantity,po.import_id,cd.revision,ss.checked_at,CASE WHEN ss.snapshot_revision=cd.revision AND ss.checked_at>=datetime('now','-6 hours') THEN 1 ELSE 0 END AS fresh"+joins+" LEFT JOIN cj_published_offers po ON po.offer_id=o.id LEFT JOIN cj_import_details cd ON cd.import_id=po.import_id LEFT JOIN cj_supplier_sync ss ON ss.import_id=po.import_id WHERE "+eligible+" AND p.slug=? AND o.id=?").bind(d.slug,d.offer_id).first<{id:string;stock_status:string;stock_quantity:number|null;import_id:string|null;revision:number|null;checked_at:string|null;fresh:number}>();
 const row=await read();if(!row)return json({error:'Offer no longer available. Reload the product.'},409);
 const result=(x:typeof row)=>json({stock_status:x.stock_status,stock_quantity:x.stock_quantity,checked_at:x.checked_at});
 if(!row.import_id||row.fresh)return result(row);
 if(c.CJ_ENABLED!=='true')return json({error:'Supplier checks temporarily unavailable. Stock remains unconfirmed.'},503);
 if(!await rate(db,'availability:user:'+actor,5)||!await rate(db,'availability:global',12)||!await rate(db,'availability:import:'+row.import_id,1))return json({error:'Availability checks are busy. Please retry later.'},429);
 const path='/api/admin/product-imports/'+row.import_id+'/supplier-sync';
 const response=await cjSync(new Request(new URL(path,req.url),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:row.revision})}),db,c,path,actor,true);
 if(!response.ok)return json({error:response.status===429?'Supplier rate limit reached. Retry later.':'Supplier availability could not be verified. Stock remains unconfirmed.'},response.status===429?429:502);
 const updated=await read();if(!updated)return json({error:'Supplier price or product details changed. This offer requires review.'},409);
 return result(updated);
}
