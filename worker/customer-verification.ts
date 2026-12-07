import {body,rate,sessionUser,type AuthDB} from './auth';
import type {RecoveryEmail} from './password';
interface Env {DB:AuthDB;AUTH_ENABLED?:string;EMAIL?:RecoveryEmail;RECOVERY_FROM_EMAIL?:string;RECOVERY_ORIGIN?:string}
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});
const digest=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
const now=()=>Math.floor(Date.now()/1000);
export async function customerVerification(req:Request,env:Env,path:string){
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Request origin not allowed'},403);
 if(env.AUTH_ENABLED!=='true'||env.RECOVERY_ORIGIN!=='https://dropshipgh.com'||new URL(req.url).origin!==env.RECOVERY_ORIGIN)return json({error:'Verification unavailable'},503);
 const user=await sessionUser(req,env.DB);if(!user)return json({error:'Sign in to your account first'},401);
 if(user.email_verified_at)return json({verified:true});
 if(!await rate(env.DB,'verify:ip:'+await digest(req.headers.get('CF-Connecting-IP')||'unknown'),20))return json({error:'Too many requests; retry later'},429);
 const data=await body(req);if(!data)return json({error:'Invalid request'},400);
 if(path==='/api/auth/verify-email'){
 if(typeof data.token!=='string'||! /^[a-f0-9]{64}$/.test(data.token))return json({error:'Invalid verification code'},400);
 const hash=await digest(data.token);
 const changed=await env.DB.prepare("UPDATE auth_credentials SET email_verified_at=CURRENT_TIMESTAMP WHERE user_id=? AND email=? AND email_verified_at IS NULL AND EXISTS(SELECT 1 FROM customer_email_verifications WHERE token_hash=? AND user_id=? AND email=? AND expires_at>?) RETURNING user_id").bind(user.id,user.email,hash,user.id,user.email,now()).first();
 if(!changed)return json({error:'Verification expired or invalid; request a new email'},400);
 await env.DB.prepare('DELETE FROM customer_email_verifications WHERE user_id=? AND token_hash=?').bind(user.id,hash).run();
 return json({verified:true});
 }
 if(!env.EMAIL?.send||!env.RECOVERY_FROM_EMAIL)return json({error:'Verification email service unavailable'},503);
 if(!await rate(env.DB,'verify:send:'+user.id,3))return json({error:'Too many verification emails; retry later'},429);
 const token=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join(''),hash=await digest(token);
 await env.DB.prepare('INSERT INTO customer_email_verifications(token_hash,user_id,email,expires_at) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET token_hash=excluded.token_hash,email=excluded.email,expires_at=excluded.expires_at').bind(hash,user.id,user.email,now()+1800).run();
 try{await env.EMAIL.send({from:env.RECOVERY_FROM_EMAIL,to:user.email,subject:'Verify your DropShipGH email',text:'Sign in at https://dropshipgh.com/account and paste this verification code into your account page. Code: '+token+' . Expires in 30 minutes. Ignore this email if you did not request it.'});}catch{await env.DB.prepare('DELETE FROM customer_email_verifications WHERE user_id=? AND token_hash=?').bind(user.id,hash).run();return json({error:'Unable to send verification email; retry later'},502);}
 return json({sent:true});
}
