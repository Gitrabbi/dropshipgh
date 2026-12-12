import {body,rate,type AuthDB} from './auth';
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function testEarnings(req:Request,db:AuthDB,actor:string,admin:boolean){
 const vendor=new URL(req.url).searchParams.get('vendor_id')||'';
 const scope=' FROM marketplace_test_settlement_reconciliation e JOIN marketplace_vendors v ON v.supplier_id=e.supplier_id ';
 const filter=admin?'':' WHERE EXISTS(SELECT 1 FROM marketplace_vendor_eligible_members m WHERE m.vendor_id=v.id AND m.user_id=?) AND v.id=?';
 const args=admin?[]:[actor,vendor];
 if(!admin&&(!vendor||vendor.length>100||!await db.prepare('SELECT 1 FROM marketplace_vendor_eligible_members WHERE vendor_id=? AND user_id=?').bind(vendor,actor).first()))return json({error:'Store access unavailable'},404);
 if(req.method==='GET'){
 const policy=await db.prepare('SELECT revision,rate_bps,hold_days,created_at FROM marketplace_test_commission_policy ORDER BY revision DESC LIMIT 1').first();
 const rows=await db.prepare('SELECT e.*,v.store_name'+scope+filter+' ORDER BY e.created_at DESC,e.test_order_id LIMIT 100').bind(...args).all();
 const totals=await db.prepare("SELECT COALESCE(sum(CASE WHEN e.reconciliation_state<>'cancelled' THEN gross_pesewas ELSE 0 END),0) AS gross,COALESCE(sum(CASE WHEN e.reconciliation_state<>'cancelled' THEN commission_pesewas ELSE 0 END),0) AS commission,COALESCE(sum(CASE WHEN e.reconciliation_state IN ('pending','hold') THEN net_pesewas ELSE 0 END),0) AS pending,COALESCE(sum(CASE WHEN e.reconciliation_state='eligible_for_review' THEN net_pesewas ELSE 0 END),0) AS eligible,COALESCE(sum(CASE WHEN e.reconciliation_state='restricted' THEN net_pesewas ELSE 0 END),0) AS restricted,COALESCE(sum(CASE WHEN e.reconciliation_state IN ('requested','approved') THEN net_pesewas ELSE 0 END),0) AS requested,COALESCE(sum(CASE WHEN e.reconciliation_state='simulated_paid' THEN net_pesewas ELSE 0 END),0) AS simulated_paid,COALESCE(sum(CASE WHEN e.reconciliation_state='rejected' THEN net_pesewas ELSE 0 END),0) AS rejected"+scope+filter).bind(...args).first();
 return json({policy,data:rows.results,totals,mode:'test',payout_enabled:false});
 }
 if(!admin||req.method!=='POST')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Request origin not allowed'},403);
 if(!await rate(db,'test-policy:'+actor,20))return json({error:'Too many requests'},429);
 const d=await body(req);
 if(!d||d.confirm_test!==true||!Number.isSafeInteger(d.revision)||d.revision<1||!Number.isSafeInteger(d.rate_bps)||d.rate_bps<0||d.rate_bps>10000||!Number.isSafeInteger(d.hold_days)||d.hold_days<0||d.hold_days>90)return json({error:'Confirm valid test commission and hold policy'},400);
 try{await db.prepare('INSERT INTO marketplace_test_commission_policy(revision,rate_bps,hold_days,actor_id) VALUES (?,?,?,?)').bind(d.revision+1,d.rate_bps,d.hold_days,actor).run();return json({ok:true,mode:'test'},201);}catch{return json({error:'Policy changed or unavailable; refresh'},409);}
}
