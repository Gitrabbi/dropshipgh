import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
test('vendor listing submissions remain private and enforce membership and review',()=>{
 const db=new DatabaseSync(':memory:');
 try{
 db.exec('PRAGMA foreign_keys=ON');
 for(const f of ['0001_foundation.sql','0002_authentication.sql','0028_vendor_foundation.sql','0030_vendor_listings.sql'])db.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
 for(const id of ['seller','other','admin']){
 db.prepare("INSERT INTO user_profiles(id,auth_subject,status) VALUES (?,?,'active')").run(id,id);
 db.prepare("INSERT INTO auth_credentials(user_id,email,password_hash,salt,iterations,email_verified_at) VALUES (?,?,'hash','salt',100000,CURRENT_TIMESTAMP)").run(id,id+'@example.test');
 }
 db.exec("INSERT INTO user_roles VALUES ('admin','admin'); INSERT INTO suppliers(id,name,country_code,verification_status) VALUES ('s','Store','GH','verified'); INSERT INTO marketplace_vendors(id,supplier_id,store_name,slug) VALUES ('v','s','Store','store'); UPDATE marketplace_vendors SET status='approved',reviewed_by='admin',reviewed_at=CURRENT_TIMESTAMP; INSERT INTO marketplace_vendor_members(vendor_id,user_id,membership_role,status) VALUES ('v','seller','owner','active'); INSERT INTO categories(id,slug,name,active) VALUES ('c','cat','Category',1)");
 const insert=db.prepare("INSERT INTO marketplace_vendor_listings(id,vendor_id,category_id,product_name,description,variant_label,seller_sku,price_pesewas,stock_quantity,delivery_min_days,delivery_max_days,actor_id) VALUES ('l','v','c','Product','','Standard','sku',100,5,1,3,?)");
 assert.throws(()=>insert.run('other'));insert.run('seller');
 assert.throws(()=>db.exec("UPDATE marketplace_vendor_listings SET actor_id='other',revision=2 WHERE id='l'"));
 db.exec("UPDATE marketplace_vendor_listings SET status='submitted',revision=2 WHERE id='l'");
 assert.throws(()=>db.exec("UPDATE marketplace_vendor_listings SET status='accepted',revision=3,reviewed_by='seller' WHERE id='l'"));
 db.exec("UPDATE marketplace_vendor_listings SET status='accepted',revision=3,actor_id='admin',reviewed_by='admin' WHERE id='l'");
 assert.equal(db.prepare('SELECT count(*) AS n FROM supplier_offers').get().n,0);
 assert.equal(db.prepare('SELECT count(*) AS n FROM products').get().n,0);
 assert.equal(db.prepare('SELECT count(*) AS n FROM audit_events').get().n,3);
 }finally{db.close();}
});
