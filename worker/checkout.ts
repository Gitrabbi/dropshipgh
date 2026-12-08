import {body,rate,type AuthDB} from './auth';
import {eligible,joins} from './catalogue-eligibility';
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
type Line={slug:string;offerId:string;quantity:number};
type Offer={slug:string;offer_id:string;name:string;label:string;price_pesewas:number;stock_status:string;stock_quantity:number|null;source_region:string;local_allowance:number|null};
type Address={id:string;label:string;recipient:string;phone:string;region:string;locality:string;address:string;digital_address:string;revision:number};
type Delivery={id:string;name:string;region:string;locality:string;method:string;fee_pesewas:number;min_days:number;max_days:number;pickup_address:string;revision:number};
const valid=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,120}$/.test(v);
export function normalizeCart(raw:unknown):Line[]|null{
 if(!Array.isArray(raw)||raw.length<1||raw.length>20)return null;
 const seen=new Set<string>(),lines:Line[]=[];
 for(const v of raw){if(!v||!valid(v.slug)||!valid(v.offerId)||!Number.isInteger(v.quantity)||v.quantity<1||v.quantity>99||seen.has(v.offerId))return null;seen.add(v.offerId);lines.push({slug:v.slug,offerId:v.offerId,quantity:v.quantity});}
 return lines;
}
export async function checkout(req:Request,db:AuthDB,user:string){
 if(req.method==='GET'){
 const rows=await db.prepare('SELECT id,status,estimated_total_pesewas,created_at,expires_at FROM checkout_preparations WHERE customer_id=? ORDER BY created_at DESC,id LIMIT 25').bind(user).all();
 return json({data:rows.results,payment_enabled:false});
 }
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Request origin not allowed'},403);
 if(!await rate(db,'checkout:'+user,60))return json({error:'Too many checkout requests; retry later'},429);
 const d=await body(req,16384);if(!d)return json({error:'Invalid request'},400);
 if(d.action==='cancel'){
 if(!valid(d.id))return json({error:'Invalid draft'},400);
 const row=await db.prepare("UPDATE checkout_preparations SET status='cancelled' WHERE id=? AND customer_id=? AND status='draft' AND NOT EXISTS(SELECT 1 FROM payment_quotes q JOIN payment_transactions t ON t.quote_id=q.id WHERE q.checkout_id=checkout_preparations.id) RETURNING id").bind(d.id,user).first();return row?json({cancelled:true}):json({error:'Draft unavailable'},404);
 }
 if(d.action!=='preview'&&d.action!=='save')return json({error:'Invalid action'},400);
 const lines=normalizeCart(d.lines);if(!lines||!valid(d.address_id)||!valid(d.delivery_id))return json({error:'Choose 1–20 distinct cart items, a saved address and a delivery service'},400);
 const address=await db.prepare('SELECT id,label,recipient,phone,region,locality,address,digital_address,revision FROM customer_addresses WHERE id=? AND user_id=?').bind(d.address_id,user).first<Address>();
 const pendingDelivery=d.delivery_id==='request-review';
 const delivery=pendingDelivery&&address?{id:'request-review',name:'Delivery quotation required',region:address.region,locality:address.locality,method:'delivery',fee_pesewas:0,min_days:0,max_days:0,pickup_address:'',revision:0}:await db.prepare('SELECT id,name,region,locality,method,fee_pesewas,min_days,max_days,pickup_address,revision FROM gh_delivery_options WHERE id=? AND active=1').bind(d.delivery_id).first<Delivery>();
 if(!address||!delivery||address.region!==delivery.region||(delivery.method==='delivery'&&address.locality.trim().toLowerCase()!==delivery.locality.trim().toLowerCase()))return json({error:'Select an active service matching your saved address region and locality'},409);
 const rows=await db.prepare("SELECT p.slug,p.name,v.label,o.id AS offer_id,o.price_pesewas,o.stock_status,o.stock_quantity,o.source_region,(SELECT json_extract(e.inputs_json,'$.local_delivery') FROM cj_published_offers po JOIN cj_variant_pricing e ON e.import_id=po.import_id AND e.external_variant_id=po.external_variant_id WHERE po.offer_id=o.id) AS local_allowance"+joins+"WHERE "+eligible+" AND o.id IN ("+lines.map(()=>'?').join(',')+")").bind(...lines.map(l=>l.offerId)).all<Offer>();
 const items=lines.map(l=>{const o=rows.results.find(x=>x.offer_id===l.offerId&&x.slug===l.slug);return { ...l,name:o?.name||l.slug,label:o?.label||'',unit_pesewas:o?.price_pesewas??null,line_pesewas:o?o.price_pesewas*l.quantity:null,stock:o?.stock_status||'unavailable',source_region:o?.source_region||'',local_allowance:o?.local_allowance??null,blocker:!o?'Offer no longer eligible':o.stock_status!=='in_stock'?'Supplier availability not confirmed':o.stock_quantity!==null&&o.stock_quantity<l.quantity?'Requested quantity exceeds reported stock':null};});
 const subtotal=items.reduce((n,x)=>n+(x.line_pesewas??0),0);
 // International freight and other allowances already embedded in catalogue prices are never added again.
 // Unknown local allowance (manual offers) or nonzero embedded allowance needs human review.
 const review=pendingDelivery||items.some(x=>x.local_allowance===null||x.local_allowance!==0||x.source_region==='international');
 const local=review?0:delivery.fee_pesewas;
 const total=subtotal+local;
 if(!Number.isSafeInteger(total)||total>100000000000000)return json({error:'Cart exceeds supported monetary range'},400);
 const blockers=items.filter(x=>x.blocker).map(x=>x.name+': '+x.blocker);
 if(pendingDelivery)blockers.push('No delivery price or date confirmed. Administrator must arrange delivery and review the final quotation.');
 if(review)blockers.push('Review international freight, taxes and any embedded local delivery allowance before payment; local charge is not added yet.');
 const snapshot={items,address,delivery,subtotal_pesewas:subtotal,local_delivery_pesewas:local,estimated_total_pesewas:total,local_delivery_pending:review,blockers,payment_enabled:false};
 const fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(snapshot)))),x=>x.toString(16).padStart(2,'0')).join('');
 if(d.action==='preview')return json({...snapshot,fingerprint});
 if(d.confirm!==true||d.fingerprint!==fingerprint||!valid(d.request_key))return json({error:'Review the latest checkout estimate before saving'},409);
 const id=crypto.randomUUID(),expires=Math.floor(Date.now()/1000)+86400;
 // Drafts are non-binding snapshots, never inventory reservations or payable orders.
 const saved=await db.prepare("INSERT INTO checkout_preparations(id,customer_id,request_key,snapshot_json,subtotal_pesewas,local_delivery_pesewas,estimated_total_pesewas,expires_at) SELECT ?,?,?,?,?,?,?,? WHERE (SELECT count(*) FROM checkout_preparations WHERE customer_id=? AND status='draft' AND expires_at>?)<20 ON CONFLICT(customer_id,request_key) DO NOTHING RETURNING id").bind(id,user,d.request_key,JSON.stringify(snapshot),subtotal,local,total,expires,user,Math.floor(Date.now()/1000)).first<{id:string}>();
 if(saved)return json({id:saved.id,status:'draft',expires_at:expires,payment_enabled:false},201);
 const old=await db.prepare('SELECT id,status,expires_at,snapshot_json FROM checkout_preparations WHERE customer_id=? AND request_key=?').bind(user,d.request_key).first<{id:string;status:string;expires_at:number;snapshot_json:string}>();
 return old&&old.snapshot_json===JSON.stringify(snapshot)&&old.status==='draft'&&old.expires_at>Math.floor(Date.now()/1000)?json({id:old.id,status:old.status,expires_at:old.expires_at,payment_enabled:false}):json({error:'Draft limit reached or request already used'},409);
}
