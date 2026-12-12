import {body,rate,type AuthDB} from './auth';
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function testSettlements(req:Request,db:AuthDB,actor:string,admin:boolean){
 const vendor=new URL(req.url).searchParams.get('vendor_id')||'';
 if(!admin&&(!vendor||vendor.length>100||!await db.prepare('SELECT 1 FROM marketplace_vendor_eligible_members WHERE vendor_id=? AND user_id=?').bind(vendor,actor).first()))return json({error:'Store access unavailable'},404);
 if(req.method==='GET'){
 const scope=' FROM marketplace_test_settlement_reconciliation e JOIN marketplace_vendors v ON v.supplier_id=e.supplier_id ';
 const filter=admin?'':' WHERE v.id=? AND EXISTS(SELECT 1 FROM marketplace_vendor_eligible_members m WHERE m.vendor_id=v.id AND m.user_id=?)';
 const args=admin?[]:[vendor,actor];
 const rows=await db.prepare('SELECT e.*,v.store_name'+scope+filter+' ORDER BY e.created_at DESC,e.test_order_id LIMIT 100').bind(...args).all();
 const totals=await db.prepare("SELECT reconciliation_state AS state, sum(net_pesewas) AS amount_pesewas,count(*) AS count"+scope+filter+" GROUP BY reconciliation_state").bind(...args).all();
 return json({data:rows.results,totals:totals.results,mode:'test',payout_enabled:false});
 }
 if(req.method!==(admin?'PATCH':'POST'))return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Request origin not allowed'},403);
 if(!await rate(db,'test-settlements:'+actor,60))return json({error:'Too many requests'},429);
 const d=await body(req);
 if(!d||d.confirm_test!==true)return json({error:'Confirm simulation only'},400);
 try{
 if(admin){
 if(typeof d.id!=='string'||d.id.length>100||!Number.isSafeInteger(d.revision)||d.revision<1||!['approved','rejected','simulated_paid'].includes(d.status)||typeof d.note!=='string'||!d.note.trim()||d.note.length>500)return json({error:'Review decision and note required'},400);
 const row=await db.prepare("UPDATE marketplace_test_settlements SET status=?,revision=revision+1,reviewed_by=?,note=?,simulated_reference=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND revision=? RETURNING id,status,revision").bind(d.status,actor,d.note.trim(),d.status==='simulated_paid'?'SIM-'+crypto.randomUUID():null,d.id,d.revision).first();
 return row?json({data:row,mode:'test'}):json({error:'Request changed; refresh'},409);
 }
 if(typeof d.test_order_id!=='string'||d.test_order_id.length>150||!['local','international'].includes(d.source_region))return json({error:'Select eligible earnings record'},400);
 const row=await db.prepare("INSERT INTO marketplace_test_settlements(id,test_order_id,supplier_id,source_region,amount_pesewas,requested_by) SELECT ?,e.test_order_id,e.supplier_id,e.source_region,e.net_pesewas,? FROM marketplace_test_earnings_status e JOIN marketplace_vendor_eligible_members m ON m.supplier_id=e.supplier_id WHERE m.vendor_id=? AND m.user_id=? AND e.test_order_id=? AND e.source_region=? AND e.settlement_state='eligible_for_review' AND e.net_pesewas>0 RETURNING id,status").bind(crypto.randomUUID(),actor,vendor,actor,d.test_order_id,d.source_region).first();
 return row?json({data:row,mode:'test'},201):json({error:'Earnings not eligible'},409);
 }catch{return json({error:'Settlement unavailable or already recorded; refresh'},409);}
}
