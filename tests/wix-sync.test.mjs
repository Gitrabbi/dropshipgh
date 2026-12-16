import test from 'node:test';
import assert from 'node:assert/strict';
import sync from '../.test-build/worker/wix-sync.js';
test('pilot exports approved price as hidden physical listing without inventory',()=>{
 const row={id:'p',name:'Bag',description:'Bag',sku:'001',price_pesewas:12550,variant_count:1,offer_count:1,options_json:'{}'};
 const p=sync.draftPayload(row).product;
 assert.equal(p.visible,false);
 assert.equal(p.variantsInfo.variants[0].price.actualPrice.amount,'125.50');
 assert.equal(p.variantsInfo.variants[0].sku,'001');
 assert.equal(p.variantsInfo.variants[0].inventoryItem,undefined);
 for(const change of [{variant_count:2},{offer_count:2},{price_pesewas:0},{options_json:'{"color":"Blue"}'},{options_json:'invalid'}])assert.equal(sync.draftPayload({...row,...change}),null);
});
