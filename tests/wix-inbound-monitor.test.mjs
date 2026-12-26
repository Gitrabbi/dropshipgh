import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {reviewKey,inboundSnapshot}=require('../.test-build/worker/wix-inbound-monitor.js');
test('inventory-only changes preserve commercial review; price and variant changes do not',()=>{
 const p={name:'Test',variants:[{id:'v',sku:'sku',price:{actualPrice:{amount:'10'}},visible:true,inventoryStatus:{inStock:true}}]};
 const q=structuredClone(p);q.variants[0].inventoryStatus.inStock=false;
 assert.equal(reviewKey(p),reviewKey(q));
 q.variants[0].price.actualPrice.amount='11';assert.notEqual(reviewKey(p),reviewKey(q));
});
test('reject incomplete or mismatched product snapshots',()=>{
 assert.throws(()=>inboundSnapshot({id:'other'},'id'));
 assert.throws(()=>inboundSnapshot({id:'id',currency:'GHS',productType:'PHYSICAL',variantsInfo:{variants:[]}},'id'));
});
