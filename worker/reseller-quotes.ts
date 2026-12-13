import {body,rate,type AuthDB} from './auth';
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function resellerQuotes(req:Request,db:AuthDB,path:string,actor:string,admin:boolean,enabled:boolean){
 if(!enabled)return json({error:'Sourcing is disabled'},503);
 const match=path.match(/^\/api\/(account|admin)\/reseller-quotes\/([a-zA-Z0-9_-]{1,100})$/);
 if(!match)return json({error:'Not found'},404);
 const id=match[2];
 const parent=await db.prepare("SELECT id FROM sourcing_requests WHERE id=? AND request_kind='bulk_reseller'"+(admin?'':' AND requester_id=?')).bind(...(admin?[id]:[id,actor])).first();
 if(!parent)return json({error:'Request not found'},404);
 if(req.method==='GET'){
 const rows=await db.prepare("SELECT id,product_name,quantity,dispatch_country,delivery_min_days,delivery_max_days,total_pesewas,customer_tax_pesewas,customer_note,expires_at,effective_status,status,revision,created_at FROM reseller_quote_current WHERE request_id=? ORDER BY created_at DESC,id LIMIT 50").bind(id).all();
 const options=admin?(await db.prepare("SELECT c.id,c.product_name,c.revision AS candidate_revision,r.revision AS request_revision,e.revision AS estimate_revision,json_extract(e.totals_json,'$.selling_pesewas') AS total_pesewas FROM sourcing_candidates c JOIN sourcing_requests r ON r.id=c.request_id JOIN sourcing_cost_estimates e ON e.candidate_id=c.id JOIN suppliers s ON s.id=c.supplier_id WHERE r.id=? AND r.status='sourcing' AND c.status='selected' AND s.verification_status='verified' AND e.candidate_revision=c.revision AND e.request_revision=r.revision").bind(id).all()).results:[];
 return json({data:rows.results,options});
 }
 if(!['POST','PATCH'].includes(req.method)||(!admin&&req.method==='POST'))return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Request origin not allowed'},403);
 if(!await rate(db,'reseller-quotes:'+actor,60))return json({error:'Too many requests'},429);
 const d=await body(req);if(!d||d.confirm!==true)return json({error:'Confirm non-binding quotation action'},400);
 try{
 if(req.method==='POST'){
 if(typeof d.candidate_id!=='string'||!Number.isSafeInteger(d.candidate_revision)||!Number.isSafeInteger(d.request_revision)||!Number.isSafeInteger(d.estimate_revision)||!Number.isInteger(d.valid_days)||d.valid_days<1||d.valid_days>30||typeof d.customer_note!=='string'||!d.customer_note.trim()||d.customer_note.length>2000)return json({error:'Select reviewed estimate and enter validity and customer terms'},400);
 const row=await db.prepare("INSERT INTO reseller_quotations(id,request_id,candidate_id,candidate_revision,request_revision,estimate_revision,quantity,product_name,dispatch_country,delivery_min_days,delivery_max_days,total_pesewas,customer_tax_pesewas,customer_note,issued_by,expires_at) SELECT ?,r.id,c.id,c.revision,r.revision,e.revision,r.quantity,c.product_name,c.dispatch_country,c.delivery_min_days,c.delivery_max_days,json_extract(e.totals_json,'$.selling_pesewas'),json_extract(e.totals_json,'$.customer_tax_pesewas'),?,?,unixepoch()+? FROM sourcing_requests r JOIN sourcing_candidates c ON c.request_id=r.id JOIN sourcing_cost_estimates e ON e.candidate_id=c.id WHERE r.id=? AND c.id=? AND c.revision=? AND r.revision=? AND e.revision=? RETURNING id").bind(crypto.randomUUID(),d.customer_note.trim(),actor,d.valid_days*86400,id,d.candidate_id,d.candidate_revision,d.request_revision,d.estimate_revision).first();
 return row?json({data:row},201):json({error:'Estimate changed; refresh'},409);
 }
 if(typeof d.id!=='string'||!Number.isSafeInteger(d.revision)||!(admin?['withdrawn']:['accepted','declined']).includes(d.status))return json({error:'Invalid quotation decision'},400);
 const row=await db.prepare("UPDATE reseller_quotations SET status=?,revision=revision+1,decision_by=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND request_id=? AND revision=? RETURNING id,status").bind(d.status,actor,d.id,id,d.revision).first();
 return row?json({data:row}):json({error:'Quotation changed; refresh'},409);
 }catch{return json({error:'Quotation unavailable, stale, or another quotation is already open. Review the supplier and estimate.'},409);}
}
