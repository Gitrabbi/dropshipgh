import {body,type AuthDB} from './auth';
import {cjSync} from './cj-sync';
import type {CJConfig} from './cj-connection';
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
type Settings={enabled:number;interval_hours:number;actor_id:string|null;revision:number;lease_until:number;cooldown_until:number;last_run_at:string|null};
type Candidate={id:string;revision:number};
const now=()=>Math.floor(Date.now()/1000);
const settings=(db:AuthDB)=>db.prepare('SELECT * FROM cj_monitor_settings WHERE id=1').first<Settings>();
const source=" FROM product_imports i JOIN products p ON p.id=i.product_id JOIN cj_import_details d ON d.import_id=i.id LEFT JOIN cj_supplier_sync s ON s.import_id=i.id LEFT JOIN cj_monitor_attempts a ON a.import_id=i.id LEFT JOIN cj_publications pub ON pub.import_id=i.id WHERE i.provider='cj' AND p.status<>'archived' AND EXISTS(SELECT 1 FROM import_variant_mappings m WHERE m.import_id=i.id)";
export async function runMonitor(db:AuthDB,c:CJConfig,actor:string,ids:string[]|null=null){
 const state=await settings(db);if(!state)return {error:'Monitoring migration missing',status:503};
 if(c.CJ_ENABLED!=='true')return {error:'CJ integration disabled',status:503};
 if(state.cooldown_until>now())return {error:'CJ cooldown active; retry later',status:429};
 const lease=crypto.randomUUID(),t=now();
 const acquired=await db.prepare('UPDATE cj_monitor_settings SET lease_id=?,lease_until=? WHERE id=1 AND lease_until<=? AND cooldown_until<=? RETURNING id').bind(lease,t+240,t,t).first();
 if(!acquired)return {error:'Another monitoring run is active or cooling down',status:429};
 const results:{id:string;status:string;message:string}[]=[];let cooldown=0;
 try{
 const args:(string|number)[]=[];
 let where='';
 if(ids){where=' AND i.id IN ('+ids.map(()=>'?').join(',')+')';args.push(...ids);}
 else{where=" AND (s.checked_at IS NULL OR s.checked_at<=datetime('now',?))";args.push('-'+state.interval_hours+' hours');}
 const candidates=(await db.prepare('SELECT i.id,d.revision'+source+where+' AND COALESCE(a.retry_at,0)<=? ORDER BY COALESCE(a.attempted_at,s.checked_at,\'1970-01-01\'),i.id LIMIT 3').bind(...args,now()).all<Candidate>()).results;
 for(const item of candidates){
 const path='/api/admin/product-imports/'+item.id+'/supplier-sync';
 let status='failed',message='Supplier check failed',retryAt=now()+3600;
 try{
 const req=new Request('https://dropshipgh.com'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:item.revision})});
 const response=await cjSync(req,db,c,path,actor,true);
 const result=await response.json() as {error?:string;data?:{price_review_required?:boolean}};
 if(response.ok){status='success';message=result.data?.price_review_required?'Price change detected; review required':'Supplier evidence refreshed';retryAt=0;}
 else if(response.status===429){status='throttled';message=result.error||'CJ rate limit';cooldown=now()+Math.max(900,Number(response.headers.get('Retry-After'))||0);retryAt=cooldown;}
 else message=result.error||'Supplier check failed';
 }catch{message='Supplier check failed; retry scheduled';}
 await db.prepare('INSERT INTO cj_monitor_attempts(import_id,status,message,retry_at) VALUES(?,?,?,?) ON CONFLICT(import_id) DO UPDATE SET attempted_at=CURRENT_TIMESTAMP,status=excluded.status,message=excluded.message,retry_at=excluded.retry_at').bind(item.id,status,message.slice(0,500),retryAt).run();
 results.push({id:item.id,status,message});if(cooldown)break;
 }
 return {status:200,results};
 }finally{await db.prepare('UPDATE cj_monitor_settings SET lease_id=NULL,lease_until=0,cooldown_until=MAX(cooldown_until,?),last_run_at=CURRENT_TIMESTAMP WHERE id=1 AND lease_id=?').bind(cooldown,lease).run();}
}
export async function scheduledMonitor(db:AuthDB,c:CJConfig){
 const state=await settings(db);if(!state?.enabled||!state.actor_id||c.CJ_ENABLED!=='true')return;
 // A verified active administrator must still own the saved schedule.
 const owner=await db.prepare("SELECT u.id FROM user_profiles u JOIN user_roles r ON r.user_id=u.id JOIN auth_credentials c ON c.user_id=u.id WHERE u.id=? AND u.status='active' AND c.email_verified_at IS NOT NULL AND r.role_id='admin'").bind(state.actor_id).first();
 if(!owner)return;
 await runMonitor(db,c,state.actor_id);
}
export async function monitorApi(req:Request,db:AuthDB,c:CJConfig,actor:string){
 const state=await settings(db);if(!state)return json({error:'Monitoring migration missing'},503);
 if(req.method==='GET'){
 const raw=new URL(req.url).searchParams.get('offset')||'0';if(!/^\d+$/.test(raw)||Number(raw)>100000)return json({error:'Invalid offset'},400);
 const rows=await db.prepare("SELECT i.id,i.title,p.status AS product_status,d.revision,s.checked_at,COALESCE(pub.approved,0) AS approved,a.attempted_at,a.status AS attempt_status,a.message,a.retry_at,CASE WHEN EXISTS(SELECT 1 FROM import_variant_mappings m LEFT JOIN cj_variant_pricing e ON e.import_id=m.import_id AND e.external_variant_id=m.external_variant_id LEFT JOIN catalogue_fx fx ON fx.id=1 WHERE m.import_id=i.id AND (e.revision IS NULL OR e.snapshot_revision<>d.revision OR fx.revision IS NULL OR e.fx_revision<>fx.revision)) THEN 1 ELSE 0 END AS price_review_required"+source+" ORDER BY COALESCE(s.checked_at,'1970-01-01'),i.id LIMIT 26 OFFSET ?").bind(Number(raw)).all();
 return json({settings:{enabled:!!state.enabled,interval_hours:state.interval_hours,revision:state.revision,last_run_at:state.last_run_at,cooldown_until:state.cooldown_until,running:state.lease_until>now()},data:rows.results.slice(0,25),has_more:rows.results.length>25});
 }
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Request origin not allowed'},403);
 const d=await body(req,4096);if(!d)return json({error:'Invalid request'},400);
 if(d.action==='settings'){
 if(typeof d.enabled!=='boolean'||![6,12,24,48].includes(d.interval_hours)||d.revision!==state.revision)return json({error:'Invalid or changed monitoring settings; refresh first'},409);
 const saved=await db.prepare('UPDATE cj_monitor_settings SET enabled=?,interval_hours=?,actor_id=?,revision=revision+1 WHERE id=1 AND revision=? RETURNING revision').bind(d.enabled?1:0,d.interval_hours,actor,state.revision).first();
 return saved?json({saved:true}):json({error:'Settings changed'},409);
 }
 if(d.action==='run'){
 if(!Array.isArray(d.ids)||!d.ids.length||d.ids.length>3||new Set(d.ids).size!==d.ids.length||!d.ids.every((x:unknown)=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x)))return json({error:'Select one to three products'},400);
 const result=await runMonitor(db,c,actor,d.ids);return json(result,result.status);
 }
 return json({error:'Invalid action'},400);
}
