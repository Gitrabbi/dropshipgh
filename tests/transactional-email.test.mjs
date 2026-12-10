import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {emailStatus,sendTransactionalEmail}=require('../.test-build/worker/transactional-email.js');
const env={EMAIL_PROVIDER:'resend',RESEND_API_KEY:'re_mock',EMAIL_FROM:'DropShipGH <accounts@dropshipgh.com>'};
const msg={to:'customer@example.com',subject:'Verification',text:'Example code'};
test('resend sends to arbitrary recipient through server API',async()=>{
 const result=await sendTransactionalEmail(env,msg,async(url,options)=>{
 assert.equal(url,'https://api.resend.com/emails');
 assert.equal(options.headers.Authorization,'Bearer re_mock');
 assert.deepEqual(JSON.parse(options.body),{from:env.EMAIL_FROM,to:[msg.to],subject:msg.subject,text:msg.text});
 return new Response(JSON.stringify({id:'mock-id'}),{status:200});
 });
 assert.equal(result.messageId,'mock-id');
});
test('misconfigured resend never falls back to cloudflare',async()=>{
 const config={...env,RESEND_API_KEY:'',EMAIL:{send(){throw Error('unexpected fallback');}}};
 assert.equal(emailStatus(config).configured,false);
 await assert.rejects(sendTransactionalEmail(config,msg),e=>e.category==='not_configured');
});
test('provider errors expose safe categories only',async()=>{
 await assert.rejects(sendTransactionalEmail(env,msg,async()=>new Response('private response',{status:403})),e=>e.category==='permission_or_sender_domain'&&e.status===403&&!e.message.includes('private'));
});
test('legacy Cloudflare configuration remains supported',async()=>{
 const result=await sendTransactionalEmail({RECOVERY_FROM_EMAIL:'accounts@dropshipgh.com',EMAIL:{async send(m){assert.equal(m.from,'accounts@dropshipgh.com');return {messageId:'cf'};}}},msg);
 assert.equal(result.messageId,'cf');
});

test('default transport preserves the global fetch receiver',async()=>{
 const original=globalThis.fetch;
 try{globalThis.fetch=async function(url,options){assert.equal(this,globalThis);assert.equal(url,'https://api.resend.com/emails');return new Response(JSON.stringify({id:'bound-id'}));};assert.equal((await sendTransactionalEmail(env,msg)).messageId,'bound-id');}finally{globalThis.fetch=original;}
});
test('transport exception is classified without exposing credentials or payload',async()=>{
 await assert.rejects(sendTransactionalEmail(env,msg,async()=>{throw new TypeError('Illegal invocation: function called with incorrect this reference');}),e=>e.category==='runtime_fetch_binding');
 await assert.rejects(sendTransactionalEmail(env,msg,async()=>{throw new DOMException('timeout','TimeoutError');}),e=>e.category==='request_timeout');
});

test('Resend redirects are inspected but never followed',async()=>{
 let calls=0;await assert.rejects(sendTransactionalEmail(env,msg,async(url,options)=>{calls++;assert.equal(options.redirect,'manual');return new Response(null,{status:307,headers:{Location:'https://example.com/private?token=secret'}});}),e=>e.category==='provider_redirect'&&e.status===307&&e.redirectTarget==='cross_origin_https');assert.equal(calls,1);
});
test('same origin redirects also fail closed pending confirmation',async()=>{
 await assert.rejects(sendTransactionalEmail(env,msg,async()=>new Response(null,{status:308,headers:{Location:'/emails/'}})),e=>e.status===308&&e.redirectTarget==='same_origin');
});
