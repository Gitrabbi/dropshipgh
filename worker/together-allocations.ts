import {body,rate,type AuthDB} from './auth';
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function togetherAllocations(req:Request,db:AuthDB,actor:string,admin:boolean,enabled:boolean){
 if(!enabled)return json({error:'Group sourcing pilot is disabled'},503);
 const id=new URL(req.url).searchParams.get('campaign_id')||'';
 if(!id||id.length>100)return json({error:'Campaign required'},400);
 if(!admin&&!await db.prepare('SELECT 1 FROM together_commitments WHERE campaign_id=? AND user_id=? AND quantity>0').bind(id,actor).first())return json({error:'Campaign not found'},404);
 if(req.method==='GET'){
 const summary=await db.prepare('SELECT campaign_id,deadline,final_moq,round_status,allocated_units,allocated_pesewas,simulated_paid_units,simulated_paid_pesewas FROM together_payment_summary WHERE campaign_id=?').bind(id).first();
 const rows=await db.prepare('SELECT '+(admin?'user_id,':'')+'quantity,unit_pesewas,amount_pesewas,status,revision FROM together_allocations WHERE campaign_id=?'+(admin?'':' AND user_id=?')+' ORDER BY user_id LIMIT 100').bind(...(admin?[id]:[id,actor])).all();
 return json({summary,data:rows.results,mode:'simulation',payment_enabled:false});
 }
 if(!['POST','PATCH'].includes(req.method)||!admin&&req.method!=='PATCH')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Request origin not allowed'},403);
 if(!await rate(db,'together-allocations:'+actor,60))return json({error:'Too many requests'},429);
 const d=await body(req);if(!d||d.confirm_test!==true)return json({error:'Confirm simulation only'},400);
 try{
 if(req.method==='POST'){
 if(!Number.isSafeInteger(d.deadline)||d.deadline<=Math.floor(Date.now()/1000)||d.deadline>Math.floor(Date.now()/1000)+2592000)return json({error:'Select a future deadline within 30 days'},400);
 const row=await db.prepare('INSERT INTO together_payment_batches(campaign_id,deadline,actor_id) VALUES (?,?,?) RETURNING campaign_id').bind(id,d.deadline,actor).first();return json({data:row},201);
 }
 if(!Number.isSafeInteger(d.revision)||d.revision<1||d.status!==(admin?'simulated_paid':'declined')||admin&&(typeof d.user_id!=='string'||d.user_id.length>100))return json({error:'Invalid allocation action'},400);
 const row=await db.prepare('UPDATE together_allocations SET status=?,revision=revision+1,actor_id=? WHERE campaign_id=? AND user_id=? AND revision=? RETURNING status').bind(d.status,actor,id,admin?d.user_id:actor,d.revision).first();
 return row?json({data:row}):json({error:'Allocation changed; refresh'},409);
 }catch{return json({error:'Allocation unavailable, deadline closed or group requires review'},409);}
}
