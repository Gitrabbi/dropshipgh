import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {groupSellerLines}=require('../.test-build/worker/seller-groups.js');
test('groups seller lines without double counting and keeps dispatch regions separate',()=>{
 const line=(offerId,seller_id,source_region,line_pesewas)=>({offerId,seller_id,seller_name:seller_id,source_region,line_pesewas,quantity:1});
 const groups=groupSellerLines([line('1','a','local',100),line('2','b','local',200),line('3','a','local',300),line('4','a','international',400)]);
 assert.equal(groups.length,3);
 assert.equal(groups.reduce((n,g)=>n+g.subtotal_pesewas,0),1000);
 assert.deepEqual(groups.find(g=>g.seller_id==='a'&&g.source_region==='local').items.map(i=>i.offerId),['1','3']);
 assert.ok(groups.every(g=>g.delivery_pesewas===null));
});
