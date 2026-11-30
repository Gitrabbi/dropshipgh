import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from '../.test-build/worker/index.js';
const schema=readFileSync(new URL('../migrations/0001_foundation.sql',import.meta.url),'utf8');
function fixture(){
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');db.exec(schema);
 db.exec("INSERT INTO categories(id,slug,name,active) VALUES ('c','audio','Audio',1); INSERT INTO products(id,category_id,slug,name,status) VALUES ('p','c','speaker','Speaker','active'),('hidden','c','hidden','Hidden','draft'); INSERT INTO product_variants(id,product_id,sku,label,active) VALUES ('v','p','SKU','Standard',1),('h','hidden','H','Standard',1); INSERT INTO suppliers(id,name,country_code,verification_status) VALUES ('s','Test','GH','verified'),('pending','Pending','GH','pending'); INSERT INTO supplier_offers(id,supplier_id,variant_id,supplier_sku,dispatch_country,source_region,price_pesewas,status,verified_at) VALUES ('a','s','v','S1','GH','local',100,'active',CURRENT_TIMESTAMP),('b','pending','v','S2','GH','local',1,'active',CURRENT_TIMESTAMP),('c','s','h','S3','GH','local',1,'active',CURRENT_TIMESTAMP);");
 const env={DB:{prepare(sql){let params=[];const stmt=db.prepare(sql);const wrapper={bind(...args){params=args;return wrapper;},async all(){return {results:stmt.all(...params)};},async first(){return stmt.get(...params)||null;}};return wrapper;}},ASSETS:{async fetch(){return new Response('storefront');}}};
 return {db,env};
}
const req=(env,path,method='GET')=>worker.default.fetch(new Request('https://example.test'+path,{method}),env);
test('API and asset routing',async()=>{const {db,env}=fixture();try{assert.equal(await (await req(env,'/')).text(),'storefront');assert.equal((await req(env,'/api/health')).status,200);assert.equal((await req(env,'/api/missing')).status,404);assert.equal((await req(env,'/api/products','POST')).status,405);}finally{db.close();}});
test('catalogue only exposes eligible offers and products',async()=>{const {db,env}=fixture();try{const body=await (await req(env,'/api/products')).json();assert.equal(body.data.length,1);assert.equal(body.data[0].from_price_pesewas,100);const detail=await (await req(env,'/api/products/speaker')).json();assert.equal(detail.data.offers.length,1);assert.equal((await req(env,'/api/products/hidden')).status,404);assert.equal((await req(env,'/api/products?limit=0')).status,400);assert.equal((await req(env,'/api/products?q=%25')).status,200);assert.equal((await (await req(env,'/api/products?q=%25')).json()).data.length,0);}finally{db.close();}});
test('database errors fail closed without exposing SQL',async()=>{const {db,env}=fixture();db.close();const response=await req(env,'/api/health');assert.equal(response.status,503);assert.deepEqual(await response.json(),{error:'Service temporarily unavailable'});});
