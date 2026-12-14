import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
test('test holds prevent concurrent overbooking and seller records remain test only',()=>{
 const db=new DatabaseSync(':memory:');
 try{
 db.exec('PRAGMA foreign_keys=ON');
 for(const f of ['0001_foundation.sql','0002_authentication.sql','0025_checkout_preparations.sql','0026_paystack_payments.sql','0027_test_orders.sql','0028_vendor_foundation.sql','0030_vendor_listings.sql','0031_vendor_catalogue_bridge.sql','0032_test_seller_orders.sql','0033_test_vendor_fulfilment.sql','0034_test_vendor_earnings.sql','0035_test_settlements.sql','0045_test_transaction_integrity.sql','0046_retail_orders.sql'])db.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
 for(const id of ['seller','admin','buyer']){
 db.prepare("INSERT INTO user_profiles(id,auth_subject,status) VALUES (?,?,'active')").run(id,id);
 db.prepare("INSERT INTO auth_credentials(user_id,email,password_hash,salt,iterations,email_verified_at) VALUES (?,?,'hash','salt',100000,CURRENT_TIMESTAMP)").run(id,id+'@example.test');
 }
 db.exec("INSERT INTO user_roles VALUES ('admin','admin'); INSERT INTO suppliers(id,name,country_code,verification_status) VALUES ('s','Store','GH','verified'); INSERT INTO marketplace_vendors(id,supplier_id,store_name,slug) VALUES ('v','s','Store','store'); UPDATE marketplace_vendors SET status='approved',reviewed_by='admin',reviewed_at=CURRENT_TIMESTAMP; INSERT INTO marketplace_vendor_members(vendor_id,user_id,membership_role,status) VALUES ('v','seller','owner','active'); INSERT INTO categories(id,slug,name,active) VALUES ('c','cat','Category',1); INSERT INTO products(id,category_id,slug,name) VALUES ('p','c','product','Product'); INSERT INTO product_variants(id,product_id,sku,label) VALUES ('pv','p','sku','Standard'); INSERT INTO marketplace_vendor_listings(id,vendor_id,category_id,product_name,description,variant_label,seller_sku,price_pesewas,stock_quantity,delivery_min_days,delivery_max_days,actor_id) VALUES ('l','v','c','Product','','Standard','seller-sku',100,5,1,3,'seller'); UPDATE marketplace_vendor_listings SET status='submitted',revision=2 WHERE id='l'; UPDATE marketplace_vendor_listings SET status='accepted',revision=3,actor_id='admin',reviewed_by='admin' WHERE id='l'; INSERT INTO marketplace_listing_links(listing_id,variant_id,offer_id,actor_id) VALUES ('l','pv','o','admin'); UPDATE supplier_offers SET status='active',verified_at=CURRENT_TIMESTAMP WHERE id='o'");
 const snap=JSON.stringify({items:[{offerId:'o',name:'Product',label:'Standard',quantity:4,unit_pesewas:100,line_pesewas:400,seller_name:'Store'}]});
 for(const n of ['1','2']){
 db.prepare("INSERT INTO checkout_preparations(id,customer_id,request_key,snapshot_json,subtotal_pesewas,local_delivery_pesewas,estimated_total_pesewas,expires_at) VALUES (?,'buyer',?,?,400,0,400,unixepoch()+3600)").run('c'+n,n,snap);
 db.prepare("INSERT INTO payment_quotes(id,checkout_id,customer_id,amount_pesewas,review_note,approved_by,expires_at) VALUES (?,?,'buyer',400,'test','admin',unixepoch()+3600)").run('q'+n,'c'+n);
 }
 const tx=db.prepare("INSERT INTO payment_transactions(reference,quote_id,amount_pesewas,mode,status) VALUES (?,?,400,'test','initializing')");
 db.exec("INSERT INTO standard_checkout_quotes(quote_id) VALUES ('q1'),('q2')");
 assert.equal(db.prepare('SELECT count(*) AS n FROM retail_order_register').get().n,2);
 assert.equal(db.prepare("SELECT order_status FROM retail_order_register WHERE quote_id='q1'").get().order_status,'pending_payment');
 tx.run('t1','q1');assert.throws(()=>tx.run('t2','q2'));
 assert.throws(()=>db.exec("UPDATE supplier_offers SET stock_quantity=3 WHERE id='o'"));
 db.exec("UPDATE marketplace_test_holds SET expires_at=unixepoch()-1 WHERE payment_reference='t1'");
 tx.run('t2','q2');
 db.exec("UPDATE payment_transactions SET status='paid',provider_id='2',verified_at=CURRENT_TIMESTAMP WHERE reference='t2'");
 assert.equal(db.prepare("SELECT id FROM test_orders WHERE payment_reference='t2'").get().id,'test-t2');
 db.exec("UPDATE payment_transactions SET status='paid',provider_id='1',verified_at=CURRENT_TIMESTAMP WHERE reference='t1'");
 assert.equal(db.prepare("SELECT reason FROM test_payment_reviews WHERE reference='t1'").get().reason,'stock_or_supplier_review');
 assert.equal(db.prepare("SELECT order_status FROM retail_order_register WHERE quote_id='q1'").get().order_status,'on_hold');
 assert.equal(db.prepare("SELECT order_status FROM retail_order_register WHERE quote_id='q2'").get().order_status,'processing');
 assert.equal(db.prepare("SELECT count(*) AS n FROM test_orders WHERE payment_reference='t1'").get().n,0);
 assert.throws(()=>db.exec("UPDATE payment_transactions SET amount_pesewas=1 WHERE reference='t2'"));
 assert.equal(db.prepare('SELECT count(*) AS n FROM marketplace_test_seller_orders').get().n,1);
 const earnings=db.prepare('SELECT * FROM marketplace_test_earnings_status').get();
 assert.equal(earnings.gross_pesewas,400);
 assert.equal(earnings.commission_pesewas,40);
 assert.equal(earnings.net_pesewas,360);
 assert.equal(earnings.settlement_state,'pending');
 assert.throws(()=>db.exec("INSERT INTO marketplace_test_commission_policy(revision,rate_bps,hold_days,actor_id) VALUES (2,2000,0,'seller')"));
 db.exec("INSERT INTO marketplace_test_commission_policy(revision,rate_bps,hold_days,actor_id) VALUES (2,2000,0,'admin')");
 assert.equal(db.prepare('SELECT rate_bps FROM marketplace_test_earnings_status').get().rate_bps,1000);
 assert.throws(()=>db.exec('UPDATE marketplace_test_earnings SET commission_pesewas=0,net_pesewas=400'));
 assert.equal(db.prepare("SELECT stock_quantity FROM supplier_offers WHERE id='o'").get().stock_quantity,5);
 assert.equal(db.prepare('SELECT count(*) AS n FROM marketplace_active_test_holds').get().n,0);
 const event=db.prepare("INSERT INTO marketplace_test_fulfilment_events(id,test_order_id,supplier_id,source_region,actor_id,revision,state,note) VALUES (?,'test-t2','s','local',?,?,?,?)");
 assert.throws(()=>event.run('skip','seller',1,'delivered',''));
 assert.throws(()=>event.run('wrong','buyer',1,'accepted',''));
 assert.throws(()=>event.run('cancel','seller',1,'cancelled',''));
 event.run('e1','seller',1,'accepted','');
 assert.throws(()=>event.run('stale','seller',1,'processing',''));
 for(const [rev,state] of [[2,'processing'],[3,'ready_for_dispatch'],[4,'shipped'],[5,'delivered']])event.run('e'+rev,'seller',rev,state,'');
 assert.equal(db.prepare('SELECT fulfilment_state FROM marketplace_test_fulfilment_current').get().fulfilment_state,'delivered');
 assert.equal(db.prepare("SELECT order_status FROM retail_order_register WHERE quote_id='q2'").get().order_status,'completed');
 assert.equal(db.prepare('SELECT settlement_state FROM marketplace_test_earnings_status').get().settlement_state,'hold');
 assert.throws(()=>db.exec("INSERT INTO marketplace_test_settlements(id,test_order_id,supplier_id,source_region,amount_pesewas,requested_by) VALUES ('settlement','test-t2','s','local',360,'seller')"));
 // Use a temporary clock-independent fixture: a second policy with zero hold
 // is tested separately from the immutable original seven-day earnings.
 assert.equal(db.prepare('SELECT reconciliation_state FROM marketplace_test_settlement_reconciliation').get().reconciliation_state,'hold');
 assert.equal(db.prepare('SELECT count(*) AS n FROM marketplace_test_settlements').get().n,0);
 assert.throws(()=>event.run('late','seller',6,'cancelled','reason'));
 assert.throws(()=>db.exec("DELETE FROM marketplace_test_fulfilment_events WHERE id='e1'"));
 assert.equal(db.prepare("SELECT count(*) AS n FROM audit_events WHERE entity_type='marketplace_test_fulfilment_events'").get().n,5);
 }finally{db.close();}
});
