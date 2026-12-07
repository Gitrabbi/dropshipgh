import {body,type AuthDB} from './auth';
export const regions=['Ahafo','Ashanti','Bono','Bono East','Central','Eastern','Greater Accra','North East','Northern','Oti','Savannah','Upper East','Upper West','Volta','Western','Western North'] as const;
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const fields='id,region,locality,name,method,fee_pesewas,min_days,max_days,pickup_address,notes,revision';
export function normalizeDelivery(raw:unknown){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
 const d=raw as Record<string,unknown>;
 const str=(v:unknown,max:number)=>typeof v==='string'&&v.trim().length<=max?v.trim():null;
 const region=str(d.region,50),locality=str(d.locality,120),name=str(d.name,120),address=str(d.pickup_address,400),notes=str(d.notes,600);
 const integer=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
 if(!region||!regions.some(r=>r===region)||!locality||!name||address===null||notes===null||!['delivery','pickup'].some(m=>m===d.method)||!integer(d.fee_pesewas,0,100000000000)||!integer(d.min_days,0,365)||!integer(d.max_days,d.min_days,365)||typeof d.active!=='boolean'||(d.method==='pickup'&&!address)||(d.method==='delivery'&&address))return null;
 return {region,locality,name,method:String(d.method),fee_pesewas:d.fee_pesewas,min_days:d.min_days,max_days:d.max_days,pickup_address:address,notes,active:d.active?1:0};
}
export async function publicDelivery(req:Request,db:AuthDB){
 if(req.method!=='GET')return json({error:'Method not allowed'},405);
 const p=new URL(req.url).searchParams,region=p.get('region')||'';
 if(region&&!regions.some(r=>r===region))return json({error:'Invalid region'},400);
 const rows=await db.prepare('SELECT '+fields+' FROM gh_delivery_options WHERE active=1 AND (?=\'\' OR region=?) ORDER BY region,locality,method,fee_pesewas,id LIMIT 201').bind(region,region).all();
 return json({regions,data:rows.results.slice(0,200),has_more:rows.results.length>200,currency:'GHS',basis:'Local delivery only, after arrival in Ghana. Coverage and final charges require confirmation. No checkout.'});
}
export async function adminDelivery(req:Request,db:AuthDB,actor:string){
 if(req.method==='GET'){
 const p=new URL(req.url).searchParams,raw=p.get('offset')||'0';if(!/^\d+$/.test(raw)||Number(raw)>100000)return json({error:'Invalid offset'},400);
 const rows=await db.prepare('SELECT '+fields+',active,updated_at FROM gh_delivery_options ORDER BY region,locality,name,id LIMIT 26 OFFSET ?').bind(Number(raw)).all();
 return json({regions,data:rows.results.slice(0,25),has_more:rows.results.length>25});
 }
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Request origin not allowed'},403);
 const d=await body(req,8192);if(!d)return json({error:'Invalid request'},400);
 const id=d.id===undefined||d.id===null?null:d.id;
 if(id!==null&&(typeof id!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(id)))return json({error:'Invalid option ID'},400);
 const old=id?await db.prepare('SELECT revision FROM gh_delivery_options WHERE id=?').bind(id).first<{revision:number}>():null;
 if(id&&!old)return json({error:'Option not found'},404);
 if(d.revision!==(old?.revision??null))return json({error:'Option changed; reload first'},409);
 const key=id||crypto.randomUUID();
 if(d.action==='delete'){
 if(!old||d.confirm!==true)return json({error:'Confirm deletion'},400);
 try{await db.batch([db.prepare('DELETE FROM gh_delivery_options WHERE id=? AND revision=?').bind(key,old.revision),db.prepare("INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) VALUES(?,?,'delivery_delete','gh_delivery_options',CASE WHEN changes()=1 THEN ? ELSE NULL END)").bind(crypto.randomUUID(),actor,key)]);return json({saved:true});}catch{return json({error:'Option changed; reload first'},409);}
 }
 if(d.action!=='save')return json({error:'Invalid action'},400);
 const v=normalizeDelivery(d);if(!v||v.active&&d.confirm!==true)return json({error:'Enter valid region, locality, method, charges and days; confirm active coverage'},400);
 const args=[v.region,v.locality,v.name,v.method,v.fee_pesewas,v.min_days,v.max_days,v.pickup_address,v.notes,v.active,actor] as const;
 const stmt=old?db.prepare('UPDATE gh_delivery_options SET region=?,locality=?,name=?,method=?,fee_pesewas=?,min_days=?,max_days=?,pickup_address=?,notes=?,active=?,actor_id=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND revision=?').bind(...args,key,old.revision):db.prepare('INSERT INTO gh_delivery_options(region,locality,name,method,fee_pesewas,min_days,max_days,pickup_address,notes,active,actor_id,id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').bind(...args,key);
 try{await db.batch([stmt,db.prepare("INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) VALUES(?,?,'delivery_save','gh_delivery_options',CASE WHEN changes()=1 THEN ? ELSE NULL END)").bind(crypto.randomUUID(),actor,key)]);return json({saved:true,id:key});}catch{return json({error:'Unable to save; refresh and retry'},409);}
}
