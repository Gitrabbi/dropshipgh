import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {sellerCentre}=require('../.test-build/worker/seller-centre.js');
test('seller centre isolates stores and rechecks supplier status',async()=>{
 const db=new DatabaseSync(':memory:');
 try{
 db.exec('PRAGMA foreign_keys=ON');
 for(const f of ['0001_foundation.sql','0028_vendor_foundation.sql','0030_vendor_listings.sql','0031_vendor_catalogue_bridge.sql'])db.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
 db.exec("INSERT INTO user_profiles(id,auth_subject,status) VALUES ('u1','u1','active'),('u2','u2','active'); INSERT INTO suppliers(id,name,country_code,verification_status) VALUES ('s1','One','GH','verified'),('s2','Two','GH','verified'); INSERT INTO marketplace_vendors(id,supplier_id,store_name,slug) VALUES ('v1','s1','One','one'),('v2','s2','Two','two'); UPDATE marketplace_vendors SET status='approved',reviewed_by='u2',reviewed_at=CURRENT_TIMESTAMP; INSERT INTO marketplace_vendor_members(vendor_id,user_id,membership_role,status) VALUES ('v1','u1','owner','active'),('v2','u2','owner','active'); INSERT INTO categories(id,slug,name) VALUES ('c','cat','Category'); INSERT INTO products(id,category_id,slug,name) VALUES ('p','c','product','Product'); INSERT INTO product_variants(id,product_id,sku,label) VALUES ('pv','p','sku','Variant'); INSERT INTO supplier_offers(id,supplier_id,variant_id,supplier_sku,dispatch_country,source_region,price_pesewas) VALUES ('o1','s1','pv','a','GH','local',100),('o2','s2','pv','b','GH','local',200)");
 const adapter={prepare(sql){const stmt=db.prepare(sql);return {bind(...args){return {async first(){return stmt.get(...args)||null},async all(){return {results:stmt.all(...args)}}}}}}};
 const call=(suffix='',method='GET')=>sellerCentre(new Request('https://dropshipgh.com/api/account/seller-centre'+suffix,{method}),adapter,'u1');
 assert.deepEqual((await (await call()).json()).stores.map(s=>s.id),['v1']);
 const d=await (await call('?vendor_id=v1')).json();assert.equal(d.metrics.offers,1);assert.deepEqual(d.offers.map(o=>o.id),['o1']);
 assert.equal((await call('?vendor_id=v2')).status,404);
 assert.equal((await call('?vendor_id=v1','POST')).status,405);
 db.exec("UPDATE suppliers SET verification_status='suspended' WHERE id='s1'");
 assert.equal((await call('?vendor_id=v1')).status,404);
 assert.deepEqual((await (await call()).json()).stores,[]);
 }finally{db.close();}
});
