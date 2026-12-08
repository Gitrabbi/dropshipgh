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
