import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
test('existing sourcing requests remain individual and bulk requests require business and quantity',()=>{
 const db=new DatabaseSync(':memory:');
 try{
 db.exec('PRAGMA foreign_keys=ON');
 for(const f of ['0001_foundation.sql','0006_sourcing_requests.sql'])db.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
 db.exec("INSERT INTO user_profiles(id,auth_subject,status) VALUES ('u','u','active'); INSERT INTO sourcing_requests(id,requester_id,title,description,quantity,delivery_area) VALUES ('old','u','Fan','Fan',1,'Accra')");
 db.exec(readFileSync(new URL('../migrations/0036_reseller_procurement.sql',import.meta.url),'utf8'));
 assert.equal(db.prepare("SELECT request_kind FROM sourcing_requests WHERE id='old'").get().request_kind,'individual');
 const insert=db.prepare("INSERT INTO sourcing_requests(id,requester_id,title,description,quantity,delivery_area,request_kind,business_name) VALUES (?,'u','Fan','Fan',?,'Accra','bulk_reseller',?)");
 assert.throws(()=>insert.run('invalid',1,'Shop'));assert.throws(()=>insert.run('missing',10,''));
 insert.run('bulk',50,'Shop');
 assert.equal(db.prepare("SELECT count(*) AS n FROM sourcing_requests WHERE request_kind='bulk_reseller'").get().n,1);
 assert.throws(()=>db.exec("UPDATE sourcing_requests SET request_kind='individual' WHERE id='bulk'"));
 }finally{db.close();}
});
