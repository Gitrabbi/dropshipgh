import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import readiness from '../.test-build/worker/launch-readiness.js';
test('all migrations apply in order and launch diagnostics remain fail closed',async()=>{
 const db=new DatabaseSync(':memory:');
 try{
 db.exec('PRAGMA foreign_keys=ON');
 const dir=new URL('../migrations/',import.meta.url);
 for(const file of readdirSync(dir).filter(f=>f.endsWith('.sql')).sort())db.exec(readFileSync(new URL(file,dir),'utf8'));
 assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
 assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
 const adapter={prepare(sql){return {async first(){return db.prepare(sql).get()||null;}};}};
 const req=new Request('https://example.test/api/admin/launch-readiness');
 const response=await readiness.launchReadiness(req,adapter,{PAYSTACK_ENABLED:'true',PAYSTACK_SECRET_KEY:'sk_test_sample',EMAIL_PROVIDER:'resend',RESEND_API_KEY:'re_sample',EMAIL_FROM:'accounts@dropshipgh.com'});
 const result=await response.json();
 assert.equal(result.launch_ready,false);
 assert.equal(result.live_commerce_enabled,false);
 assert.equal(result.checks.find(x=>x.id==='schema').status,'pass');
 assert.equal(result.checks.find(x=>x.id==='admin').status,'blocker');
 assert.equal(result.checks.find(x=>x.id==='refunds').status,'blocker');
 assert.equal(result.checks.find(x=>x.id==='email').status,'manual');
 assert.ok(!JSON.stringify(result).includes('sk_test_sample'));
 assert.ok(!JSON.stringify(result).includes('re_sample'));
 const broken=await readiness.launchReadiness(req,{prepare(){throw Error('private SQL details');}},{});
 const failed=await broken.json();
 assert.equal(failed.checks.find(x=>x.id==='schema').status,'blocker');
 assert.ok(!JSON.stringify(failed).includes('private SQL details'));
 }finally{db.close();}
});
