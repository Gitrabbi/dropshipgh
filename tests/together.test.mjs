import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
test('group sourcing interest respects campaign state, verified users and capacity',()=>{
 const db=new DatabaseSync(':memory:');
 try{
 db.exec('PRAGMA foreign_keys=ON');
 for(const f of ['0001_foundation.sql','0002_authentication.sql','0039_together_campaigns.sql','0040_together_confirmation.sql','0041_together_allocations.sql','0042_together_distribution.sql','0043_business_inventory.sql','0028_vendor_foundation.sql','0044_business_resale_plans.sql'])db.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
 for(const id of ['buyer','other','admin']){
 db.prepare("INSERT INTO user_profiles(id,auth_subject,status) VALUES (?,?,'active')").run(id,id);
 db.prepare("INSERT INTO auth_credentials(user_id,email,password_hash,salt,iterations,email_verified_at) VALUES (?,?,'hash','salt',100000,CURRENT_TIMESTAMP)").run(id,id+'@example.test');
 db.prepare("INSERT INTO user_roles(user_id,role_id) VALUES (?,?)").run(id,id==='admin'?'admin':'customer');
 }
 db.exec("INSERT INTO suppliers(id,name,country_code,verification_status) VALUES ('s','Supplier','GH','verified'); INSERT INTO together_campaigns(id,supplier_id,title,description,unit_pesewas,moq,capacity,per_customer_limit,deadline,evidence,actor_id) VALUES ('c','s','Fans','Fans',100,10,12,8,unixepoch()+3600,'Reviewed','admin')");
 const join=db.prepare("INSERT INTO together_commitments(campaign_id,user_id,quantity) VALUES ('c',?,?)");
 assert.throws(()=>join.run('buyer',5));
 db.exec("UPDATE together_campaigns SET status='open',revision=2 WHERE id='c'");
 assert.throws(()=>join.run('admin',5));assert.throws(()=>join.run('buyer',9));
 join.run('buyer',8);assert.throws(()=>join.run('other',5));join.run('other',4);
 assert.equal(db.prepare("SELECT joined_units FROM together_campaign_summary").get().joined_units,12);
 assert.throws(()=>db.exec("UPDATE together_commitments SET quantity=5,revision=2 WHERE user_id='other'"));
 db.exec("UPDATE together_commitments SET quantity=0,revision=2 WHERE user_id='buyer'");
 assert.equal(db.prepare("SELECT participants FROM together_campaign_summary").get().participants,1);
 db.exec("UPDATE suppliers SET verification_status='suspended' WHERE id='s'");
 assert.equal(db.prepare("SELECT effective_status FROM together_campaign_summary").get().effective_status,'review_required');
 assert.throws(()=>db.exec("UPDATE together_commitments SET quantity=5,revision=2 WHERE user_id='other'"));
 db.exec("UPDATE together_campaigns SET status='closed',revision=3 WHERE id='c'");
 assert.throws(()=>db.exec("UPDATE together_commitments SET quantity=0,revision=2 WHERE user_id='other'"));
 assert.throws(()=>db.exec("INSERT INTO together_rounds(campaign_id,final_unit_pesewas,final_moq,supplier_capacity,deadline,terms,evidence,actor_id) VALUES ('c',90,10,12,unixepoch()+3600,'Terms','Reviewed','admin')"));
 // Independent eligible campaign; exercise second-stage quantity and authorization gates.
 db.exec("UPDATE suppliers SET verification_status='verified' WHERE id='s'; INSERT INTO together_campaigns(id,supplier_id,title,description,unit_pesewas,moq,capacity,per_customer_limit,deadline,evidence,actor_id) VALUES ('d','s','Fans','Fans',100,10,12,8,unixepoch()+3600,'Reviewed','admin'); UPDATE together_campaigns SET status='open',revision=2 WHERE id='d'; INSERT INTO together_commitments(campaign_id,user_id,quantity) VALUES ('d','buyer',6),('d','other',4); UPDATE together_campaigns SET status='closed',revision=3 WHERE id='d'; INSERT INTO together_rounds(campaign_id,final_unit_pesewas,final_moq,supplier_capacity,deadline,terms,evidence,actor_id) VALUES ('d',90,10,12,unixepoch()+3600,'Terms','Reviewed','admin')");
 const confirm=db.prepare("INSERT INTO together_confirmations(campaign_id,user_id,quantity) VALUES ('d',?,?)");
 assert.throws(()=>confirm.run('admin',1));assert.throws(()=>confirm.run('buyer',7));
 confirm.run('buyer',6);confirm.run('other',4);
 assert.equal(db.prepare("SELECT confirmed_units FROM together_round_summary WHERE campaign_id='d'").get().confirmed_units,10);
 assert.throws(()=>db.exec("UPDATE together_rounds SET status='qualified',revision=2 WHERE campaign_id='d'"));
 assert.throws(()=>db.exec("INSERT INTO together_payment_batches(campaign_id,deadline,actor_id) VALUES ('d',unixepoch()+3600,'admin')"));
 // Advance fixture clock by replacing only the immutable deadline guard in this isolated test.
 db.exec("DROP TRIGGER together_round_update");
 db.exec("UPDATE together_rounds SET deadline=unixepoch()-1 WHERE campaign_id='d'");
 db.exec("UPDATE together_rounds SET status='qualified',revision=2 WHERE campaign_id='d'");
 db.exec("INSERT INTO together_payment_batches(campaign_id,deadline,actor_id) VALUES ('d',unixepoch()+3600,'admin')");
 assert.equal(db.prepare("SELECT allocated_units FROM together_payment_summary WHERE campaign_id='d'").get().allocated_units,10);
 assert.equal(db.prepare("SELECT allocated_pesewas FROM together_payment_summary WHERE campaign_id='d'").get().allocated_pesewas,900);
 assert.throws(()=>db.exec("UPDATE together_allocations SET status='simulated_paid',revision=2,actor_id='buyer' WHERE user_id='buyer'"));
 db.exec("UPDATE together_allocations SET status='simulated_paid',revision=2,actor_id='admin' WHERE user_id='buyer'");
 assert.equal(db.prepare("SELECT simulated_paid_units FROM together_payment_summary WHERE campaign_id='d'").get().simulated_paid_units,6);
 assert.throws(()=>db.exec("UPDATE together_allocations SET status='simulated_paid',revision=3,actor_id='admin' WHERE user_id='buyer'"));
 db.exec("UPDATE together_allocations SET status='declined',revision=2,actor_id='other' WHERE user_id='other'");
 assert.equal(db.prepare("SELECT simulated_paid_pesewas FROM together_payment_summary WHERE campaign_id='d'").get().simulated_paid_pesewas,540);
 assert.throws(()=>db.exec("INSERT INTO together_payment_batches(campaign_id,deadline,actor_id) VALUES ('d',unixepoch()+3600,'admin')"));
 const prepare=db.prepare("INSERT INTO together_test_procurement(campaign_id,quantity,actor_id) VALUES ('d',?,'admin')");
 assert.throws(()=>prepare.run(6)); // Deadline open and insufficient test-paid MOQ.
 // Test-only clock/fixture manipulation; production deadlines and allocations remain immutable.
 db.exec("DROP TRIGGER together_batch_no_update; UPDATE together_payment_batches SET deadline=unixepoch()-1 WHERE campaign_id='d'");
 assert.throws(()=>prepare.run(6)); // Deadline closed but MOQ missed.
 db.exec("DROP TRIGGER together_allocation_update; UPDATE together_allocations SET status='simulated_paid' WHERE campaign_id='d' AND user_id='other'");
 assert.throws(()=>prepare.run(9));prepare.run(10);assert.throws(()=>prepare.run(10));
 assert.equal(db.prepare("SELECT sum(quantity) AS n FROM together_test_distribution WHERE campaign_id='d'").get().n,10);
 assert.throws(()=>db.exec("UPDATE together_test_distribution SET status='ready_test',revision=2 WHERE campaign_id='d' AND user_id='buyer'"));
 assert.throws(()=>db.exec("UPDATE together_test_procurement SET status='received_test',revision=2,customer_update='Test' WHERE campaign_id='d'"));
 db.exec("UPDATE together_test_procurement SET status='ordered_test',revision=2,customer_update='Test order' WHERE campaign_id='d'; UPDATE together_test_procurement SET status='in_transit_test',revision=3,customer_update='Test transit' WHERE campaign_id='d'; UPDATE together_test_procurement SET status='received_test',revision=4,customer_update='Test receipt' WHERE campaign_id='d'");
 assert.throws(()=>db.exec("UPDATE together_test_distribution SET status='delivered_test',revision=2 WHERE campaign_id='d' AND user_id='buyer'"));
 db.exec("UPDATE together_test_distribution SET status='ready_test',revision=2 WHERE campaign_id='d' AND user_id='buyer'; UPDATE together_test_distribution SET status='delivered_test',revision=3 WHERE campaign_id='d' AND user_id='buyer'");
 assert.equal(db.prepare("SELECT status FROM together_test_distribution WHERE campaign_id='d' AND user_id='buyer'").get().status,'delivered_test');
 const importLot=db.prepare("INSERT INTO business_test_inventory(campaign_id,user_id,quantity,unit_pesewas) VALUES ('d',?,?,?)");
 assert.throws(()=>importLot.run('other',4,90)); // Not delivered.
 assert.throws(()=>importLot.run('buyer',7,90));
 assert.throws(()=>importLot.run('buyer',6,91));
 importLot.run('buyer',6,90);
 assert.throws(()=>importLot.run('buyer',6,90));
 assert.equal(db.prepare("SELECT acquisition_pesewas FROM business_test_inventory_register WHERE user_id='buyer'").get().acquisition_pesewas,540);
 assert.equal(db.prepare("SELECT count(*) AS n FROM business_test_inventory_sources WHERE user_id='buyer' AND import_status='eligible'").get().n,0);
 assert.throws(()=>db.exec("UPDATE business_test_inventory SET quantity=10"));
 db.exec("INSERT INTO marketplace_vendors(id,supplier_id,store_name,slug) VALUES ('v','s','Store','store'); UPDATE marketplace_vendors SET status='approved',reviewed_by='admin',reviewed_at=CURRENT_TIMESTAMP WHERE id='v'; INSERT INTO marketplace_vendor_members(vendor_id,user_id,membership_role,status) VALUES ('v','buyer','owner','active')");
 const plan=db.prepare("INSERT INTO business_test_resale_plans(id,campaign_id,user_id,vendor_id,title,quantity,unit_cost_pesewas,resale_unit_pesewas,commission_bps,other_cost_pesewas) VALUES (?,'d','buyer','v','Fans',?,90,150,1000,10)");
 assert.throws(()=>plan.run('oversize',7));plan.run('p',4);
 assert.throws(()=>plan.run('excess',3));
 assert.equal(db.prepare("SELECT projected_profit_pesewas FROM business_test_resale_summary WHERE id='p'").get().projected_profit_pesewas,170);
 assert.throws(()=>db.exec("UPDATE business_test_resale_plans SET quantity=2 WHERE id='p'"));
 db.exec("UPDATE business_test_resale_plans SET status='archived',revision=2 WHERE id='p'");
 plan.run('p2',6);
 const summary=db.prepare("SELECT effective_status AS status,count(*) AS plans,sum(projected_profit_pesewas) AS projected_profit_pesewas FROM business_test_resale_summary WHERE user_id=? GROUP BY effective_status");
 assert.equal(summary.all('other').length,0);
 assert.equal(summary.all('buyer').find(x=>x.status==='simulation_only').plans,1);
 assert.equal(summary.all('buyer').find(x=>x.status==='archived').plans,1);
 const group=db.prepare("SELECT sum(j.quantity) AS interest_units,sum(f.quantity) AS confirmed_units,sum(CASE WHEN d.status='delivered_test' THEN d.quantity ELSE 0 END) AS delivered_units FROM together_commitments j LEFT JOIN together_confirmations f ON f.campaign_id=j.campaign_id AND f.user_id=j.user_id LEFT JOIN together_test_distribution d ON d.campaign_id=j.campaign_id AND d.user_id=j.user_id WHERE j.user_id=? AND j.quantity>0");
 assert.equal(group.get('buyer').delivered_units,6);
 assert.equal(group.get('other').delivered_units,0);
 // Restore the fixture to its prior confirmation stage for existing tests.
 db.exec("UPDATE together_rounds SET status='confirming',revision=1,deadline=unixepoch()+3600 WHERE campaign_id='d'");
 db.exec("UPDATE together_confirmations SET quantity=0,revision=2 WHERE campaign_id='d' AND user_id='other'");
 assert.equal(db.prepare("SELECT confirmed_units FROM together_round_summary WHERE campaign_id='d'").get().confirmed_units,6);
 db.exec("UPDATE together_rounds SET status='cancelled',revision=2 WHERE campaign_id='d'");
 assert.throws(()=>db.exec("UPDATE together_confirmations SET quantity=4,revision=3 WHERE campaign_id='d' AND user_id='other'"));
 }finally{db.close();}
});
