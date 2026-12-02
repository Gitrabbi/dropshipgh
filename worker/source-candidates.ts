import {body,type AuthDB} from './auth';
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const str=(v:unknown,max:number)=>typeof v==='string'&&v.trim().length<=max?v.trim():null;
const int=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const statuses=['research','shortlisted','rejected','selected'];
export async function sourceCandidates(req:Request,db:AuthDB,path:string,actor:string,enabled:boolean){
 if(!enabled)return json({error:'Sourcing requests are not enabled yet'},503);
 const m=path.match(/^\/api\/admin\/sourcing\/([a-zA-Z0-9_-]{1,100})\/candidates(?:\/([a-zA-Z0-9_-]{1,100}))?$/);
 if(!m)return json({error:'Not found'},404);
 const [,requestId,id]=m;
 const parent=await db.prepare('SELECT quantity,status,budget_pesewas,source_preference FROM sourcing_requests WHERE id=?').bind(requestId).first<{quantity:number;status:string;budget_pesewas:number|null;source_preference:string}>();
 if(!parent)return json({error:'Not found'},404);
 if(req.method==='GET'&&!id){
 const rows=await db.prepare("SELECT c.*,s.name AS supplier_name,s.verification_status AS supplier_status,CASE WHEN c.dispatch_country='GH' THEN 'local' ELSE 'international' END AS source_region FROM sourcing_candidates c JOIN suppliers s ON s.id=c.supplier_id WHERE c.request_id=? ORDER BY CASE c.status WHEN 'selected' THEN 0 WHEN 'shortlisted' THEN 1 WHEN 'research' THEN 2 ELSE 3 END,c.created_at,c.id LIMIT 101").bind(requestId).all();
 return json({data:rows.results.slice(0,100),request:parent,limit_reached:rows.results.length>=100});
 }
 if(req.method!=='POST'&&req.method!=='PATCH')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Request origin not allowed'},403);
 if(['closed','cancelled'].includes(parent.status))return json({error:'Request is closed'},409);
 const create=req.method==='POST';if(create===!!id)return json({error:'Invalid resource path'},400);
 const d=await body(req,16384);if(!d)return json({error:'Invalid request'},400);
 const old=create?null:await db.prepare('SELECT revision,supplier_id FROM sourcing_candidates WHERE id=? AND request_id=?').bind(id,requestId).first<{revision:number;supplier_id:string}>();
 if(!create&&!old)return json({error:'Not found'},404);
 if(old&&d.revision!==old.revision)return json({error:'Option changed; refresh before editing'},409);
 const supplier=str(d.supplier_id,100),product=str(d.product_name,120),country=d.dispatch_country,price=d.unit_price_pesewas,minimum=d.minimum_quantity,available=d.available_quantity??null,min=d.delivery_min_days??null,max=d.delivery_max_days??null,notes=str(d.notes??'',2000),evidence=str(d.evidence??'',2000),status=d.status??'research';
 let url:string|null=null;const raw=d.reference_url??'';
 if(typeof raw!=='string'||raw.length>2048)return json({error:'Invalid reference link'},400);
 if(raw.trim()){try{const u=new URL(raw.trim());if(u.protocol!=='https:'||u.username||u.password||u.href.length>2048)throw Error();url=u.href;}catch{return json({error:'Use a valid HTTPS reference link'},400);}}
 if(!supplier||!product||typeof country!=='string'||!/^[A-Z]{2}$/.test(country)||!int(price,0,100000000000)||!int(minimum,1,100000)||(available!==null&&!int(available,0,100000000))||!((min===null&&max===null)||(int(min,0,3650)&&int(max,min,3650)))||notes===null||evidence===null||!statuses.includes(status))return json({error:'Check supplier, product, price, quantities, delivery and status'},400);
 if(old&&old.supplier_id!==supplier)return json({error:'Supplier cannot be changed; create another option'},400);
 const s=await db.prepare('SELECT verification_status FROM suppliers WHERE id=?').bind(supplier).first<{verification_status:string}>();
 if(!s)return json({error:'Supplier not found'},400);
 if(status==='selected'&&(s.verification_status!=='verified'||!evidence||d.confirm_review!==true||minimum>parent.quantity||available===null||available<parent.quantity||min===null||max===null))return json({error:'Selection requires verified supplier, documented review, sufficient confirmed quantity and delivery range'},400);
 const key=id||crypto.randomUUID(),values=[product,url,country,price,minimum,available,min,max,notes,evidence,status,actor] as (string|number|null)[];
 const gate="EXISTS(SELECT 1 FROM sourcing_requests WHERE id=? AND status NOT IN ('closed','cancelled')) AND (?<>'selected' OR EXISTS(SELECT 1 FROM suppliers WHERE id=? AND verification_status='verified'))";
 try{
 const changed=create?await db.prepare("INSERT INTO sourcing_candidates(id,request_id,supplier_id,product_name,reference_url,dispatch_country,unit_price_pesewas,minimum_quantity,available_quantity,delivery_min_days,delivery_max_days,notes,evidence,status,actor_id) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE "+gate+" AND (SELECT count(*) FROM sourcing_candidates WHERE request_id=?)<100 RETURNING id").bind(key,requestId,supplier,...values,requestId,status,supplier,requestId).first():await db.prepare("UPDATE sourcing_candidates SET product_name=?,reference_url=?,dispatch_country=?,unit_price_pesewas=?,minimum_quantity=?,available_quantity=?,delivery_min_days=?,delivery_max_days=?,notes=?,evidence=?,status=?,actor_id=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND request_id=? AND revision=? AND "+gate+" RETURNING id").bind(...values,key,requestId,old!.revision,requestId,status,supplier).first();
 if(!changed)return json({error:'Option limit reached or request changed; refresh and retry'},409);
 }catch{return json({error:'Unable to save option. Only one supplier option may be selected; shortlist the existing selection first.'},409);}
 return json({id:key,status},create?201:200);
}
