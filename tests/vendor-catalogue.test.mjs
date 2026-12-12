import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
test('accepted listing creates a private draft offer on matching catalogue variant',()=>{
 const db=new DatabaseSync(':memory:');
 try{
 db.exec('PRAGMA foreign_keys=ON');
 for(const f of ['0001_foundation.sql','0002_authentication.sql','0028_vendor_foundation.sql','0030_vendor_listings.sql','0031_vendor_catalogue_bridge.sql'])db.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
 for(const id of ['seller','admin']){
 db.prepare("INSERT INTO user_profiles(id,auth_subject,status) VALUES (?,?,'active')").run(id,id);
 db.prepare("INSERT INTO auth_credentials(user_id,email,password_hash,salt,iterations,email_verified_at) VALUES (?,?,'hash','salt',100000,CURRENT_TIMESTAMP)").run(id,id+'@example.test');
 }
 db.exec("INSERT INTO user_roles VALUES ('admin','admin'); INSERT INTO suppliers(id,name,country_code,verification_status) VALUES ('s','Store','GH','verified'); INSERT INTO marketplace_vendors(id,supplier_id,store_name,slug) VALUES ('v','s','Store','store'); UPDATE marketplace_vendors SET status='approved',reviewed_by='admin',reviewed_at=CURRENT_TIMESTAMP; INSERT INTO marketplace_vendor_members(vendor_id,user_id,membership_role,status) VALUES ('v','seller','owner','active'); INSERT INTO categories(id,slug,name,active) VALUES ('c','cat','Category',1); INSERT INTO products(id,category_id,slug,name) VALUES ('p','c','product','Product'); INSERT INTO product_variants(id,product_id,sku,label) VALUES ('pv','p','sku','Standard'); INSERT INTO marketplace_vendor_listings(id,vendor_id,category_id,product_name,description,variant_label,seller_sku,price_pesewas,stock_quantity,delivery_min_days,delivery_max_days,actor_id) VALUES ('l','v','c','Product','','Standard','seller-sku',1200,5,1,3,'seller')");
 const link=db.prepare("INSERT INTO marketplace_listing_links(listing_id,variant_id,offer_id,actor_id) VALUES ('l','pv','o','admin')");
 assert.throws(()=>link.run());
 db.exec("UPDATE marketplace_vendor_listings SET status='submitted',revision=2 WHERE id='l'; UPDATE marketplace_vendor_listings SET status='accepted',revision=3,actor_id='admin',reviewed_by='admin' WHERE id='l'");
 link.run();
 const offer=db.prepare("SELECT status,stock_quantity,price_pesewas FROM supplier_offers WHERE id='o'").get();
 assert.equal(offer.status,'draft');assert.equal(offer.stock_quantity,5);assert.equal(offer.price_pesewas,1200);
 assert.throws(()=>link.run());
 db.exec("UPDATE supplier_offers SET status='active',verified_at=CURRENT_TIMESTAMP WHERE id='o'; UPDATE marketplace_vendors SET status='suspended' WHERE id='v'");
 assert.equal(db.prepare("SELECT status FROM supplier_offers WHERE id='o'").get().status,'suspended');
 }finally{db.close();}
});
