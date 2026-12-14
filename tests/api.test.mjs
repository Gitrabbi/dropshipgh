import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from '../.test-build/worker/index.js';
const schema=readFileSync(new URL('../migrations/0001_foundation.sql',import.meta.url),'utf8');
function fixture(){
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');db.exec(schema);for(const f of ['0011_product_imports.sql','0013_cj_import_metadata.sql','0014_cj_product_details.sql','0015_catalogue_pricing.sql','0016_cj_publication.sql','0021_cj_supplier_sync.sql'])db.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
 db.exec("INSERT INTO categories(id,slug,name,active) VALUES ('c','audio','Audio',1); INSERT INTO products(id,category_id,slug,name,status) VALUES ('p','c','speaker','Speaker','active'),('hidden','c','hidden','Hidden','draft'); INSERT INTO product_variants(id,product_id,sku,label,active) VALUES ('v','p','SKU','Standard',1),('h','hidden','H','Standard',1); INSERT INTO suppliers(id,name,country_code,verification_status) VALUES ('s','Test','GH','verified'),('pending','Pending','GH','pending'); INSERT INTO supplier_offers(id,supplier_id,variant_id,supplier_sku,dispatch_country,source_region,price_pesewas,status,verified_at) VALUES ('a','s','v','S1','GH','local',100,'active',CURRENT_TIMESTAMP),('b','pending','v','S2','GH','local',1,'active',CURRENT_TIMESTAMP),('c','s','h','S3','GH','local',1,'active',CURRENT_TIMESTAMP);");
 const env={DB:{prepare(sql){let params=[];const stmt=db.prepare(sql);const wrapper={bind(...args){params=args;return wrapper;},async all(){return {results:stmt.all(...params)};},async first(){return stmt.get(...params)||null;}};return wrapper;}},ASSETS:{async fetch(){return new Response('storefront');}}};
 return {db,env};
}
const req=(env,path,method='GET')=>worker.default.fetch(new Request('https://example.test'+path,{method}),env);
test('API and asset routing',async()=>{const {db,env}=fixture();try{assert.equal(await (await req(env,'/')).text(),'storefront');assert.equal((await req(env,'/api/health')).status,200);assert.equal((await req(env,'/api/missing')).status,404);assert.equal((await req(env,'/api/products','POST')).status,405);}finally{db.close();}});
test('catalogue only exposes eligible offers and products',async()=>{const {db,env}=fixture();try{const body=await (await req(env,'/api/products')).json();assert.equal(body.data.length,1);assert.equal(body.data[0].from_price_pesewas,100);const detail=await (await req(env,'/api/products/speaker')).json();assert.equal(detail.data.offers.length,1);assert.equal((await req(env,'/api/products/hidden')).status,404);assert.equal((await req(env,'/api/products?limit=0')).status,400);assert.equal((await req(env,'/api/products?q=%25')).status,200);assert.equal((await (await req(env,'/api/products?q=%25')).json()).data.length,0);}finally{db.close();}});
test('database errors fail closed without exposing SQL',async()=>{const {db,env}=fixture();db.close();const response=await req(env,'/api/health');assert.equal(response.status,503);assert.deepEqual(await response.json(),{error:'Service temporarily unavailable'});});

test('live filters match individual offers, sort and paginate without leaking unverified prices',async()=>{const {db,env}=fixture();try{
 db.exec("UPDATE supplier_offers SET stock_status='in_stock',stock_quantity=5,delivery_min_days=1,delivery_max_days=3 WHERE id='a'; INSERT INTO supplier_offers(id,supplier_id,variant_id,supplier_sku,dispatch_country,source_region,price_pesewas,status,verified_at,stock_status,delivery_min_days,delivery_max_days) VALUES ('d','s','v','S4','CN','international',50,'active',CURRENT_TIMESTAMP,'on_request',10,20);");
 const list=async q=>(await (await req(env,'/api/products?'+q)).json()).data;
 assert.equal((await list(''))[0].from_price_pesewas,50);
 assert.equal((await list('region=local&stock=in_stock&delivery=7'))[0].from_price_pesewas,100);
 assert.equal((await list('region=international&stock=in_stock')).length,0);
 assert.equal((await list('min=60&max=99')).length,0);
 assert.equal((await list('max=50'))[0].offer_count,1);
 assert.equal((await list('delivery=7'))[0].has_local,1);
 assert.equal((await list('category=audio&q=Speak')).length,1);
 assert.equal((await req(env,'/api/products?sort=bad')).status,400);
 assert.equal((await req(env,'/api/products?min=1.2')).status,400);
 assert.equal((await req(env,'/api/products?min=100&max=50')).status,400);
 assert.equal((await list('limit=1&offset=1')).length,0);
 db.exec("UPDATE suppliers SET verification_status='suspended' WHERE id='s'");
 assert.equal((await list('')).length,0);
 assert.equal((await req(env,'/api/products/speaker')).status,404);
}finally{db.close();}});

test('manual stock requires positive confirmed quantity and exposes a reason',async()=>{const {db,env}=fixture();try{
 db.exec("UPDATE supplier_offers SET stock_status='in_stock',stock_quantity=NULL WHERE id='a'");
 const detail=async()=>(await (await req(env,'/api/products/speaker')).json()).data.offers[0];
 assert.equal((await detail()).stock_status,'unknown');
 assert.equal((await detail()).availability_reason,'unconfirmed');
 db.exec("UPDATE supplier_offers SET stock_quantity=5 WHERE id='a'");
 assert.equal((await detail()).stock_status,'in_stock');
 assert.equal((await detail()).availability_reason,'available');
 db.exec("UPDATE supplier_offers SET stock_status='out_of_stock',stock_quantity=0 WHERE id='a'");
 assert.equal((await detail()).availability_reason,'out_of_stock');
 }finally{db.close();}});
