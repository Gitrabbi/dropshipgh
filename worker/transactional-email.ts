export type EmailMessage={from:string;to:string;subject:string;text:string};
export interface RecoveryEmail {send(message:EmailMessage):Promise<{messageId:string}>}
export interface EmailConfig {EMAIL_PROVIDER?:string;RESEND_API_KEY?:string;EMAIL_FROM?:string;EMAIL?:RecoveryEmail;RECOVERY_FROM_EMAIL?:string}
const senderValid=(value:string)=>/^(?:[^<>\r\n]{1,100} <)?[a-zA-Z0-9._+-]+@dropshipgh\.com>?$/.test(value)&&(!value.includes('<')||value.endsWith('>'))&&(!value.endsWith('>')||value.includes('<'));
export function emailStatus(env:EmailConfig){
 const provider=(env.EMAIL_PROVIDER||'cloudflare').trim().toLowerCase();
 if(provider==='resend')return {provider,configured:!!env.RESEND_API_KEY?.trim().startsWith('re_')&&senderValid(env.EMAIL_FROM?.trim()||'')};
 if(provider==='cloudflare')return {provider,configured:!!env.EMAIL?.send&&!!env.RECOVERY_FROM_EMAIL};
 return {provider:'invalid',configured:false};
}
export class EmailDeliveryError extends Error {
 constructor(public readonly category:string,public readonly status:number=0,public readonly redirectTarget?:string){super('Email delivery failed');this.name='EmailDeliveryError';}
}
export async function sendTransactionalEmail(env:EmailConfig,message:Omit<EmailMessage,'from'>,transport:typeof fetch=(input,init)=>globalThis.fetch(input,init)):Promise<{messageId:string}>{
 const status=emailStatus(env);
 if(!status.configured)throw new EmailDeliveryError('not_configured');
 if(status.provider==='cloudflare')return env.EMAIL!.send({...message,from:env.RECOVERY_FROM_EMAIL!});
 let response:Response;
 try{response=await transport('https://api.resend.com/emails',{method:'POST',redirect:'manual',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+env.RESEND_API_KEY!.trim(),'Content-Type':'application/json'},body:JSON.stringify({from:env.EMAIL_FROM!.trim(),to:[message.to],subject:message.subject,text:message.text})});}
 catch(error){const name=error instanceof Error?error.name:'';const message=error instanceof Error?error.message:'';const category=/illegal invocation|incorrect this reference/i.test(message)?'runtime_fetch_binding':name==='TimeoutError'||name==='AbortError'?'request_timeout':/redirect/i.test(message)?'unexpected_redirect':name==='TypeError'?'network_type_error':'network_or_runtime_error';throw new EmailDeliveryError(category);}
 if(response.status>=300&&response.status<400){
 const location=response.headers.get('Location');let target='missing_location';
 if(location){try{const u=new URL(location,'https://api.resend.com/emails');target=u.origin==='https://api.resend.com'?'same_origin':u.protocol==='https:'?'cross_origin_https':'non_https';}catch{target='invalid_location';}}
 throw new EmailDeliveryError('provider_redirect',response.status,target);
 }
 if(!response.ok){const category=response.status===401?'invalid_api_key':response.status===403?'permission_or_sender_domain':response.status===429?'provider_rate_limit':response.status===422||response.status===400?'provider_validation':response.status>=500?'provider_unavailable':'provider_rejected';throw new EmailDeliveryError(category,response.status);}
 let result:unknown;try{result=await response.json();}catch{throw new EmailDeliveryError('invalid_provider_response',response.status);}
 const id=result&&typeof result==='object'&&'id' in result?result.id:null;
 if(typeof id!=='string'||!id.trim())throw new EmailDeliveryError('missing_message_id',response.status);
 return {messageId:id};
}
export function logEmailFailure(purpose:string,env:EmailConfig,error:unknown){
 console.warn('TRANSACTIONAL_EMAIL_FAILED',JSON.stringify({purpose,provider:emailStatus(env).provider,category:error instanceof EmailDeliveryError?error.category:'binding_failure',status:error instanceof EmailDeliveryError?error.status:0,...(error instanceof EmailDeliveryError&&error.redirectTarget?{redirect_target:error.redirectTarget}:{})}));
}
