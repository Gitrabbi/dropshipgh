import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
test('wholesale quotations require current reviewed estimates and owner decisions',()=>{
 const db=new DatabaseSync(':memory:');
 try{
 db.exec('PRAGMA foreign_keys=ON');
 for(const f of ['0001_foundation.sql','0002_authentication.sql','0006_sourcing_requests.sql','0009_sourcing_candidates.sql','0010_truecost.sql','0036_reseller_procurement.sql','0037_reseller_quotations.sql','0038_reseller_procurement_orders.sql'])db.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
 for(const id of ['buyer','other','admin']){
 db.prepare("INSERT INTO user_profiles(id,auth_subject,status) VALUES (?,?,'active')").run(id,id);
 db.prepare("INSERT INTO auth_credentials(user_id,email,password_hash,salt,iterations,email_verified_at) VALUES (?,?,'hash','salt',100000,CURRENT_TIMESTAMP)").run(id,id+'@example.test');
 }
 db.exec("INSERT INTO user_roles VALUES ('admin','admin'); INSERT INTO suppliers(id,name,country_code,verification_status) VALUES ('s','Supplier','GH','verified'); INSERT INTO sourcing_requests(id,requester_id,title,description,quantity,delivery_area,request_kind,business_name,status) VALUES ('r','buyer','Fan','Fan',100,'Accra','bulk_reseller','Shop','sourcing'); INSERT INTO sourcing_candidates(id,request_id,supplier_id,product_name,dispatch_country,unit_price_pesewas,minimum_quantity,available_quantity,delivery_min_days,delivery_max_days,evidence,status,actor_id) VALUES ('c','r','s','Fan','GH',100,50,100,1,3,'Reviewed','selected','admin'); INSERT INTO sourcing_cost_estimates(candidate_id,candidate_revision,request_revision,quantity,unit_price_pesewas,inputs_json,totals_json,actor_id) VALUES ('c',0,0,100,100,'{}','{\"selling_pesewas\":12000,\"customer_tax_pesewas\":0}','admin')");
 const issue=db.prepare("INSERT INTO reseller_quotations(id,request_id,candidate_id,candidate_revision,request_revision,estimate_revision,quantity,product_name,dispatch_country,delivery_min_days,delivery_max_days,total_pesewas,customer_tax_pesewas,customer_note,issued_by,expires_at) VALUES (?,'r','c',0,0,0,100,'Fan','GH',1,3,12000,0,'Non-binding','admin',unixepoch()+?)");
 assert.throws(()=>issue.run('expired',-1));issue.run('q',3600);assert.throws(()=>issue.run('duplicate',3600));
 assert.throws(()=>db.exec("UPDATE reseller_quotations SET status='accepted',revision=2,decision_by='other' WHERE id='q'"));
 db.exec("UPDATE reseller_quotations SET status='accepted',revision=2,decision_by='buyer' WHERE id='q'");
 const create=db.prepare("INSERT INTO reseller_procurement_cases(id,quote_id,actor_id) VALUES ('case','q',?)");
 assert.throws(()=>create.run('other'));create.run('buyer');assert.throws(()=>create.run('buyer'));
 assert.throws(()=>db.exec("UPDATE reseller_procurement_cases SET status='payment_preparation',revision=2,actor_id='admin',review_evidence='Confirmed',customer_update='Reviewed' WHERE id='case'"));
 assert.throws(()=>db.exec("UPDATE reseller_procurement_cases SET status='supplier_reconfirmed',revision=2,actor_id='buyer',review_evidence='Confirmed',customer_update='Reviewed' WHERE id='case'"));
 db.exec("UPDATE reseller_procurement_cases SET status='supplier_reconfirmed',revision=2,actor_id='admin',review_evidence='Confirmed',customer_update='Reviewed' WHERE id='case'");
 db.exec("UPDATE reseller_procurement_cases SET status='payment_preparation',revision=3 WHERE id='case'");
 assert.equal(db.prepare('SELECT effective_status FROM reseller_procurement_current').get().effective_status,'payment_preparation');
 db.exec("UPDATE sourcing_candidates SET revision=1 WHERE id='c'");
 assert.equal(db.prepare('SELECT effective_status FROM reseller_procurement_current').get().effective_status,'review_required');
 db.exec("UPDATE reseller_procurement_cases SET status='cancelled',revision=4,actor_id='buyer' WHERE id='case'");
 assert.equal(db.prepare("SELECT effective_status FROM reseller_quote_current WHERE id='q'").get().effective_status,'accepted');
 assert.throws(()=>db.exec("UPDATE reseller_quotations SET status='accepted',revision=2,decision_by='buyer' WHERE id='q'"));
 db.exec("UPDATE reseller_quotations SET status='withdrawn',revision=3,decision_by='admin' WHERE id='q'; UPDATE sourcing_cost_estimates SET candidate_revision=1,revision=1 WHERE candidate_id='c'");
 assert.throws(()=>issue.run('stale-basis',3600));
 }finally{db.close();}
});
