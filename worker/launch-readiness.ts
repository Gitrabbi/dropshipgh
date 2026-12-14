import {type AuthDB} from './auth';
import {testPaymentsEnabled,testPaymentStatus,type PaymentConfig} from './paystack';
import {emailStatus,type EmailConfig} from './transactional-email';
type Check={id:string;label:string;status:'pass'|'blocker'|'manual';detail:string};
export async function launchReadiness(req:Request,db:AuthDB,config:PaymentConfig&EmailConfig){
 if(req.method!=='GET')return new Response(JSON.stringify({error:'Method not allowed'}),{status:405,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
 const checks:Check[]=[];
 async function probe(id:string,label:string,sql:string,detail:string){try{const r=await db.prepare(sql).first<{n:number}>();checks.push({id,label,status:r?.n===0?'pass':'blocker',detail:r?.n===0?'Check passed':detail+' ('+(r?.n??'unknown')+')'});}catch{checks.push({id,label,status:'blocker',detail:'Database check unavailable; verify schema and deployment'});}}
 await probe('schema','Required schema objects',"SELECT 14-count(*) AS n FROM sqlite_master WHERE name IN ('auth_credentials','admin_setup_lock','supplier_offers','cj_supplier_sync','checkout_preparations','payment_transactions','test_orders','marketplace_test_holds','marketplace_test_settlement_reconciliation','reseller_procurement_current','together_test_distribution','business_test_inventory_register','business_test_resale_summary','test_payment_order_readiness')",'Missing required objects');
 await probe('admin','Verified active administrator',"SELECT CASE WHEN EXISTS(SELECT 1 FROM user_roles r JOIN user_profiles u ON u.id=r.user_id JOIN auth_credentials a ON a.user_id=u.id WHERE r.role_id='admin' AND u.status='active' AND a.email_verified_at IS NOT NULL) THEN 0 ELSE 1 END AS n",'No verified administrator');
 await probe('payments','Unresolved verified test payments',"SELECT count(*) AS n FROM payment_transactions t WHERE t.status='paid' AND NOT EXISTS(SELECT 1 FROM test_orders o WHERE o.payment_reference=t.reference)",'Verified test payments without order');
 await probe('orders','Test order evidence consistency',"SELECT count(*) AS n FROM test_orders o LEFT JOIN payment_transactions t ON t.reference=o.payment_reference LEFT JOIN payment_quotes q ON q.id=t.quote_id WHERE t.reference IS NULL OR t.status<>'paid' OR t.mode<>'test' OR t.provider_id IS NULL OR t.verified_at IS NULL OR t.amount_pesewas<>o.amount_pesewas OR q.customer_id<>o.customer_id OR q.checkout_id<>o.checkout_id",'Inconsistent test orders');
 await probe('holds','Active hold coverage',"SELECT count(*) AS n FROM (SELECT h.offer_id,sum(h.quantity) AS units FROM marketplace_active_test_holds h GROUP BY h.offer_id) h JOIN supplier_offers o ON o.id=h.offer_id WHERE o.stock_quantity IS NULL OR o.stock_quantity<h.units OR o.stock_status<>'in_stock'",'Offers with insufficient stock for test holds');
 const email=emailStatus(config);
 checks.push({id:'email',label:'Transactional email configuration',status:email.configured?'manual':'blocker',detail:email.configured?'Configured; verify real delivery and password recovery manually':'Email provider configuration incomplete'});
 checks.push({id:'test_paystack',label:'Paystack test configuration',status:testPaymentsEnabled(config)?'pass':'blocker',detail:({configured:'Test key and flag configured; provider connectivity not verified',disabled:'Set PAYSTACK_ENABLED to true in the deployed Worker runtime.',missing_key:'Set the PAYSTACK_SECRET_KEY runtime secret to your Paystack test secret key.',invalid_key:'PAYSTACK_SECRET_KEY is not a valid test secret key; use the sk_test_ key, not a public key.',live_key_refused:'Live Paystack key refused. Use a test secret key.'})[testPaymentStatus(config)]});
 for(const [id,label,detail] of [
 ['live_inventory','Live inventory and payment lifecycle','Physical stock deduction, reservation expiry and late-payment resolution remain unimplemented for live commerce.'],
 ['refunds','Refunds and chargebacks','Provider-backed refund, dispute and financial reconciliation workflows are not implemented.'],
 ['procurement','Commercial sourcing payments','GH Reseller and GH Together remain non-binding or simulated; no production procurement payment flow.'],
 ['operations','Operational acceptance','Verify deployment, D1 backup and restore, migration history, mobile journeys, supplier and delivery processes, legal terms and support procedures.']
 ])checks.push({id,label,status:id==='operations'?'manual':'blocker',detail});
 return new Response(JSON.stringify({checks,generated_at:new Date().toISOString(),live_commerce_enabled:false,launch_ready:false}),{headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
}
