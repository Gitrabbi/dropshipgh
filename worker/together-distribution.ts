import {body,rate,type AuthDB} from './auth';
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function togetherDistribution(req:Request,db:AuthDB,actor:string,admin:boolean,enabled:boolean){
 if(!enabled)return json({error:'Group sourcing pilot is disabled'},503);
 const id=new URL(req.url).searchParams.get('campaign_id')||'';
 if(!id||id.length>100)return json({error:'Campaign required'},400);
 if(!admin&&!await db.prepare('SELECT 1 FROM together_commitments WHERE campaign_id=? AND user_id=? AND quantity>0').bind(id,actor).first())return json({error:'Campaign not found'},404);
 if(req.method==='GET'){
 const procurement=await db.prepare('SELECT campaign_id,quantity,status,revision,customer_update FROM together_test_procurement WHERE campaign_id=?').bind(id).first();
 const summary=await db.prepare('SELECT deadline,final_moq,round_status,simulated_paid_units FROM together_payment_summary WHERE campaign_id=?').bind(id).first();
 const rows=await db.prepare('SELECT '+(admin?'user_id,':'')+'quantity,status,revision FROM together_test_distribution WHERE campaign_id=?'+(admin?'':' AND user_id=?')+' ORDER BY user_id LIMIT 100').bind(...(admin?[id]:[id,actor])).all();
 const totals=await db.prepare('SELECT status,sum(quantity) AS quantity,count(*) AS participants FROM together_test_distribution WHERE campaign_id=? GROUP BY status').bind(id).all();
 return json({procurement,summary,data:rows.results,totals:totals.results,mode:'simulation'});
 }
 if(!admin||!['POST','PATCH'].includes(req.method))return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Request origin not allowed'},403);
 if(!await rate(db,'together-distribution:'+actor,60))return json({error:'Too many requests'},429);
 const d=await body(req);if(!d||d.confirm_test!==true)return json({error:'Confirm simulation only'},400);
 try{
 if(req.method==='POST'){
 const row=await db.prepare('INSERT INTO together_test_procurement(campaign_id,quantity,actor_id) SELECT campaign_id,simulated_paid_units,? FROM together_payment_summary WHERE campaign_id=? RETURNING status').bind(actor,id).first();
 return row?json({data:row},201):json({error:'Payment batch not found'},404);
 }
 if(!Number.isSafeInteger(d.revision)||d.revision<1)return json({error:'Invalid revision'},400);
 if(d.user_id!==undefined){
 if(typeof d.user_id!=='string'||d.user_id.length>100||!['ready_test','delivered_test'].includes(d.status))return json({error:'Invalid distribution action'},400);
 const row=await db.prepare('UPDATE together_test_distribution SET status=?,revision=revision+1,actor_id=? WHERE campaign_id=? AND user_id=? AND revision=? RETURNING status').bind(d.status,actor,id,d.user_id,d.revision).first();
 return row?json({data:row}):json({error:'Record changed; refresh'},409);
 }
 if(!['ordered_test','in_transit_test','received_test','cancelled'].includes(d.status)||typeof d.customer_update!=='string'||!d.customer_update.trim()||d.customer_update.length>1000)return json({error:'Enter a valid simulated status and customer update'},400);
 const row=await db.prepare('UPDATE together_test_procurement SET status=?,revision=revision+1,actor_id=?,customer_update=? WHERE campaign_id=? AND revision=? RETURNING status').bind(d.status,actor,d.customer_update.trim(),id,d.revision).first();
 return row?json({data:row}):json({error:'Record changed; refresh'},409);
 }catch{return json({error:'Test procurement unavailable: check payment deadline, MOQ, supplier eligibility or current status'},409);}
}
