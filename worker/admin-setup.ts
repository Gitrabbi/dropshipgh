import {body,passwordHash,rate,type AuthDB} from './auth';
interface SetupEnv {DB:AuthDB;ADMIN_SETUP_SECRET?:string;ADMIN_SETUP_EMAIL?:string;ADMIN_SETUP_ENABLED?:string|boolean}
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
const encoder=new TextEncoder();
const hash=async(s:string)=>new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(s)));
async function matches(a:string,b:string){const x=await hash(a),y=await hash(b);let diff=0;for(let i=0;i<x.length;i++)diff|=x[i]^y[i];return diff===0;}
const emailOk=(s:string)=>s.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
export async function adminSetup(request:Request,env:SetupEnv):Promise<Response>{
 const secret=typeof env.ADMIN_SETUP_SECRET==='string'?env.ADMIN_SETUP_SECRET.trim().toLowerCase():'',email=typeof env.ADMIN_SETUP_EMAIL==='string'?env.ADMIN_SETUP_EMAIL.trim().toLowerCase():'',db=env.DB;
 const flag=env.ADMIN_SETUP_ENABLED;
 const enabled=flag===true||(typeof flag==='string'&&flag.trim()==='true');
 // Require a 256-bit randomly generated hex token and a separately configured owner email.
 if(!enabled||! /^[a-f0-9]{64}$/.test(secret)||!emailOk(email)){
 // Only emit categorical validation results in account-private Worker logs; never log binding values or request bodies.
 if(request.method==='GET')console.warn('ADMIN_SETUP_CONFIG_CHECK_V2',JSON.stringify({
 enabled:enabled?'valid':flag===undefined?'missing':'not_enabled',
 owner_email:emailOk(email)?'valid':env.ADMIN_SETUP_EMAIL===undefined?'missing':'invalid',
 setup_secret:/^[a-f0-9]{64}$/.test(secret)?'valid':env.ADMIN_SETUP_SECRET===undefined?'missing':'invalid_format'
 }));
 return reply({available:false,error:'Setup unavailable',diagnostic:'CONFIG_CHECK_V2'},404);
 }
 const closed=await db.prepare("SELECT 1 AS closed WHERE EXISTS(SELECT 1 FROM admin_setup_lock) OR EXISTS(SELECT 1 FROM user_roles WHERE role_id='admin')").first();
 if(closed)return reply({available:false,error:'Setup closed'},410);
 if(request.method==='GET')return reply({available:true});
 if(request.method!=='POST')return reply({error:'Method not allowed'},405);
 if(request.headers.get('Origin')!==new URL(request.url).origin)return reply({error:'Request origin not allowed'},403);
 const ip=request.headers.get('CF-Connecting-IP')||'unknown';
 const ipHash=Array.from(await hash(ip),v=>v.toString(16).padStart(2,'0')).join('');
 if(!await rate(db,'admin-setup:ip:'+ipHash,5))return reply({error:'Too many attempts. Try again later.'},429);
 const d=await body(request);if(!d)return reply({error:'Invalid request'},400);
 if(typeof d.secret!=='string'||! /^[a-fA-F0-9]{64}$/.test(d.secret.trim())||!await matches(d.secret.trim().toLowerCase(),secret))return reply({error:'Invalid setup authorization'},403);
 const name=typeof d.name==='string'?d.name.trim():'',password=typeof d.password==='string'?d.password:'';
 if(!name||name.length>100||password.length<16||password.length>128||d.confirm_owner!==true||typeof d.email!=='string'||d.email.trim().toLowerCase()!==email)return reply({error:'Check owner email, name, password and ownership confirmation'},400);
 const id=crypto.randomUUID(),salt=Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join(''),rounds=100000,credential=await passwordHash(password,salt,rounds);
 try{
 // D1 batch is atomic. A duplicate singleton aborts the entire batch, including concurrent provisioning attempts.
 await db.batch([
 db.prepare('INSERT INTO admin_setup_lock(singleton) VALUES (1)'),
 db.prepare("INSERT INTO user_profiles(id,auth_subject,display_name,status) VALUES (?,?,?,'active')").bind(id,'local:'+id,name),
 db.prepare('INSERT INTO auth_credentials(user_id,email,password_hash,salt,iterations,email_verified_at) VALUES (?,?,?,?,?,CURRENT_TIMESTAMP)').bind(id,email,credential,salt,rounds),
 db.prepare("INSERT INTO user_roles(user_id,role_id) VALUES (?,'admin')").bind(id),
 db.prepare("INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,metadata_json) VALUES (?,?,'provision','user_profiles',?,?)").bind(crypto.randomUUID(),id,id,JSON.stringify({method:'owner_attested_browser_setup'}))
 ]);
 }catch{return reply({error:'Setup could not be completed. Check whether an administrator already exists.'},409);}
 return reply({ok:true,available:false},201);
}
