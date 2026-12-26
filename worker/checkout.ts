import {cartItems} from './wix-cart';
import {wix} from './wix-sync';
import {inboundSnapshot,reviewKey} from './wix-inbound-monitor';
import {publicVariants,preview} from './wix-public';
import {wixStatus,type WixConfig} from './wix-connection';
import {groupSellerLines} from './seller-groups';
import {body,rate,type AuthDB} from './auth';
import type {CJConfig} from './cj-connection';
import {testPaymentsEnabled,type PaymentConfig} from './paystack';
import {eligible,joins,stockStatus,stockQuantity} from './catalogue-eligibility';
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
type Line={slug:string;offerId:string;quantity:number};
type Offer={seller_id:string;seller_name:string;slug:string;offer_id:string;name:string;label:string;price_pesewas:number;stock_status:string;stock_quantity:number|null;source_region:string;local_allowance:number|null};
type Address={id:string;label:string;recipient:string;phone:string;region:string;locality:string;address:string;digital_address:string;revision:number};
type Delivery={id:string;name:string;region:string;locality:string;method:string;fee_pesewas:number;min_days:number;max_days:number;pickup_address:string;revision:number};
const valid=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,120}$/.test(v);
export function orderBlocker(o:Pick<Offer,'stock_status'|'stock_quantity'>|undefined,quantity:number):string|null{
 if(!o)return 'Offer no longer eligible';
 if(o.stock_status==='out_of_stock'||o.stock_quantity===0)return 'Supplier reports no stock';
 if(o.stock_quantity!==null&&o.stock_quantity<quantity)return 'Requested quantity exceeds reported stock';
 if(o.stock_status==='in_stock'&&o.stock_quantity===null)return 'Supplier quantity not confirmed';
 if(!['in_stock','unknown','on_request'].includes(o.stock_status))return 'Offer unavailable';
 return null;
}
export function shipmentCharge(fee:number,items:{local_allowance:number|null;quantity:number}[]){
 return Math.max(0,fee-items.reduce((n,i)=>n+Math.max(0,i.local_allowance??0)*i.quantity,0));
}
export function normalizeCart(raw:unknown):Line[]|null{
 if(!Array.isArray(raw)||raw.length<1||raw.length>20)return null;
 const seen=new Set<string>(),lines:Line[]=[];
 for(const v of raw){if(!v||!valid(v.slug)||!valid(v.offerId)||!Number.isInteger(v.quantity)||v.quantity<1||v.quantity>99||seen.has(v.offerId))return null;seen.add(v.offerId);lines.push({slug:v.slug,offerId:v.offerId,quantity:v.quantity});}
 return lines;
}
export async function checkout(req:Request,db:AuthDB,user:string,config:PaymentConfig&CJConfig&WixConfig={}){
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
 if(d.action!=='preview'&&d.action!=='save'&&d.action!=='place')return json({error:'Invalid action'},400);
 const mixed=Array.isArray(d.wix_lines)&&d.wix_lines.length>0;
 if(d.wix_lines!==undefined&&!Array.isArray(d.wix_lines))return json({error:'Invalid Wix lines'},400);
 if(mixed&&d.action!=='preview')return json({error:'Mixed checkout is review only'},409);
 let wixItems:ReturnType<typeof cartItems>=[];if(mixed){try{wixItems=cartItems(d.wix_lines);}catch{return json({error:'Invalid Wix basket'},400);}}
 const lines=mixed&&Array.isArray(d.lines)&&d.lines.length===0?[]:normalizeCart(d.lines);if(!lines||lines.length+wixItems.length>20||!valid(d.address_id)||!valid(d.delivery_id))return json({error:'Choose 1–20 distinct cart items, a saved address and a delivery service'},400);
 const address=await db.prepare('SELECT id,label,recipient,phone,region,locality,address,digital_address,revision FROM customer_addresses WHERE id=? AND user_id=?').bind(d.address_id,user).first<Address>();
 if(d.delivery_id==='request-review')return json({error:'Choose a configured delivery method before payment. Contact the store if your area is not covered.'},409);
 const delivery=await db.prepare('SELECT id,name,region,locality,method,fee_pesewas,min_days,max_days,pickup_address,revision FROM gh_delivery_options WHERE id=? AND active=1').bind(d.delivery_id).first<Delivery>();
 if(!address||!delivery||address.region!==delivery.region||(delivery.method==='delivery'&&address.locality.trim().toLowerCase()!==delivery.locality.trim().toLowerCase()))return json({error:'Select an active service matching your saved address region and locality'},409);
 // Supplier monitoring runs independently of customer checkout.
 const rows=lines.length?await db.prepare("SELECT p.slug,p.name,v.label,s.id AS seller_id,s.name AS seller_name,o.id AS offer_id,o.price_pesewas,("+stockStatus+") AS stock_status,("+stockQuantity+") AS stock_quantity,o.source_region,(SELECT json_extract(e.inputs_json,'$.local_delivery') FROM cj_published_offers po JOIN cj_variant_pricing e ON e.import_id=po.import_id AND e.external_variant_id=po.external_variant_id WHERE po.offer_id=o.id) AS local_allowance"+joins+"WHERE "+eligible+" AND o.id IN ("+lines.map(()=>'?').join(',')+")").bind(...lines.map(l=>l.offerId)).all<Offer>():{results:[] as Offer[]};
 const items=lines.map(l=>{const o=rows.results.find(x=>x.offer_id===l.offerId&&x.slug===l.slug);return { ...l,name:o?.name||l.slug,seller_id:o?.seller_id||'',seller_name:o?.seller_name||'',label:o?.label||'',unit_pesewas:o?.price_pesewas??null,line_pesewas:o?o.price_pesewas*l.quantity:null,stock:o?.stock_status||'unavailable',stock_quantity:o?.stock_quantity??null,source_region:o?.source_region||'',local_allowance:o?.local_allowance??null,blocker:orderBlocker(o,l.quantity),fulfilment_review:!!o&&o.stock_status!=='in_stock'};});
 const subtotal=items.reduce((n,x)=>n+(x.line_pesewas??0),0);
 // Domestic delivery uses configured shipment charges, net of embedded allowances.
 const groups=groupSellerLines(items);

 // Apply the configured charge per shipment, crediting any delivery allowance
 // already included in the published item prices (never charge it twice).
 for(const group of groups){
 group.delivery_pesewas=shipmentCharge(delivery.fee_pesewas,group.items);
 }
 const local=groups.reduce((n,g)=>n+(g.delivery_pesewas??0),0);
 if(mixed){
 if(!wixStatus(config).configured)return json({error:'Wix catalogue unavailable'},409);
 if(items.some(x=>x.blocker))return json({error:'A direct supplier item is unavailable'},409);
 if(!await rate(db,'wix:checkout:'+user,5))return json({error:'Too many Wix reviews; retry later'},429);
 const wixLines=[];
 const live=new Map<string,any>();
 try{
 for(const i of wixItems){
 const id=i.catalogReference.catalogItemId;
 const row=await db.prepare("SELECT snapshot_json FROM wix_inbound_products i WHERE site_id=? AND wix_product_id=? AND published=1 AND sync_status='verified' AND length(delivery_evidence)>=10 AND checked_at>=datetime('now','-24 hours') AND NOT EXISTS(SELECT 1 FROM wix_draft_sync m WHERE m.site_id=i.site_id AND m.wix_product_id=i.wix_product_id)").bind(config.WIX_SITE_ID!.trim(),id).first<{snapshot_json:string}>();
 if(!row)return json({error:'Wix product no longer approved'},409);
 if(!live.has(id)){
 const remote=inboundSnapshot((await wix(config,'/stores/v3/products/'+id+'?fields=CURRENCY&fields=MEDIA_ITEMS_INFO&fields=DESCRIPTION&fields=URL&fields=VARIANT_OPTION_CHOICE_NAMES',undefined,'GET')).product,id);
 if(!preview(remote)||reviewKey(remote)!==reviewKey(JSON.parse(row.snapshot_json)))return json({error:'Wix product changed; administrative review required'},409);
 live.set(id,remote);
 }
 const p=live.get(id);
 const v=preview(p)?publicVariants(p).find(v=>v.id===i.catalogReference.options.variantId):undefined;
 if(!v?.available)return json({error:'A Wix variant is unavailable or unverified'},409);
 wixLines.push({source:'wix',name:p.name,label:v.label,productId:id,variantId:v.id,quantity:i.quantity,unit_pesewas:v.price_pesewas,line_pesewas:v.price_pesewas*i.quantity});
 }
 }catch{return json({error:'Live Wix catalogue validation unavailable; retry later'},502);}
 const merchandise=subtotal+wixLines.reduce((n,l)=>n+l.line_pesewas,0);
 if(!Number.isSafeInteger(merchandise)||merchandise>100000000000)return json({error:'Cart exceeds supported monetary range'},400);
 return json({items:[...items.map(x=>({...x,source:'direct'})),...wixLines],subtotal_pesewas:merchandise,local_delivery_pesewas:local,wix_delivery_pesewas:null,estimated_total_pesewas:null,payment_enabled:false,local_delivery_pending:true,blockers:['Wix shipping, tax and supplier quantity confirmation pending'],address,delivery});
 }
 const total=subtotal+local;
 if(!Number.isSafeInteger(total)||total>100000000000000)return json({error:'Cart exceeds supported monetary range'},400);
 const blockers=items.filter(x=>x.blocker).map(x=>x.name+': '+x.blocker);
 if(blockers.length)return json({error:'Some items can no longer be ordered. Update your cart.',blockers},409);

 // Only test payments are supported. Unconfirmed/international stock remains
 // subject to post-payment fulfilment review under the existing DB integrity guard.
 const standard=total>0&&total<=100000000000;
 const snapshot={items,seller_groups:groups,address,delivery,checkout_path:standard?'standard':'quotation',order_request:!standard,subtotal_pesewas:subtotal,local_delivery_pesewas:local,estimated_total_pesewas:total,local_delivery_pending:false,blockers,payment_enabled:standard&&testPaymentsEnabled(config),test_fulfilment_review:items.some(x=>x.fulfilment_review||x.source_region!=='local'),checkout_version:2};
 const fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(snapshot)))),x=>x.toString(16).padStart(2,'0')).join('');
 if(d.action==='preview')return json({...snapshot,fingerprint});
 if(d.action==='place'&&!standard)return json({error:'Order total is outside the supported payment range'},409);
 if(d.action==='place'&&!testPaymentsEnabled(config))return json({error:'Paystack test payments are not configured. Please contact the store.'},503);
 if(d.confirm!==true||d.fingerprint!==fingerprint||!valid(d.request_key))return json({error:'Review the latest checkout estimate before saving'},409);
 const id=crypto.randomUUID(),expires=Math.floor(Date.now()/1000)+86400;
 // Drafts are non-binding snapshots, never inventory reservations or payable orders.
 const saved=await db.prepare("INSERT INTO checkout_preparations(id,customer_id,request_key,snapshot_json,subtotal_pesewas,local_delivery_pesewas,estimated_total_pesewas,expires_at) SELECT ?,?,?,?,?,?,?,? WHERE (SELECT count(*) FROM checkout_preparations WHERE customer_id=? AND status='draft' AND expires_at>? AND NOT EXISTS(SELECT 1 FROM payment_quotes q JOIN payment_transactions t ON t.quote_id=q.id WHERE q.checkout_id=checkout_preparations.id AND t.status='paid'))<20 ON CONFLICT(customer_id,request_key) DO NOTHING RETURNING id").bind(id,user,d.request_key,JSON.stringify(snapshot),subtotal,local,total,expires,user,Math.floor(Date.now()/1000)).first<{id:string}>();
 if(saved){if(d.action==='place'){const quote=await standardQuote(db,saved.id,user,total);return quote?json({id:saved.id,quote_id:quote,status:'payment_ready',order_id:await retailOrderNumber(db,saved.id),amount_pesewas:total},201):json({error:'Checkout saved but payment quote unavailable. Retry with the same checkout request.'},409);}return json({id:saved.id,status:'draft',order_request:true,expires_at:expires,payment_enabled:false},201);}
 const old=await db.prepare('SELECT id,status,expires_at,snapshot_json FROM checkout_preparations WHERE customer_id=? AND request_key=?').bind(user,d.request_key).first<{id:string;status:string;expires_at:number;snapshot_json:string}>();
 if(d.action==='place'&&old&&old.snapshot_json===JSON.stringify(snapshot)&&old.status==='draft'&&old.expires_at>Math.floor(Date.now()/1000)){const quote=await standardQuote(db,old.id,user,total);return quote?json({id:old.id,quote_id:quote,status:'payment_ready',order_id:await retailOrderNumber(db,old.id),amount_pesewas:total}):json({error:'Checkout quote unavailable'},409);}
 return old&&old.snapshot_json===JSON.stringify(snapshot)&&old.status==='draft'&&old.expires_at>Math.floor(Date.now()/1000)?json({id:old.id,status:old.status,expires_at:old.expires_at,payment_enabled:false}):json({error:'Draft limit reached or request already used'},409);
}

async function standardQuote(db:AuthDB,checkoutId:string,user:string,total:number){
 const id=crypto.randomUUID(),time=Math.floor(Date.now()/1000);
 await db.batch([db.prepare("INSERT INTO payment_quotes(id,checkout_id,customer_id,amount_pesewas,review_note,approved_by,expires_at) SELECT ?,id,customer_id,?,'Automatic storefront test checkout: published offers and configured delivery','system:standard',MIN(expires_at,?) FROM checkout_preparations WHERE id=? AND customer_id=? AND status='draft' AND expires_at>? ON CONFLICT(checkout_id) DO NOTHING").bind(id,total,time+3600,checkoutId,user,time),db.prepare("INSERT INTO standard_checkout_quotes(quote_id) SELECT id FROM payment_quotes WHERE id=? ON CONFLICT DO NOTHING").bind(id)]);
 const q=await db.prepare('SELECT q.id FROM payment_quotes q JOIN standard_checkout_quotes s ON s.quote_id=q.id WHERE q.checkout_id=? AND q.customer_id=? AND q.amount_pesewas=? AND q.expires_at>?').bind(checkoutId,user,total,time).first<{id:string}>();return q?.id;
}

async function retailOrderNumber(db:AuthDB,checkoutId:string){return (await db.prepare('SELECT id FROM retail_orders WHERE checkout_id=?').bind(checkoutId).first<{id:number}>())?.id??null;}
