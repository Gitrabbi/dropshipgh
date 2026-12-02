export interface AuthStatement {bind(...values:(string|number|null)[]):AuthStatement;first<T=Record<string,unknown>>():Promise<T|null>;run():Promise<unknown>;all<T=Record<string,unknown>>():Promise<{results:T[]}>}
export interface AuthDB {prepare(sql:string):AuthStatement;batch(statements:AuthStatement[]):Promise<unknown>}
const encoder=new TextEncoder();
const hex=(b:ArrayBuffer|Uint8Array)=>Array.from(b instanceof Uint8Array?b:new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const random=(n:number)=>hex(crypto.getRandomValues(new Uint8Array(n)));
const digest=async(s:string)=>hex(await crypto.subtle.digest('SHA-256',encoder.encode(s)));
const iterations=100000;
export async function passwordHash(password:string,salt:string,rounds=iterations){const key=await crypto.subtle.importKey('raw',encoder.encode(password),'PBKDF2',false,['deriveBits']);return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:encoder.encode(salt),iterations:rounds},key,256));}
function equal(a:string,b:string){let diff=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)diff|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);return diff===0;}
const cookieName='__Host-dsgh_session';
const cookie=(token:string,age:number)=>cookieName+'='+token+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+age;
const reply=(body:unknown,status=200,session?:string)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...(session?{'Set-Cookie':session}:{})}});
const now=()=>Math.floor(Date.now()/1000);
const sessionAge=7*86400;
function tokenOf(request:Request){return request.headers.get('Cookie')?.split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1)||'';}
export async function sessionUser(request:Request,db:AuthDB){const token=tokenOf(request);if(!/^[a-f0-9]{64}$/.test(token))return null;return db.prepare("SELECT p.id,p.display_name,c.email,c.email_verified_at FROM auth_sessions s JOIN user_profiles p ON p.id=s.user_id JOIN auth_credentials c ON c.user_id=p.id WHERE s.token_hash=? AND s.expires_at>? AND p.status='active'").bind(await digest(token),now()).first<{id:string;display_name:string;email:string;email_verified_at:string|null}>();}
export async function rate(db:AuthDB,bucket:string,max:number){const time=now(),window=Math.floor(time/900)*900;const row=await db.prepare("INSERT INTO auth_rate_limits(bucket,window_start,attempts) VALUES (?,?,1) ON CONFLICT(bucket) DO UPDATE SET attempts=CASE WHEN window_start=excluded.window_start THEN attempts+1 ELSE 1 END,window_start=excluded.window_start RETURNING attempts").bind(bucket,window).first<{attempts:number}>();return !!row&&row.attempts<=max;}
async function newSession(db:AuthDB,id:string){const token=random(32);await db.prepare('INSERT INTO auth_sessions(token_hash,user_id,expires_at,created_at) VALUES (?,?,?,?)').bind(await digest(token),id,now()+sessionAge,now()).run();return cookie(token,sessionAge);}
export async function body(request:Request,maxBytes=8192){if(!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json'))return null;const reader=request.body?.getReader();if(!reader)return null;let total=0;const decoder=new TextDecoder();let text='';try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>maxBytes){await reader.cancel();return null;}text+=decoder.decode(value,{stream:true});}text+=decoder.decode();const data=JSON.parse(text);return data&&typeof data==='object'&&!Array.isArray(data)?data:null;}catch{return null;}}
export async function auth(request:Request,db:AuthDB,path:string,enabled:boolean,registrationEnabled=enabled):Promise<Response>{
 if(path==='/api/auth/me'&&request.method==='GET'){const user=await sessionUser(request,db);return reply({user,registration_enabled:registrationEnabled,login_enabled:enabled});}
 if(request.method!=='POST')return reply({error:'Method not allowed'},405);
 if(request.headers.get('Origin')!==new URL(request.url).origin)return reply({error:'Request origin not allowed'},403);
 if(path==='/api/auth/logout'){const token=tokenOf(request);if(/^[a-f0-9]{64}$/.test(token))await db.prepare('DELETE FROM auth_sessions WHERE token_hash=?').bind(await digest(token)).run();return reply({ok:true},200,cookie('',0));}
 if(path!=='/api/auth/register'&&path!=='/api/auth/login')return reply({error:'Not found'},404);
 if(!enabled||(path==='/api/auth/register'&&!registrationEnabled))return reply({error:'Account registration and login are not yet enabled'},503);
 const data=await body(request);if(!data)return reply({error:'Invalid request'},400);
 const email=typeof data.email==='string'?data.email.trim().toLowerCase():'';
 const password=typeof data.password==='string'?data.password:'';
 const name=typeof data.name==='string'?data.name.trim():'';
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||password.length<12||password.length>128)return reply({error:'Enter a valid email and a password of 12–128 characters'},400);
 const ip=request.headers.get('CF-Connecting-IP')||'unknown';
 if(!await rate(db,'ip:'+await digest(ip),30)||!await rate(db,'email:'+await digest(email),8))return reply({error:'Too many attempts. Try again later.'},429);
 if(path==='/api/auth/register'){
 if(!name||name.length>100)return reply({error:'Enter a display name of 1–100 characters'},400);
 const salt=random(16),hash=await passwordHash(password,salt),id=crypto.randomUUID();
 const existing=await db.prepare('SELECT user_id FROM auth_credentials WHERE email=?').bind(email).first();
 if(existing)return reply({error:'Unable to create account with these details'},409);
 try{await db.batch([db.prepare("INSERT INTO user_profiles(id,auth_subject,display_name,status) VALUES (?,?,?,'active')").bind(id,'local:'+id,name),db.prepare('INSERT INTO auth_credentials(user_id,email,password_hash,salt,iterations) VALUES (?,?,?,?,?)').bind(id,email,hash,salt,iterations),db.prepare("INSERT INTO user_roles(user_id,role_id) VALUES (?,'customer')").bind(id)]);}catch{return reply({error:'Unable to create account with these details'},409);}
 return reply({ok:true,email_verified:false},201,await newSession(db,id));
 }
 const row=await db.prepare("SELECT c.user_id,c.password_hash,c.salt,c.iterations,p.status FROM auth_credentials c JOIN user_profiles p ON p.id=c.user_id WHERE c.email=?").bind(email).first<{user_id:string;password_hash:string;salt:string;iterations:number;status:string}>();
 const hash=await passwordHash(password,row?.salt||'00000000000000000000000000000000',row?.iterations||iterations);
 if(!row||!equal(hash,row.password_hash)||row.status!=='active')return reply({error:'Invalid email or password'},401);
 await db.batch([db.prepare('DELETE FROM auth_sessions WHERE expires_at<=?').bind(now()),db.prepare('DELETE FROM auth_rate_limits WHERE window_start<?').bind(now()-86400)]);
 const old=tokenOf(request);if(/^[a-f0-9]{64}$/.test(old))await db.prepare('DELETE FROM auth_sessions WHERE token_hash=?').bind(await digest(old)).run();
 return reply({ok:true},200,await newSession(db,row.user_id));
}
