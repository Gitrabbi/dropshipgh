import {body,rate,type AuthDB} from './auth';
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function resellerProcurement(req:Request,db:AuthDB,path:string,actor:string,admin:boolean,enabled:boolean){
 if(!enabled)return json({error:'Sourcing is disabled'},503);
 const m=path.match(/^\/api\/(account|admin)\/reseller-procurement\/([a-zA-Z0-9_-]{1,100})$/);
 if(!m)return json({error:'Not found'},404);
 const quote=m[2];
 const q=await db.prepare("SELECT q.id,q.status,q.total_pesewas,q.quantity,q.product_name,q.expires_at,EXISTS(SELECT 1 FROM reseller_procurement_ready v WHERE v.quote_id=q.id) AS ready FROM reseller_quotations q JOIN sourcing_requests r ON r.id=q.request_id WHERE q.id=?"+(admin?'':' AND r.requester_id=?')).bind(...(admin?[quote]:[quote,actor])).first();
 if(!q)return json({error:'Quotation not found'},404);
 if(req.method==='GET'){
 const row=await db.prepare('SELECT id,quote_id,status,effective_status,revision,customer_update,created_at,updated_at'+(admin?',review_evidence':'')+' FROM reseller_procurement_current WHERE quote_id=?').bind(quote).first();
 return json({data:row,quote:q,payment_enabled:false});
 }
 if(!['POST','PATCH'].includes(req.method)||admin&&req.method==='POST')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Request origin not allowed'},403);
 if(!await rate(db,'reseller-procurement:'+actor,60))return json({error:'Too many requests'},429);
 const d=await body(req);if(!d||d.confirm!==true)return json({error:'Confirm non-binding preparation'},400);
 try{
 if(req.method==='POST'){
 const row=await db.prepare('INSERT INTO reseller_procurement_cases(id,quote_id,actor_id) VALUES (?,?,?) RETURNING id,status').bind(crypto.randomUUID(),quote,actor).first();return json({data:row},201);
 }
 if(!Number.isSafeInteger(d.revision)||! (admin?['supplier_reconfirmed','payment_preparation','cancelled']:['cancelled']).includes(d.status))return json({error:'Invalid transition'},400);
 const note=admin?d.customer_update:'Customer cancelled preparation.',evidence=admin?d.review_evidence:'';
 if(typeof note!=='string'||note.length>1000||!note.trim()||typeof evidence!=='string'||evidence.length>2000)return json({error:'Provide review details'},400);
 const row=await db.prepare("UPDATE reseller_procurement_cases SET status=?,revision=revision+1,actor_id=?,customer_update=?,review_evidence=CASE WHEN ?=1 THEN ? ELSE review_evidence END,updated_at=CURRENT_TIMESTAMP WHERE quote_id=? AND revision=? RETURNING id,status").bind(d.status,actor,note.trim(),+admin,evidence.trim(),quote,d.revision).first();
 return row?json({data:row}):json({error:'Record changed; refresh'},409);
 }catch{return json({error:'Preparation unavailable, already created, or quotation needs fresh review'},409);}
}
