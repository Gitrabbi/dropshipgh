import test from 'node:test';
import assert from 'node:assert/strict';
import payment from '../.test-build/worker/paystack.js';
test('payment configuration explains unavailable test checkout without enabling live keys',()=>{
 const f=payment.testPaymentStatus;
 assert.equal(f({}),'disabled');
 assert.equal(f({PAYSTACK_ENABLED:'true'}),'missing_key');
 assert.equal(f({PAYSTACK_ENABLED:'true',PAYSTACK_SECRET_KEY:'pk_test_abc'}),'invalid_key');
 assert.equal(f({PAYSTACK_ENABLED:'true',PAYSTACK_SECRET_KEY:'sk_live_abc'}),'live_key_refused');
 assert.equal(f({PAYSTACK_ENABLED:' TRUE ',PAYSTACK_SECRET_KEY:' sk_test_abc\n'}),'configured');
 assert.equal(payment.testPaymentsEnabled({PAYSTACK_ENABLED:'false',PAYSTACK_SECRET_KEY:'sk_test_abc'}),false);
});

import worker from '../.test-build/worker/index.js';
const origin='https://example.test';
const secret='sk_test_fixtureOnly';
const config={PAYSTACK_ENABLED:true,PAYSTACK_SECRET_KEY:secret};
test('runtime flag accepts explicit Text and JSON booleans and fails closed for malformed bindings',()=>{
 for(const flag of [true,'true',' TRUE '])assert.equal(payment.testPaymentsEnabled({...config,PAYSTACK_ENABLED:flag}),true);
 for(const flag of [false,'false',undefined,null,{},1,'yes','"true"'])assert.equal(payment.testPaymentsEnabled({...config,PAYSTACK_ENABLED:flag}),false);
 for(const key of [null,{},42,'sk_live_fixture','pk_test_fixture','"sk_test_fixture"'])assert.equal(payment.testPaymentsEnabled({...config,PAYSTACK_SECRET_KEY:key}),false);
 assert.equal(payment.paymentConfiguration({}).flag,'missing');
 assert.equal(payment.paymentConfiguration({}).key,'missing_key');
 assert.equal(payment.paymentConfiguration({PAYSTACK_ENABLED:false,PAYSTACK_SECRET_KEY:'sk_live_fixture'}).key,'live_key_refused');
 assert.equal(payment.paymentConfiguration({PAYSTACK_ENABLED:1}).flag,'invalid');
 assert.ok(!JSON.stringify(payment.paymentConfiguration(config)).includes(secret));
});
function fixture(roles=['admin'],verified=true,attempts=1){
 const env={AUTH_ENABLED:'true',...config,DB:{prepare(sql){
  const w={bind(){return w;},async first(){
   if(sql.includes('FROM auth_sessions'))return {id:'account',email:'test@example.test',email_verified_at:verified?'2026-01-01':null};
   if(sql.includes('INSERT INTO auth_rate_limits'))return {attempts};
   if(sql.includes('FROM customer_addresses'))return {id:'address',recipient:'Test',region:'Greater Accra',locality:'Accra',revision:1};
   if(sql.includes('FROM gh_delivery_options'))return {id:'delivery',name:'Delivery',region:'Greater Accra',locality:'Accra',method:'delivery',fee_pesewas:500,revision:1};
   throw Error('Unexpected first query');
  },async all(){
   if(sql.includes('FROM user_roles'))return {results:roles.map(role_id=>({role_id}))};
   if(sql.includes('AS offer_id'))return {results:[{slug:'product',name:'Product',label:'Standard',seller_id:'seller',seller_name:'Seller',offer_id:'offer',price_pesewas:1000,stock_status:'in_stock',stock_quantity:5,source_region:'local',local_allowance:0}]};
   throw Error('Unexpected all query');
  }};
  return w;
 }}};
 const request=(path,{method='GET',cookie=true,site=origin,payload}={})=>worker.default.fetch(new Request(origin+path,{method,headers:{Origin:site,'Content-Type':'application/json',...(cookie?{Cookie:'__Host-dsgh_session='+'a'.repeat(64)}:{})},...(payload===undefined?{}:{body:JSON.stringify(payload)})}),env);
 return {env,request};
}
test('Worker forwards runtime bindings through authenticated checkout preview, with no provider calls',async()=>{
 const {env,request}=fixture(['customer']);
 const opts={method:'POST',payload:{action:'preview',lines:[{slug:'product',offerId:'offer',quantity:1}],address_id:'address',delivery_id:'delivery'}};
 for(const [flag,key,expected] of [[true,secret,true],['true',secret,true],['false',secret,false],[undefined,secret,false],[true,undefined,false],[true,'sk_live_fixture',false]]){
  env.PAYSTACK_ENABLED=flag;env.PAYSTACK_SECRET_KEY=key;
  const r=await request('/api/account/checkout',opts);
  assert.equal(r.status,200);
  const d=await r.json();
  assert.equal(d.estimated_total_pesewas,1500);
  assert.equal(d.payment_enabled,expected);
  assert.ok(!JSON.stringify(d).includes(secret));
 }
});
test('admin diagnostics are isolated, no-store, rate limited and never initialize a payment',async t=>{
 const calls=[];
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  calls.push({url,opts});
  return Response.json({status:true,data:{ignored:secret}});
 });
 const path='/api/admin/payment-diagnostics';
 for(const [roles,verified,cookie,status] of [[['admin'],true,false,401],[['customer'],true,true,403],[['admin'],false,true,403]]){
  const {request}=fixture(roles,verified);
  assert.equal((await request(path,{method:'POST',cookie,payload:{}})).status,status);
 }
 const {env,request}=fixture();
 assert.equal((await request(path,{method:'POST',site:'https://other.test',payload:{}})).status,403);
 assert.equal((await fixture(['admin'],true,6).request(path,{method:'POST',payload:{}})).status,429);
 const read=await request(path);
 assert.equal(read.status,200);assert.equal(read.headers.get('Cache-Control'),'no-store');
 assert.equal((await read.json()).provider,'not_checked');assert.equal(calls.length,0);
 const res=await request(path,{method:'POST',payload:{}});
 assert.equal(res.status,200);
 const result=await res.json();
 assert.equal(result.provider,'verified');
 assert.ok(!JSON.stringify(result).includes(secret));
 assert.equal(calls.length,1);
 assert.equal(calls[0].url,'https://api.paystack.co/transaction/totals');
 assert.equal(calls[0].opts.method,'GET');
 assert.equal(calls[0].opts.redirect,'manual');
 assert.equal(calls[0].opts.headers.Authorization,'Bearer '+secret);
 env.PAYSTACK_SECRET_KEY='sk_live_fixture';
 assert.equal((await (await request(path,{method:'POST',payload:{}})).json()).provider,'skipped');
 assert.equal(calls.length,1);
});
test('provider failures have stable safe classifications and no raw response or exception text',async t=>{
 const results=[
  [()=>new Response(secret,{status:401}),'authorization_rejected'],
  [()=>new Response(secret,{status:403}),'authorization_rejected'],
  [()=>new Response(secret,{status:429}),'rate_limited'],
  [()=>new Response(secret,{status:503}),'provider_error'],
  [()=>new Response(null,{status:302,headers:{Location:'https://example.test'}}),'unexpected_response'],
  [()=>new Response(secret,{status:200}),'unexpected_response'],
  [()=>Response.json({status:false,message:secret}),'unexpected_response'],
  [()=>{throw Error(secret);},'network_error']
 ];
 let reply;
 t.mock.method(globalThis,'fetch',async()=>reply());
 for(const [factory,expected] of results){reply=factory;assert.equal(await payment.checkTestProvider(config),expected);}
});
