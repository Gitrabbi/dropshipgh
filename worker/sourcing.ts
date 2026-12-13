import {validateInlinePhoto} from './source-photos';
import {body,rate,type AuthDB} from './auth';
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const str=(v:unknown,n:number)=>typeof v==='string'&&v.trim().length<=n?v.trim():null;
const transitions:Record<string,string[]>={submitted:['reviewing','cancelled'],reviewing:['needs_information','sourcing','closed','cancelled'],needs_information:['reviewing','cancelled','closed'],sourcing:['needs_information','closed','cancelled'],closed:[],cancelled:[]};
export async function sourcingApi(req:Request,db:AuthDB,path:string,actor:string,admin:boolean,enabled:boolean,photosEnabled=false):Promise<Response>{
 if(!enabled)return json({error:'Sourcing requests are not enabled yet'},503);
 const m=path.match(/^\/api\/(account|admin)\/sourcing(?:\/([a-zA-Z0-9_-]{1,100}))?$/);
 if(!m)return json({error:'Not found'},404);
 const id=m[2],isAdmin=m[1]==='admin';
 if(isAdmin&&!admin)return json({error:'Forbidden'},403);
 const fields='request_kind,business_name,target_unit_pesewas,resale_unit_pesewas,packaging_requirements,required_by,id,requester_id,title,description,reference_url,quantity,budget_pesewas,delivery_area,source_preference,status,customer_message,revision,created_at,updated_at';
 if(req.method==='GET'){
 if(id){const row=await db.prepare('SELECT '+fields+' FROM sourcing_requests WHERE id=?'+(isAdmin?'':' AND requester_id=?')).bind(...(isAdmin?[id]:[id,actor])).first();return row?json({data:row}):json({error:'Not found'},404);}
 const p=new URL(req.url).searchParams,raw=p.get('offset')||'0',status=p.get('status')||'',kind=p.get('kind')||'';
 if(!['','individual','bulk_reseller'].includes(kind)||!/^\d+$/.test(raw)||Number(raw)>100000||(status&&!Object.hasOwn(transitions,status)))return json({error:'Invalid filters'},400);
 const rows=await db.prepare('SELECT '+fields+' FROM sourcing_requests WHERE '+(isAdmin?'1=1':'requester_id=?')+' AND (?=\'\' OR status=?) AND (?=\'\' OR request_kind=?) ORDER BY created_at DESC,id DESC LIMIT 26 OFFSET ?').bind(...(isAdmin?[]:[actor]),status,status,kind,kind,Number(raw)).all();
 return json({data:rows.results.slice(0,25),photos_enabled:photosEnabled,pagination:{offset:Number(raw),limit:25,has_more:rows.results.length>25}});
 }
 if(req.method!=='POST'&&req.method!=='PATCH')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Request origin not allowed'},403);
 const d=await body(req,!isAdmin&&req.method==='POST'&&!id&&photosEnabled?1050000:8192);if(!d)return json({error:'Invalid request'},400);
 if(!isAdmin&&req.method==='POST'&&!id){
 if(!await rate(db,'sourcing:submit:'+actor,5))return json({error:'Submission limit reached. Try again later.'},429);
 const images=d.photos===undefined?[]:d.photos;
 if(!Array.isArray(images)||images.length>3)return json({error:'Select at most three reference photos'},400);
 if(images.length&&!photosEnabled)return json({error:'Reference photos are not enabled yet'},503);
 const validated=images.map(validateInlinePhoto);
 if(validated.some(p=>!p))return json({error:'Invalid photo: use JPEG, PNG or WebP, maximum 250 KB each'},400);
 const title=str(d.title,120),description=str(d.description??'',3000),area=str(d.delivery_area,120),quantity=d.quantity,budget=d.budget_pesewas??null,preference=d.source_preference??'either';
 const rawUrl=d.reference_url??'';let url:string|null=null;
 if(typeof rawUrl!=='string'||rawUrl.length>2048)return json({error:'Invalid reference link'},400);
 if(rawUrl.trim()){try{const u=new URL(rawUrl.trim());if(u.protocol!=='https:'||u.username||u.password)throw Error();url=u.href;if(url.length>2048)throw Error();}catch{return json({error:'Use a valid HTTPS product link without credentials'},400);}}
 if(!title||description===null||(!description&&!url&&!validated.length)||!area||!Number.isInteger(quantity)||quantity<1||quantity>100000||!(budget===null||(Number.isSafeInteger(budget)&&budget>=0&&budget<=100000000000))||!['local','international','either'].includes(preference))return json({error:'Check product name, at least one reference (description, link or photo), quantity, budget, delivery area and sourcing preference'},400);
 const kind=d.request_kind??'individual',business=str(d.business_name??'',120),packaging=str(d.packaging_requirements??'',1000),target=d.target_unit_pesewas??null,resale=d.resale_unit_pesewas??null,deadline=d.required_by||null;
 const validMoney=(x:unknown)=>x===null||(typeof x==='number'&&Number.isSafeInteger(x)&&x>=1&&x<=100000000000);
 const validDate=deadline===null||(typeof deadline==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(deadline)&&Number.isFinite(Date.parse(deadline))&&new Date(deadline).toISOString().slice(0,10)===deadline&&deadline>=new Date().toISOString().slice(0,10));
 if(!['individual','bulk_reseller'].includes(kind)||business===null||packaging===null||!validMoney(target)||!validMoney(resale)||!validDate||(kind==='bulk_reseller'&&(!business||quantity<2))||(kind==='individual'&&(business||packaging||target!==null||resale!==null||deadline!==null)))return json({error:'Check wholesale business name, quantity, unit prices and required date'},400);
 const key=crypto.randomUUID();
 // Existing schema requires nonempty description; a truthful placeholder supports photo/link-only requests.
 const statement=db.prepare('INSERT INTO sourcing_requests(id,requester_id,title,description,reference_url,quantity,budget_pesewas,delivery_area,source_preference,request_kind,business_name,target_unit_pesewas,resale_unit_pesewas,packaging_requirements,required_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(key,actor,title,description||'No additional description provided.',url,quantity,budget,area,preference,kind,business,target,resale,packaging,deadline);
 const statements=[statement];
 for(const [index,p] of validated.entries()){if(!p)continue;const photo=crypto.randomUUID();statements.push(db.prepare('INSERT INTO sourcing_photos(id,request_id,uploader_id,slot,object_key,media_type,size_bytes,image_base64) VALUES (?,?,?,?,?,?,?,?)').bind(photo,key,actor,index+1,'sourcing/'+key+'/'+photo,p.media_type,p.size_bytes,p.image_base64));}
 // One D1 transaction: either request, attachments and audit rows all persist, or none do.
 try{await db.batch(statements);}catch{console.warn('SOURCE_SUBMISSION_FAILED');return json({error:'Request and photos could not be saved. Please retry.'},503);}
 return json({id:key,status:'submitted',photo_count:validated.length},201);
 }
 if(req.method!=='PATCH'||!id)return json({error:'Method not allowed'},405);
 const old=await db.prepare('SELECT status,revision,requester_id FROM sourcing_requests WHERE id=?'+(isAdmin?'':' AND requester_id=?')).bind(...(isAdmin?[id]:[id,actor])).first<{status:string;revision:number;requester_id:string}>();
 if(!old)return json({error:'Not found'},404);
 const status=d.status,message=isAdmin?str(d.customer_message??'',2000):null;
 if(d.revision!==old.revision)return json({error:'Request changed. Refresh before editing.'},409);
 if(typeof status!=='string'||!transitions[old.status]?.includes(status)||(!isAdmin&&status!=='cancelled')||(isAdmin&&message===null))return json({error:'Invalid status transition'},400);
 // Conditional update and audit trigger share the same statement, including concurrent writes.
 const changed=await db.prepare("UPDATE sourcing_requests SET status=?,customer_message=CASE WHEN ?=1 THEN ? ELSE customer_message END,last_actor_id=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND revision=? RETURNING id").bind(status,+isAdmin,message??'',actor,id,old.revision).first();
 if(!changed)return json({error:'Request changed. Refresh before editing.'},409);
 return json({id,status,revision:old.revision+1});
}
