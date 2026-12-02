import {body,type AuthDB} from './auth';
import {validateCosts,calculateCosts} from './truecost-math';
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
type Basis={candidate_revision:number;request_revision:number;quantity:number;unit_price_pesewas:number;status:string;request_status:string;supplier_status:string;budget_pesewas:number|null};
type Saved={candidate_revision:number;request_revision:number;quantity:number;unit_price_pesewas:number;inputs_json:string;totals_json:string;revision:number;updated_at:string};
export async function trueCost(req:Request,db:AuthDB,path:string,actor:string,enabled:boolean){
 if(!enabled)return json({error:'Sourcing requests are not enabled yet'},503);
 const m=path.match(/^\/api\/admin\/sourcing\/([a-zA-Z0-9_-]{1,100})\/candidates\/([a-zA-Z0-9_-]{1,100})\/truecost$/);
 if(!m)return json({error:'Not found'},404);
 const [,requestId,id]=m;
 const basis=await db.prepare('SELECT c.revision AS candidate_revision,r.revision AS request_revision,r.quantity,c.unit_price_pesewas,c.status,r.status AS request_status,s.verification_status AS supplier_status,r.budget_pesewas FROM sourcing_candidates c JOIN sourcing_requests r ON r.id=c.request_id JOIN suppliers s ON s.id=c.supplier_id WHERE c.id=? AND r.id=?').bind(id,requestId).first<Basis>();
 if(!basis)return json({error:'Not found'},404);
 const saved=await db.prepare('SELECT candidate_revision,request_revision,quantity,unit_price_pesewas,inputs_json,totals_json,revision,updated_at FROM sourcing_cost_estimates WHERE candidate_id=?').bind(id).first<Saved>();
 const stale=!!saved&&(saved.candidate_revision!==basis.candidate_revision||saved.request_revision!==basis.request_revision||saved.quantity!==basis.quantity||saved.unit_price_pesewas!==basis.unit_price_pesewas);
 if(req.method==='GET')return json({basis,estimate:saved?{...saved,inputs:JSON.parse(saved.inputs_json),totals:JSON.parse(saved.totals_json),stale}:null});
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Request origin not allowed'},403);
 if(['closed','cancelled'].includes(basis.request_status)||basis.status==='rejected')return json({error:'Request or supplier option is closed'},409);
 const d=await body(req,8192);if(!d)return json({error:'Invalid request'},400);
 const inputs=validateCosts(d.inputs);if(!inputs)return json({error:'Enter all cost amounts, markup and documented estimate basis'},400);
 if(d.candidate_revision!==basis.candidate_revision||d.request_revision!==basis.request_revision||d.revision!==(saved?.revision??null))return json({error:'Estimate or supplier option changed. Refresh before saving.'},409);
 let totals;try{totals=calculateCosts(basis.quantity,basis.unit_price_pesewas,inputs);}catch(e){return json({error:e instanceof Error?e.message:'Invalid estimate'},400);}
 const gate="EXISTS(SELECT 1 FROM sourcing_candidates c JOIN sourcing_requests r ON r.id=c.request_id WHERE c.id=? AND r.id=? AND c.revision=? AND r.revision=? AND c.status<>'rejected' AND r.status NOT IN ('closed','cancelled'))";
 const args=[id,requestId,basis.candidate_revision,basis.request_revision];
 const values=[basis.candidate_revision,basis.request_revision,basis.quantity,basis.unit_price_pesewas,JSON.stringify(inputs),JSON.stringify(totals),actor];
 try{
 const row=saved?await db.prepare('UPDATE sourcing_cost_estimates SET candidate_revision=?,request_revision=?,quantity=?,unit_price_pesewas=?,inputs_json=?,totals_json=?,actor_id=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE candidate_id=? AND revision=? AND '+gate+' RETURNING revision').bind(...values,id,saved.revision,...args).first():await db.prepare('INSERT INTO sourcing_cost_estimates(candidate_id,candidate_revision,request_revision,quantity,unit_price_pesewas,inputs_json,totals_json,actor_id) SELECT ?,?,?,?,?,?,?,? WHERE '+gate+' ON CONFLICT(candidate_id) DO NOTHING RETURNING revision').bind(id,...values,...args).first();
 if(!row)return json({error:'Estimate changed. Refresh and retry.'},409);
 return json({totals,revision:row.revision},saved?200:201);
 }catch{console.warn('TRUECOST_WRITE_FAILED');return json({error:'Unable to save estimate'},503);}
}
