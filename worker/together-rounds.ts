import {body,rate,type AuthDB} from './auth';
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function togetherRounds(req:Request,db:AuthDB,actor:string,admin:boolean,enabled:boolean){
 if(!enabled)return json({error:'Group sourcing pilot is disabled'},503);
 const campaign=new URL(req.url).searchParams.get('campaign_id')||'';
 if(!campaign||campaign.length>100)return json({error:'Campaign required'},400);
 if(!admin&&!await db.prepare('SELECT 1 FROM together_commitments WHERE campaign_id=? AND user_id=? AND quantity>0').bind(campaign,actor).first())return json({error:'Campaign not found'},404);
 if(req.method==='GET'){
 const row=await db.prepare('SELECT campaign_id,title,final_unit_pesewas,final_moq,supplier_capacity,deadline,terms,status,effective_status,revision,confirmed_units,confirmed_participants'+(admin?',evidence':'')+' FROM together_round_summary WHERE campaign_id=?').bind(campaign).first();
 const mine=admin?null:await db.prepare('SELECT j.quantity AS interest_quantity,COALESCE(c.quantity,0) AS quantity,COALESCE(c.revision,0) AS revision FROM together_commitments j LEFT JOIN together_confirmations c ON c.campaign_id=j.campaign_id AND c.user_id=j.user_id WHERE j.campaign_id=? AND j.user_id=?').bind(campaign,actor).first();
 return json({data:row,mine,non_binding:true});
 }
 if(!['POST','PATCH'].includes(req.method)||!admin&&req.method!=='POST')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Request origin not allowed'},403);
 if(!await rate(db,'together-rounds:'+actor,60))return json({error:'Too many requests'},429);
 const d=await body(req);if(!d||d.confirm!==true)return json({error:'Confirm non-binding action'},400);
 const integer=(v:unknown,min:number,max:number)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
 const str=(v:unknown)=>typeof v==='string'&&v.trim().length>0&&v.trim().length<=2000;
 try{
 if(admin&&req.method==='POST'){
 if(!integer(d.final_unit_pesewas,1,100000000)||!integer(d.final_moq,2,100000)||!integer(d.supplier_capacity,d.final_moq,100000)||!integer(d.deadline,Math.floor(Date.now()/1000)+1,Math.floor(Date.now()/1000)+2592000)||!str(d.terms)||!str(d.evidence))return json({error:'Check final price, MOQ, capacity, deadline and reviewed evidence'},400);
 const row=await db.prepare('INSERT INTO together_rounds(campaign_id,final_unit_pesewas,final_moq,supplier_capacity,deadline,terms,evidence,actor_id) VALUES (?,?,?,?,?,?,?,?) RETURNING campaign_id,status').bind(campaign,d.final_unit_pesewas,d.final_moq,d.supplier_capacity,d.deadline,d.terms.trim(),d.evidence.trim(),actor).first();
 return json({data:row},201);
 }
 if(admin){
 if(!integer(d.revision,1,1000000)||!['qualified','failed','cancelled'].includes(d.status))return json({error:'Invalid outcome'},400);
 const row=await db.prepare('UPDATE together_rounds SET status=?,revision=revision+1,actor_id=? WHERE campaign_id=? AND revision=? RETURNING status').bind(d.status,actor,campaign,d.revision).first();return row?json({data:row}):json({error:'Round changed; refresh'},409);
 }
 if(!integer(d.revision,0,1000000)||!integer(d.quantity,0,100000))return json({error:'Invalid quantity or revision'},400);
 const row=d.revision===0?await db.prepare('INSERT INTO together_confirmations(campaign_id,user_id,quantity) VALUES (?,?,?) RETURNING quantity,revision').bind(campaign,actor,d.quantity).first():await db.prepare('UPDATE together_confirmations SET quantity=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE campaign_id=? AND user_id=? AND revision=? RETURNING quantity,revision').bind(d.quantity,campaign,actor,d.revision).first();
 return row?json({data:row}):json({error:'Confirmation changed; refresh'},409);
 }catch{return json({error:'Confirmation unavailable or requirements not met. Refresh and review.'},409);}
}
