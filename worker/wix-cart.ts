import {reconcileEstimate,money} from './wix-estimate';
import {body,rate,type AuthDB} from './auth';
import {wixStatus,type WixConfig} from './wix-connection';
import {wix} from './wix-sync';
import {inboundSnapshot,reviewKey} from './wix-inbound-monitor';
import {publicVariants,preview} from './wix-public';
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
export function cartItems(lines:any){
 if(!Array.isArray(lines)||!lines.length||lines.length>10)throw Error('Select 1–10 basket lines');
 const seen=new Set<string>();
 return lines.map(l=>{
 if(!uuid(l?.productId)||!uuid(l?.variantId)||!Number.isInteger(l.quantity)||l.quantity<1||l.quantity>99)throw Error('Invalid basket line');
 const k=l.productId+':'+l.variantId;if(seen.has(k))throw Error('Duplicate basket line');seen.add(k);
 return {catalogReference:{catalogItemId:l.productId,appId:'215238eb-22a5-4c36-9e7b-e7c08025e04e',options:{variantId:l.variantId}},quantity:l.quantity};
 });
}
export function safeCheckoutUrl(value:unknown,host:string){
 if(typeof value!=='string'||!host)return null;
 try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&u.hostname===host.toLowerCase()&&u.pathname!=='/'?u.href:null;}catch{return null;}
}
export function matchesCart(cart:any,items:ReturnType<typeof cartItems>){
 if(!Array.isArray(cart?.lineItems)||cart.lineItems.length!==items.length)return false;
 return items.every(i=>cart.lineItems.filter((l:any)=>l.source?.catalogReference?.catalogItemId===i.catalogReference.catalogItemId&&l.source?.catalogReference?.appId===i.catalogReference.appId&&l.source?.catalogReference?.options?.variantId===i.catalogReference.options.variantId&&l.quantityInfo?.requestedQuantity===i.quantity&&l.quantityInfo?.quantity===i.quantity).length===1);
}
export async function wixCart(req:Request,db:AuthDB,c:WixConfig,actor:string){
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Origin not allowed'},403);
 if(!wixStatus(c).configured)return json({error:'Wix unavailable'},409);
 const d=await body(req);if(!d)return json({error:'Invalid request'},400);
 const checkout=d.checkout===true;
 if(checkout)return json({error:'Hosted demo checkout is not enabled'},409);
 let items:ReturnType<typeof cartItems>;try{items=cartItems(d.lines);}catch(e){return json({error:String(e)},400);}
 if(!await rate(db,'wix:cart:'+actor,5))return json({error:'Try again later'},429);
 const site=c.WIX_SITE_ID!.trim(),cache=new Map<string,any>();
 try{
 let expectedSubtotal=0;
 for(const item of items){
 const id=item.catalogReference.catalogItemId;
 if(!cache.has(id)){
 const row=await db.prepare("SELECT snapshot_json FROM wix_inbound_products i WHERE site_id=? AND wix_product_id=? AND published=1 AND length(delivery_evidence)>=10 AND sync_status='verified' AND checked_at>=datetime('now','-24 hours') AND NOT EXISTS(SELECT 1 FROM wix_draft_sync m WHERE m.site_id=i.site_id AND m.wix_product_id=i.wix_product_id)").bind(site,id).first<{snapshot_json:string}>();
 if(!row)return json({error:'Product no longer approved'},409);
 const p=inboundSnapshot((await wix(c,'/stores/v3/products/'+id+'?fields=CURRENCY&fields=MEDIA_ITEMS_INFO&fields=DESCRIPTION&fields=URL&fields=VARIANT_OPTION_CHOICE_NAMES',undefined,'GET')).product,id);
 if(!preview(p)||reviewKey(p)!==reviewKey(JSON.parse(row.snapshot_json)))return json({error:'Product changed; refresh after administrative review'},409);
 cache.set(id,p);
 }
 const v=publicVariants(cache.get(id)).find((v:any)=>v.id===item.catalogReference.options.variantId);
 if(!v?.available)return json({error:'Selected variant unavailable'},409);
 expectedSubtotal+=v.price_pesewas*item.quantity;
 }
 const result=await wix(c,'/ecom/v2/carts',{cart:{settings:{demoOverride:true,manualPaymentDisabled:true}},catalogItems:items});
 const cart=result.cart;
 if(cart?.demo!==true||cart?.orderPlaced===true||cart.businessInfo?.currencyCode!=='GHS'||!Array.isArray(cart.lineItems)||cart.lineItems.length!==items.length)return json({error:'Wix cart requires review; no checkout started'},409);
 if(d.estimate===true){
 if(!uuid(cart.id)||cart.settings?.demoOverride!==true||!matchesCart(cart,items)||money(cart.subtotal?.amount)!==expectedSubtotal)return json({error:'Demo cart not confirmed'},409);
 const estimate=await wix(c,'/ecom/v2/carts/'+cart.id+'/estimate',{refreshCart:true,calculateDelivery:true,calculateTax:true,calculateAdditionalFees:true,validationConfig:'CHECKOUT_VALIDATIONS'});
 const updated=estimate.cart,summary=estimate.summary;
 const valid=updated?.id===cart.id&&updated.demo===true&&updated.orderPlaced!==true&&updated.businessInfo?.currencyCode==='GHS'&&matchesCart(updated,items)&&summary?.cartId===cart.id&&typeof updated.revision==='string'&&summary.cartRevision===updated.revision&&money(updated.subtotal?.amount)===expectedSubtotal&&[summary.violations,summary.spiViolations].every(v=>v===undefined||(Array.isArray(v)&&v.length===0));
 const reconciled=valid?reconcileEstimate(summary,expectedSubtotal):null;
 return json({ok:true,demo:true,diagnostic_only:true,components_reconciled:!!reconciled,message:'Destination not verified; no payable estimate or order created.'});
 }
 return json({ok:true,demo:true,line_count:cart.lineItems.length,subtotal:cart.subtotal?.amount??null,message:'Demo cart created. Quantities and shipping still require checkout validation. No payment or order initiated.'});
 }catch{return json({error:'Wix cart validation unavailable; no checkout started'},502);}
}
