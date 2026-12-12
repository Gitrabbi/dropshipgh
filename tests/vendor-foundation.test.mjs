import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
test('vendor foundation is opt-in and fails closed on supplier or member suspension',()=>{
 const db=new DatabaseSync(':memory:');
 try{
 db.exec('PRAGMA foreign_keys=ON');
 for(const f of ['0001_foundation.sql','0028_vendor_foundation.sql']) db.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
 db.exec("INSERT INTO suppliers(id,name,country_code,verification_status) VALUES ('local','Local','GH','pending'),('global','Global','CN','verified'); INSERT INTO user_profiles(id,auth_subject,status) VALUES ('owner','owner','active'),('admin','admin','active'),('other','other','active')");
 assert.throws(()=>db.exec("INSERT INTO marketplace_vendors(id,supplier_id,store_name,slug) VALUES ('bad','global','Global','global')"));
 db.exec("INSERT INTO marketplace_vendors(id,supplier_id,store_name,slug) VALUES ('v','local','Local','local'); INSERT INTO marketplace_vendor_members(vendor_id,user_id,membership_role,status) VALUES ('v','owner','owner','active')");
 const count=()=>db.prepare('SELECT count(*) AS n FROM marketplace_vendor_eligible_members').get().n;
 assert.equal(count(),0);
 assert.throws(()=>db.exec("UPDATE marketplace_vendors SET status='approved',reviewed_by='admin',reviewed_at=CURRENT_TIMESTAMP WHERE id='v'"));
 db.exec("UPDATE suppliers SET verification_status='verified' WHERE id='local'; UPDATE marketplace_vendors SET status='approved',reviewed_by='admin',reviewed_at=CURRENT_TIMESTAMP WHERE id='v'");
 assert.equal(count(),1);
 assert.throws(()=>db.exec("INSERT INTO marketplace_vendor_members(vendor_id,user_id,membership_role,status) VALUES ('v','other','owner','active')"));
 db.exec("UPDATE suppliers SET verification_status='suspended' WHERE id='local'");
 assert.equal(count(),0);
 db.exec("UPDATE suppliers SET verification_status='verified' WHERE id='local'; UPDATE user_profiles SET status='suspended' WHERE id='owner'");
 assert.equal(count(),0);
 assert.equal(db.prepare('SELECT count(*) AS n FROM suppliers').get().n,2);
 }finally{db.close();}
});
