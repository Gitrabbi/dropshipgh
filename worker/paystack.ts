import {body,rate,type AuthDB} from './auth';
import {eligible,joins,stockStatus,stockQuantity} from './catalogue-eligibility';
export interface PaymentConfig {PAYSTACK_ENABLED?:string|boolean;PAYSTACK_SECRET_KEY?:string}
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const now=()=>Math.floor(Date.now()/1000);
const valid=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z0-9-]{1,100}$/.test(v);
type FlagStatus='enabled'|'disabled'|'missing'|'invalid';
type KeyStatus='configured'|'missing_key'|'live_key_refused'|'invalid_key';
function flagStatus(value:unknown):FlagStatus{
 if(value===undefined||value===null||value==='')return 'missing';
 if(value===true||value===false)return value?'enabled':'disabled';
 if(typeof value!=='string')return 'invalid';
 const flag=value.trim().toLowerCase();
 return flag==='true'?'enabled':flag==='false'?'disabled':flag===''?'missing':'invalid';
}
function keyStatus(value:unknown):KeyStatus{
 if(value===undefined||value===null||value==='')return 'missing_key';
 if(typeof value!=='string')return 'invalid_key';
 const key=value.trim();
 if(!key)return 'missing_key';
 if(key.startsWith('sk_live_'))return 'live_key_refused';
 return /^sk_test_[A-Za-z0-9]+$/.test(key)?'configured':'invalid_key';
}
export function testPaymentStatus(c:PaymentConfig){
 return flagStatus(c.PAYSTACK_ENABLED)==='enabled'?keyStatus(c.PAYSTACK_SECRET_KEY):'disabled' as const;
}
export const testPaymentsEnabled=(c:PaymentConfig)=>testPaymentStatus(c)==='configured';
// Only derived classifications leave the Worker. Never return the key, flag value,
// provider response body, headers, or exception details.
export function paymentConfiguration(c:PaymentConfig){
 const flag=flagStatus(c.PAYSTACK_ENABLED),key=keyStatus(c.PAYSTACK_SECRET_KEY);
 const enabled=testPaymentsEnabled(c);
 const flag_detail=({enabled:'Test payment flag enabled.',disabled:'PAYSTACK_ENABLED is false. Set it to true in the deployed Worker runtime to allow test checkout.',missing:'PAYSTACK_ENABLED is missing from the deployed Worker runtime. Add it as a Text variable set to true.',invalid:'PAYSTACK_ENABLED is not a supported boolean. Use the Text value true or false.'})[flag];
 const key_detail=({configured:'Test secret key format accepted; provider authorization not yet verified.',missing_key:'PAYSTACK_SECRET_KEY is missing or empty in the deployed Worker runtime. Add it as a Secret.',live_key_refused:'Live secret key refused. Replace it with a Paystack test secret key.',invalid_key:'PAYSTACK_SECRET_KEY has an invalid format. Use the test secret key, not the public key or a quoted value.'})[key];
 return {mode:'test' as const,enabled,flag,key,flag_detail,key_detail};
}
type ProviderCheck='not_checked'|'skipped'|'verified'|'authorization_rejected'|'rate_limited'|'provider_error'|'network_error'|'unexpected_response';
export async function checkTestProvider(c:PaymentConfig):Promise<ProviderCheck>{
 if(!testPaymentsEnabled(c))return 'skipped';
 try{
 // Read-only endpoint, no customer transaction details, no payment initialization.
 const r=await fetch('https://api.paystack.co/transaction/totals',{method:'GET',headers:{Authorization:'Bearer '+c.PAYSTACK_SECRET_KEY!.trim()},redirect:'manual',signal:AbortSignal.timeout(10000)});
 if(r.status===401||r.status===403){await r.body?.cancel();return 'authorization_rejected';}
 if(r.status===429){await r.body?.cancel();return 'rate_limited';}
 if(r.status>=300&&r.status<400){await r.body?.cancel();return 'unexpected_response';}
 if(!r.ok){await r.body?.cancel();return 'provider_error';}
 const d:unknown=await r.json().catch(()=>null);
 return !!d&&typeof d==='object'&&'status' in d&&d.status===true&&'data' in d&&!!d.data&&typeof d.data==='object'?'verified':'unexpected_response';
 }catch{return 'network_error';}
}
export async function paymentDiagnostics(req:Request,db:AuthDB,c:PaymentConfig,actor:string){
 const config=paymentConfiguration(c);
 if(req.method==='GET')return json({...config,provider:'not_checked',checked_at:new Date().toISOString()});
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Origin not allowed'},403);
 if(!await rate(db,'paystack:diagnostic:'+actor,5))return json({error:'Too many diagnostic requests. Retry later.'},429);
 const provider=await checkTestProvider(c);
 return json({...config,provider,checked_at:new Date().toISOString()});
}
type Tx={reference:string;quote_id:string;amount_pesewas:number;status:string;authorization_url:string|null;provider_id:string|null;customer_id:string;expires_at:number};
async function provider(c:PaymentConfig,path:string,payload?:unknown){
 if(!testPaymentsEnabled(c))throw Error('Test payment configuration unavailable');
 const r=await fetch('https://api.paystack.co'+path,{method:payload?'POST':'GET',headers:{Authorization:'Bearer '+c.PAYSTACK_SECRET_KEY?.trim(),'Content-Type':'application/json'},...(payload?{body:JSON.stringify(payload)}:{}),redirect:'manual',signal:AbortSignal.timeout(20000)});
 if(r.status>=300&&r.status<400)throw Error('Paystack redirect refused');
 const d=await r.json() as {status?:boolean;data?:any};if(!r.ok||d.status!==true||!d.data)throw Error('Paystack request could not be confirmed');return d.data;
}
const txQuery='SELECT t.*,q.customer_id,q.expires_at FROM payment_transactions t JOIN payment_quotes q ON q.id=t.quote_id';
export function matchesPayment(data:any,tx:Pick<Tx,'reference'|'amount_pesewas'>){
 return data?.status==='success'&&data.reference===tx.reference&&data.amount===tx.amount_pesewas&&data.currency==='GHS'&&data.domain==='test'&&Number.isSafeInteger(data.id)&&data.id>0;
}
async function reconcile(db:AuthDB,c:PaymentConfig,tx:Tx){
 const data=await provider(c,'/transaction/verify/'+encodeURIComponent(tx.reference));
 if(data.status!=='success')return tx.status==='paid'?'review_required':tx.status;
 if(!matchesPayment(data,tx)){await db.prepare("UPDATE payment_transactions SET status='review_required' WHERE reference=? AND status<>'paid'").bind(tx.reference).run();return 'review_required';}
 await db.prepare("UPDATE payment_transactions SET status='paid',provider_id=?,verified_at=CURRENT_TIMESTAMP WHERE reference=? AND status<>'paid'").bind(String(data.id),tx.reference).run();const order=await db.prepare('SELECT id FROM test_orders WHERE payment_reference=?').bind(tx.reference).first();return order?'paid':'review_required';
}
export async function paymentAdmin(req:Request,db:AuthDB,c:PaymentConfig,actor:string){
 if(req.method==='GET'){
 const rows=await db.prepare("SELECT p.id,p.customer_id,p.estimated_total_pesewas,p.expires_at,p.status,p.snapshot_json,q.id AS quote_id,q.amount_pesewas,q.review_note,t.reference,CASE WHEN t.status='paid' AND NOT EXISTS(SELECT 1 FROM test_orders WHERE payment_reference=t.reference) THEN 'review_required' ELSE t.status END AS payment_status,(SELECT id FROM test_orders WHERE payment_reference=t.reference) AS order_id FROM checkout_preparations p LEFT JOIN payment_quotes q ON q.checkout_id=p.id LEFT JOIN payment_transactions t ON t.quote_id=q.id ORDER BY p.created_at DESC,p.id LIMIT 50").all();
 return json({data:rows.results,enabled:testPaymentsEnabled(c),mode:'test'});
 }
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Origin not allowed'},403);
 const d=await body(req,8192);if(!d||!valid(d.checkout_id)||d.confirm!==true||!Number.isSafeInteger(d.amount_pesewas)||d.amount_pesewas<1||d.amount_pesewas>100000000000||typeof d.review_note!=='string'||d.review_note.trim().length<20||d.review_note.length>2000)return json({error:'Review stock, final charges and enter a documented approved total'},400);
 const draft=await db.prepare("SELECT id,customer_id,snapshot_json FROM checkout_preparations WHERE id=? AND status='draft' AND expires_at>?").bind(d.checkout_id,now()).first<{id:string;customer_id:string;snapshot_json:string}>();
 if(!draft)return json({error:'Draft expired or cancelled'},409);
 const snapshot=JSON.parse(draft.snapshot_json);if(!Array.isArray(snapshot.items)||!snapshot.items.length||snapshot.items.some((x:any)=>x.unit_pesewas===null||!valid(x.offerId)))return json({error:'Unavailable products require a new checkout draft'},409);
 // Explicit merchant review is still required for unknown CJ stock and embedded charges.
 for(const item of snapshot.items){
 const offer=await db.prepare('SELECT o.price_pesewas,('+stockStatus+') AS stock_status,('+stockQuantity+') AS stock_quantity,o.source_region'+joins+' WHERE '+eligible+' AND o.id=? AND p.slug=?').bind(item.offerId,item.slug).first<{price_pesewas:number;stock_status:string;stock_quantity:number|null}>();
 if(!offer||offer.price_pesewas!==item.unit_pesewas||offer.stock_status!=='in_stock'||offer.stock_quantity===null||(offer.stock_quantity!==null&&offer.stock_quantity<item.quantity))return json({error:'Offer changed; customer must prepare a new draft'},409);
 }
 const id=crypto.randomUUID();
 const saved=await db.prepare("INSERT INTO payment_quotes(id,checkout_id,customer_id,amount_pesewas,review_note,approved_by,expires_at) SELECT ?,id,customer_id,?,?,?,MIN(expires_at,?) FROM checkout_preparations WHERE id=? AND status='draft' AND expires_at>? ON CONFLICT(checkout_id) DO NOTHING RETURNING id").bind(id,d.amount_pesewas,d.review_note.trim(),actor,now()+3600,draft.id,now()).first();
 return saved?json({id,mode:'test'}):json({error:'Quote already issued or draft expired'},409);
}
export async function paymentCustomer(req:Request,db:AuthDB,c:PaymentConfig,user:{id:string;email:string}){
 if(req.method==='GET'){
 const rows=await db.prepare("SELECT q.id,q.checkout_id,q.amount_pesewas,q.review_note,q.expires_at,p.status AS draft_status,t.reference,CASE WHEN t.status='paid' AND NOT EXISTS(SELECT 1 FROM test_orders WHERE payment_reference=t.reference) THEN 'review_required' ELSE t.status END AS payment_status,(SELECT id FROM test_orders WHERE payment_reference=t.reference) AS order_id FROM payment_quotes q JOIN checkout_preparations p ON p.id=q.checkout_id LEFT JOIN payment_transactions t ON t.quote_id=q.id WHERE q.customer_id=? ORDER BY q.created_at DESC LIMIT 25").bind(user.id).all();return json({data:rows.results,enabled:testPaymentsEnabled(c),mode:'test'});
 }
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Origin not allowed'},403);
 if(!testPaymentsEnabled(c))return json({error:'Test payments not enabled'},503);
 if(!await rate(db,'paystack:'+user.id,15))return json({error:'Too many payment requests'},429);
 const d=await body(req,4096);if(!d)return json({error:'Invalid request'},400);
 if(d.action==='verify'&&valid(d.reference)){
 const tx=await db.prepare(txQuery+' WHERE t.reference=? AND q.customer_id=?').bind(d.reference,user.id).first<Tx>();if(!tx)return json({error:'Transaction not found'},404);
 try{return json({status:await reconcile(db,c,tx)});}catch{return json({error:'Verification unavailable; retry later'},502);}
 }
 if(d.action!=='initialize'||!valid(d.quote_id)||d.confirm!==true)return json({error:'Confirm the approved test payment amount'},400);
 const quote=await db.prepare("SELECT q.id,q.amount_pesewas,p.snapshot_json,EXISTS(SELECT 1 FROM standard_checkout_quotes s WHERE s.quote_id=q.id) AS standard FROM payment_quotes q JOIN checkout_preparations p ON p.id=q.checkout_id WHERE q.id=? AND q.customer_id=? AND q.expires_at>? AND p.status='draft'").bind(d.quote_id,user.id,now()).first<{id:string;amount_pesewas:number;snapshot_json:string;standard:number}>();
 if(!quote||d.amount_pesewas!==quote.amount_pesewas)return json({error:'Quote changed or expired'},409);
 const snap=JSON.parse(quote.snapshot_json);
 if(quote.standard){const a=await db.prepare('SELECT revision FROM customer_addresses WHERE id=? AND user_id=?').bind(snap.address.id,user.id).first<{revision:number}>();const d=await db.prepare('SELECT revision,fee_pesewas FROM gh_delivery_options WHERE id=? AND active=1').bind(snap.delivery.id).first<{revision:number;fee_pesewas:number}>();if(!a||a.revision!==snap.address.revision||!d||d.revision!==snap.delivery.revision||d.fee_pesewas!==snap.delivery.fee_pesewas)return json({error:'Address or delivery changed; start a new checkout'},409);}

 for(const item of snap.items){const o=await db.prepare('SELECT o.price_pesewas,('+stockStatus+') AS stock_status,('+stockQuantity+') AS stock_quantity,o.source_region'+joins+' WHERE '+eligible+' AND o.id=? AND p.slug=?').bind(item.offerId,item.slug).first<{price_pesewas:number;stock_status:string;stock_quantity:number|null;source_region:string}>();if(!o||o.price_pesewas!==item.unit_pesewas||o.stock_status==='out_of_stock'||o.stock_quantity===0||(o.stock_quantity!==null&&o.stock_quantity<item.quantity)||(!(quote.standard&&snap.checkout_version===2)&&(o.stock_status!=='in_stock'||o.stock_quantity===null||(quote.standard&&o.source_region!=='local')))||!['in_stock','unknown','on_request'].includes(o.stock_status))return json({error:'Catalogue changed; request a new quote'},409);}
 const ref='dsgh-'+crypto.randomUUID();
 let inserted;try{inserted=await db.prepare("INSERT INTO payment_transactions(reference,quote_id,amount_pesewas,mode,status) SELECT ?,q.id,q.amount_pesewas,'test','initializing' FROM payment_quotes q JOIN checkout_preparations p ON p.id=q.checkout_id WHERE q.id=? AND q.expires_at>? AND p.status='draft' ON CONFLICT(quote_id) DO NOTHING RETURNING reference").bind(ref,quote.id,now()).first();}catch{return json({error:'Stock hold unavailable or checkout changed. Refresh your checkout before trying again.'},409);}
 if(!inserted){const old=await db.prepare('SELECT reference,status,authorization_url FROM payment_transactions WHERE quote_id=?').bind(quote.id).first<{reference:string;status:string;authorization_url:string|null}>();return old?.status==='pending'&&old.authorization_url?json(old):json({error:'Transaction already created; verify existing reference or contact support',reference:old?.reference},409);}
 try{
 const result=await provider(c,'/transaction/initialize',{email:user.email,amount:quote.amount_pesewas,currency:'GHS',reference:ref,channels:['card','mobile_money'],callback_url:'https://dropshipgh.com/checkout'});
 const u=new URL(result.authorization_url);if(result.reference!==ref||u.origin!=='https://checkout.paystack.com')throw Error('Unexpected payment URL');
 await db.prepare("UPDATE payment_transactions SET status='pending',authorization_url=? WHERE reference=? AND status='initializing'").bind(u.href,ref).run();return json({reference:ref,authorization_url:u.href,status:'pending'});
 }catch{return json({error:'Initialization uncertain; verify existing reference before retrying',reference:ref},502);}
}
export async function paystackWebhook(req:Request,db:AuthDB,c:PaymentConfig){
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 if(!testPaymentsEnabled(c))return json({error:'Test payment service disabled'},503);
 const signature=req.headers.get('x-paystack-signature')||'';
 if(!/^[a-f0-9]{128}$/i.test(signature))return json({error:'Invalid signature'},401);
 const reader=req.body?.getReader();if(!reader)return json({error:'Missing body'},400);
 const chunks:Uint8Array[]=[];let length=0;while(true){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>65536){await reader.cancel();return json({error:'Body too large'},413);}chunks.push(value);}
 const raw=new Uint8Array(length);let offset=0;for(const chunk of chunks){raw.set(chunk,offset);offset+=chunk.length;}
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(c.PAYSTACK_SECRET_KEY!.trim()),{name:'HMAC',hash:'SHA-512'},false,['verify']);
 const sig=Uint8Array.from(signature.match(/../g)!,x=>parseInt(x,16));
 if(!await crypto.subtle.verify('HMAC',key,sig,raw))return json({error:'Invalid signature'},401);
 let event:any;try{event=JSON.parse(new TextDecoder().decode(raw));}catch{return json({error:'Invalid event'},400);}
 if(event.event!=='charge.success'||!valid(event.data?.reference))return json({ok:true});
 const tx=await db.prepare(txQuery+' WHERE t.reference=?').bind(event.data.reference).first<Tx>();if(!tx)return json({ok:true});
 try{await reconcile(db,c,tx);return json({ok:true});}catch{return json({error:'Verification temporarily unavailable'},503);}
}

export async function recordTestOrder(db:AuthDB,reference:string){
 await db.prepare("UPDATE payment_transactions SET status=status WHERE reference=? AND status='paid' AND mode='test'").bind(reference).run();
}
