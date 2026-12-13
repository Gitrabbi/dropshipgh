import {body,rate,type AuthDB} from './auth';
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const fields='c.id,c.title,c.description,c.unit_pesewas,c.moq,c.capacity,c.per_customer_limit,c.deadline,c.status,c.effective_status,c.joined_units,c.participants,c.revision';
export async function together(req:Request,db:AuthDB,actor:string|null,admin:boolean,enabled:boolean){
 if(!enabled)return json({error:'Group sourcing pilot is disabled'},503);
 if(req.method==='GET'){
 const extra=admin?',c.supplier_id,c.evidence':actor?',COALESCE(j.quantity,0) AS my_quantity,COALESCE(j.revision,0) AS my_revision':'';
 const join=actor&&!admin?' LEFT JOIN together_commitments j ON j.campaign_id=c.id AND j.user_id=?':'';
 const where=admin?'':actor?" WHERE c.status<>'draft' AND (c.status='open' OR j.user_id IS NOT NULL)":" WHERE c.status='open'";
 const rows=await db.prepare('SELECT '+fields+extra+' FROM together_campaign_summary c'+join+where+' ORDER BY c.created_at DESC,c.id LIMIT 100').bind(...(actor&&!admin?[actor]:[])).all();
 const suppliers=admin?(await db.prepare("SELECT id,name,country_code FROM suppliers WHERE verification_status='verified' ORDER BY name,id").all()).results:undefined;
 return json({data:rows.results,non_binding:true,...(admin?{suppliers}: {})});
 }
 if(!actor||!['POST','PATCH'].includes(req.method))return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Request origin not allowed'},403);
 if(!await rate(db,'together:'+actor,60))return json({error:'Too many requests'},429);
 const d=await body(req);if(!d||d.confirm!==true)return json({error:'Confirm non-binding group sourcing action'},400);
 const integer=(v:unknown,min:number,max:number)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
 const string=(v:unknown,max:number)=>typeof v==='string'&&v.trim().length>0&&v.trim().length<=max;
 try{
 if(admin&&req.method==='POST'){
 if(!string(d.supplier_id,100)||!string(d.title,120)||!string(d.description,2000)||!string(d.evidence,2000)||!integer(d.unit_pesewas,1,100000000)||!integer(d.moq,2,100000)||!integer(d.capacity,d.moq,100000)||!integer(d.per_customer_limit,1,d.capacity)||!integer(d.deadline,Math.floor(Date.now()/1000)+1,Math.floor(Date.now()/1000)+7776000))return json({error:'Check supplier, price, MOQ, capacity, deadline and evidence'},400);
 const supplier=await db.prepare("SELECT verification_status FROM suppliers WHERE id=?").bind(d.supplier_id).first<{verification_status:string}>();
 if(!supplier)return json({error:'Supplier not found. Select an existing supplier from the verified supplier list.'},400);
 if(supplier.verification_status!=='verified')return json({error:'Supplier must be verified before creating a group campaign.'},409);
 const row=await db.prepare('INSERT INTO together_campaigns(id,supplier_id,title,description,unit_pesewas,moq,capacity,per_customer_limit,deadline,evidence,actor_id) VALUES (?,?,?,?,?,?,?,?,?,?,?) RETURNING id,status').bind(crypto.randomUUID(),d.supplier_id,d.title.trim(),d.description.trim(),d.unit_pesewas,d.moq,d.capacity,d.per_customer_limit,d.deadline,d.evidence.trim(),actor).first();
 return json({data:row},201);
 }
 if(!string(d.id,100)||!integer(d.revision,0,1000000))return json({error:'Invalid campaign or revision'},400);
 if(admin){
 if(req.method!=='PATCH'||!['open','closed','cancelled'].includes(d.status))return json({error:'Invalid transition'},400);
 const row=await db.prepare('UPDATE together_campaigns SET status=?,revision=revision+1,actor_id=? WHERE id=? AND revision=? RETURNING id,status').bind(d.status,actor,d.id,d.revision).first();return row?json({data:row}):json({error:'Campaign changed; refresh'},409);
 }
 if(req.method!=='POST'||!integer(d.quantity,0,100000))return json({error:'Enter whole units'},400);
 const row=d.revision===0?await db.prepare('INSERT INTO together_commitments(campaign_id,user_id,quantity) VALUES (?,?,?) RETURNING quantity,revision').bind(d.id,actor,d.quantity).first():await db.prepare('UPDATE together_commitments SET quantity=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE campaign_id=? AND user_id=? AND revision=? RETURNING quantity,revision').bind(d.quantity,d.id,actor,d.revision).first();
 return row?json({data:row}):json({error:'Commitment changed; refresh'},409);
 }catch{if(admin&&req.method==='POST'){console.warn('TOGETHER_CAMPAIGN_CREATE_FAILED');return json({error:'Unable to save campaign draft. Check supplier verification and closing date, then retry.'},409);}return json({error:'Campaign unavailable, limit exceeded or record changed. Refresh and retry.'},409);}
}
