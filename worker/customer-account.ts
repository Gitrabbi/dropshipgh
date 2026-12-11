import {body,rate,type AuthDB} from './auth';
import {regions} from './ghana-delivery';
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const fields='id,label,recipient,phone,region,locality,address,digital_address,revision';
export function normalizeAddress(d:Record<string,unknown>){
 const str=(x:unknown,max:number)=>typeof x==='string'&&x.trim().length<=max?x.trim():'';
 const label=str(d.label,60),recipient=str(d.recipient,100),phone=str(d.phone,30).replace(/[\s()-]/g,''),region=str(d.region,50),locality=str(d.locality,120),address=str(d.address,400),digital_address=str(d.digital_address,30).toUpperCase();
 if(!label||!recipient||! /^(?:0[0-9]{9}|\+?233[0-9]{9})$/.test(phone)||!regions.some(r=>r===region)||!locality||!address||(digital_address!==''&&!/^[A-Z]{2}-\d{3,4}-\d{4}$/.test(digital_address)))return null;
 return {label,recipient,phone:phone.startsWith('0')?'+233'+phone.slice(1):phone.startsWith('233')?'+'+phone:phone,region,locality,address,digital_address};
}
export async function customerAccount(req:Request,db:AuthDB,path:string,user:string){
 const wish=path.endsWith('/wishlist');
 if(req.method==='GET'){
 if(wish){const rows=await db.prepare('SELECT p.slug FROM customer_wishlist w JOIN products p ON p.id=w.product_id WHERE w.user_id=? ORDER BY w.created_at DESC,p.id LIMIT 100').bind(user).all<{slug:string}>();return json({data:rows.results.map(r=>r.slug)});}
 const rows=await db.prepare('SELECT '+fields+' FROM customer_addresses WHERE user_id=? ORDER BY updated_at DESC,id LIMIT 20').bind(user).all();
 const preferences=await db.prepare('SELECT default_address_id,delivery_method,revision FROM customer_preferences WHERE user_id=?').bind(user).first();
 return json({data:rows.results,regions,preferences});
 }
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Request origin not allowed'},403);
 if(!await rate(db,'customer:write:'+user,120))return json({error:'Too many requests; retry later'},429);
 const d=await body(req,8192);if(!d)return json({error:'Invalid request'},400);
 if(wish){
 if(typeof d.slug!=='string'||! /^[a-z0-9-]{1,120}$/.test(d.slug)||typeof d.saved!=='boolean')return json({error:'Invalid wishlist item'},400);
 if(!d.saved){await db.prepare('DELETE FROM customer_wishlist WHERE user_id=? AND product_id=(SELECT id FROM products WHERE slug=?)').bind(user,d.slug).run();return json({saved:false});}
 const row=await db.prepare("INSERT INTO customer_wishlist(user_id,product_id) SELECT ?,id FROM products WHERE slug=? AND status='active' AND ((SELECT COUNT(*) FROM customer_wishlist WHERE user_id=?)<100 OR EXISTS(SELECT 1 FROM customer_wishlist WHERE user_id=? AND product_id=products.id)) ON CONFLICT(user_id,product_id) DO UPDATE SET product_id=excluded.product_id RETURNING product_id").bind(user,d.slug,user,user).first();
 return row?json({saved:true}):json({error:'Product unavailable or wishlist limit reached'},409);
 }
 if(d.action==='preferences'){
 if(!['delivery','pickup'].includes(d.delivery_method))return json({error:'Invalid delivery preference'},400);
 const id=d.default_address_id;
 if(id!==null&&(typeof id!=='string'||!await db.prepare('SELECT id FROM customer_addresses WHERE id=? AND user_id=?').bind(id,user).first()))return json({error:'Choose your own saved address'},400);
 const old=await db.prepare('SELECT revision FROM customer_preferences WHERE user_id=?').bind(user).first<{revision:number}>();
 if(d.revision!==(old?.revision??null))return json({error:'Preferences changed; reload'},409);
 const row=old?await db.prepare('UPDATE customer_preferences SET default_address_id=?,delivery_method=?,revision=revision+1 WHERE user_id=? AND revision=? AND (? IS NULL OR EXISTS(SELECT 1 FROM customer_addresses WHERE id=? AND user_id=?)) RETURNING user_id').bind(id,d.delivery_method,user,old.revision,id,id,user).first():await db.prepare('INSERT INTO customer_preferences(user_id,default_address_id,delivery_method) SELECT ?,?,? WHERE (? IS NULL OR EXISTS(SELECT 1 FROM customer_addresses WHERE id=? AND user_id=?)) ON CONFLICT(user_id) DO NOTHING RETURNING user_id').bind(user,id,d.delivery_method,id,id,user).first();
 return row?json({saved:true}):json({error:'Preferences or address changed; reload'},409);
 }
 const id=d.id??null;
 if(id!==null&&(typeof id!=='string'||! /^[a-zA-Z0-9_-]{1,100}$/.test(id)))return json({error:'Invalid address'},400);
 const old=id?await db.prepare('SELECT revision FROM customer_addresses WHERE id=? AND user_id=?').bind(id,user).first<{revision:number}>():null;
 if(id&&!old)return json({error:'Address not found'},404);
 if(d.revision!==(old?.revision??null))return json({error:'Address changed; reload'},409);
 if(d.action==='delete'){
 if(!old||d.confirm!==true)return json({error:'Confirm deletion'},400);
 const row=await db.prepare('DELETE FROM customer_addresses WHERE id=? AND user_id=? AND revision=? RETURNING id').bind(id,user,old.revision).first();return row?json({saved:true}):json({error:'Address changed'},409);
 }
 if(d.action!=='save')return json({error:'Invalid action'},400);
 const v=normalizeAddress(d);if(!v)return json({error:'Enter a valid Ghana address, recipient, phone and region; digital address is optional'},400);
 const args=[v.label,v.recipient,v.phone,v.region,v.locality,v.address,v.digital_address] as const;
 const key=id||crypto.randomUUID();
 const row=old?await db.prepare('UPDATE customer_addresses SET label=?,recipient=?,phone=?,region=?,locality=?,address=?,digital_address=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=? AND revision=? RETURNING id').bind(...args,key,user,old.revision).first():await db.prepare('INSERT INTO customer_addresses(label,recipient,phone,region,locality,address,digital_address,id,user_id) SELECT ?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM customer_addresses WHERE user_id=?)<20 RETURNING id').bind(...args,key,user,user).first();
 return row?json({saved:true,id:key}):json({error:'Address changed or 20-address limit reached'},409);
}
