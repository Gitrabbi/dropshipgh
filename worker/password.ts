import {body,passwordHash,rate,sessionUser,type AuthDB} from './auth';
interface Env {DB:AuthDB;AUTH_ENABLED?:string;PASSWORD_RECOVERY_ENABLED?:string;RESEND_API_KEY?:string;RECOVERY_FROM_EMAIL?:string;RECOVERY_ORIGIN?:string}
const random=(n:number)=>Array.from(crypto.getRandomValues(new Uint8Array(n)),x=>x.toString(16).padStart(2,'0')).join('');
const digest=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
const equal=(a:string,b:string)=>{let d=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)d|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);return d===0;};
const now=()=>Math.floor(Date.now()/1000);
const reply=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});
const passwordOk=(v:unknown):v is string=>typeof v==='string'&&v.length>=16&&v.length<=128;
const generic={ok:true,message:'If an eligible account exists, a password reset email will be sent.'};
export async function passwordApi(req:Request,env:Env,path:string):Promise<Response>{
 const db=env.DB;
 if(req.method!=='POST')return reply({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return reply({error:'Request origin not allowed'},403);
 const change=path==='/api/auth/change-password',reset=path==='/api/auth/reset-password';
 const origin=env.RECOVERY_ORIGIN||'';
 if(change?env.AUTH_ENABLED!=='true':env.PASSWORD_RECOVERY_ENABLED!=='true'||!env.RESEND_API_KEY||!env.RECOVERY_FROM_EMAIL||origin!=='https://dropshipgh.com'||new URL(req.url).origin!==origin)return reply({error:'Password service unavailable'},503);
 const data=await body(req);if(!data)return reply({error:'Invalid request'},400);
 const ip=await digest(req.headers.get('CF-Connecting-IP')||'unknown');
 if(!await rate(db,'password:ip:'+ip,20))return reply({error:'Too many attempts. Try again later.'},429);
 if(change){
 const user=await sessionUser(req,db);if(!user)return reply({error:'Sign in first'},401);
 if(!await rate(db,'password:change:'+user.id,5))return reply({error:'Too many attempts'},429);
 if(typeof data.current_password!=='string'||data.current_password.length>128||!passwordOk(data.password))return reply({error:'Enter current password and a new password of 16–128 characters'},400);
 const row=await db.prepare('SELECT password_hash,salt,iterations FROM auth_credentials WHERE user_id=?').bind(user.id).first<{password_hash:string;salt:string;iterations:number}>();
 if(!row||!equal(await passwordHash(data.current_password,row.salt,row.iterations),row.password_hash))return reply({error:'Current password incorrect'},403);
 const salt=random(16),hash=await passwordHash(data.password,salt);
 const changed=await db.prepare("UPDATE auth_credentials SET password_hash=?,salt=?,iterations=100000 WHERE user_id=? AND password_hash=? AND EXISTS(SELECT 1 FROM user_profiles WHERE id=? AND status='active') RETURNING user_id").bind(hash,salt,user.id,row.password_hash,user.id).first();
 return changed?reply({ok:true}):reply({error:'Credentials changed; sign in again'},409);
 }
 if(reset){
 if(typeof data.token!=='string'||! /^[a-f0-9]{64}$/.test(data.token)||!passwordOk(data.password))return reply({error:'Invalid link or password; use 16–128 characters'},400);
 const tokenHash=await digest(data.token),salt=random(16),hash=await passwordHash(data.password,salt);
 const changed=await db.prepare("UPDATE auth_credentials SET password_hash=?,salt=?,iterations=100000,email_verified_at=COALESCE(email_verified_at,CURRENT_TIMESTAMP) WHERE user_id=(SELECT user_id FROM auth_password_resets WHERE token_hash=? AND expires_at>?) AND EXISTS(SELECT 1 FROM user_profiles WHERE id=auth_credentials.user_id AND status='active') RETURNING user_id").bind(hash,salt,tokenHash,now()).first();
 return changed?reply({ok:true}):reply({error:'Reset link is invalid, expired or already used'},400);
 }
 const email=typeof data.email==='string'?data.email.trim().toLowerCase():'';
 if(email.length>254||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return reply({error:'Enter a valid email'},400);
 if(!await rate(db,'password:email:'+await digest(email),3))return reply(generic);
 const row=await db.prepare("SELECT c.user_id,c.email FROM auth_credentials c JOIN user_profiles p ON p.id=c.user_id WHERE c.email=? AND p.status='active'").bind(email).first<{user_id:string;email:string}>();
 if(!row)return reply(generic);
 const token=random(32),tokenHash=await digest(token);
 await db.prepare('INSERT INTO auth_password_resets(user_id,token_hash,expires_at) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET token_hash=excluded.token_hash,expires_at=excluded.expires_at').bind(row.user_id,tokenHash,now()+1800).run();
 try{
 const link=origin+'/reset-password#token='+token;
 const res=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({from:env.RECOVERY_FROM_EMAIL,to:[row.email],subject:'DropShipGH password setup or reset',text:'Open this link to set your password: '+link+'\nThis link expires in 30 minutes and can only be used once. If you did not request it, ignore this message.'})});
 if(!res.ok)throw Error('delivery failed');
 }catch{await db.prepare('DELETE FROM auth_password_resets WHERE user_id=? AND token_hash=?').bind(row.user_id,tokenHash).run();console.warn('PASSWORD_RECOVERY_DELIVERY_FAILED');}
 return reply(generic);
}
