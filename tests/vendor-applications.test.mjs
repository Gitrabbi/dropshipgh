import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
test('vendor application approval creates exactly one scoped store and audit trail',()=>{
 const db=new DatabaseSync(':memory:');
 try{
 db.exec('PRAGMA foreign_keys=ON');
 for(const f of ['0001_foundation.sql','0002_authentication.sql','0028_vendor_foundation.sql','0029_vendor_applications.sql'])db.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
 for(const id of ['customer','admin']){
 db.prepare("INSERT INTO user_profiles(id,auth_subject,status) VALUES (?,?,'active')").run(id,id);
 db.prepare("INSERT INTO auth_credentials(user_id,email,password_hash,salt,iterations,email_verified_at) VALUES (?,?, 'hash','salt',100000,CURRENT_TIMESTAMP)").run(id,id+'@example.test');
 }
 db.exec("INSERT INTO user_roles VALUES ('admin','admin'),('customer','customer'); INSERT INTO marketplace_vendor_applications(id,applicant_id,store_name,slug,location,business_description) VALUES ('a','customer','Test Store','test-store','Accra','Retail')");
 assert.throws(()=>db.exec("UPDATE marketplace_vendor_applications SET status='approved',reviewed_by='customer',reviewed_at=CURRENT_TIMESTAMP WHERE id='a'"));
 assert.equal(db.prepare('SELECT count(*) AS n FROM marketplace_vendors').get().n,0);
 db.exec("UPDATE marketplace_vendor_applications SET status='approved',reviewed_by='admin',reviewed_at=CURRENT_TIMESTAMP WHERE id='a'");
 assert.equal(db.prepare("SELECT user_id FROM marketplace_vendor_eligible_members WHERE vendor_id='a'").get().user_id,'customer');
 assert.equal(db.prepare('SELECT count(*) AS n FROM audit_events').get().n,2);
 assert.throws(()=>db.exec("UPDATE marketplace_vendor_applications SET status='approved' WHERE id='a'"));
 assert.equal(db.prepare('SELECT count(*) AS n FROM suppliers').get().n,1);
 assert.equal(db.prepare("SELECT count(*) AS n FROM user_roles WHERE user_id='customer' AND role_id='admin'").get().n,0);
 }finally{db.close();}
});
