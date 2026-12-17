import test from 'node:test';
import assert from 'node:assert/strict';
import sync from '../.test-build/worker/wix-sync.js';
const p={id:'p',name:'Bag',description:'Bag',status:'active'};
const v={variant_id:'v1',sku:'001',options_json:'{"Color":"Blue"}',price_pesewas:12550};
test('multi-variant hidden export preserves options, SKUs and prices',()=>{
 const d=sync.buildDraft(p,[v,{...v,variant_id:'v2',sku:'002',options_json:'{"Color":"Red"}',price_pesewas:15000}]).payload.product;
 assert.equal(d.visible,false);
 assert.equal(d.options[0].choicesSettings.choices.length,2);
 assert.equal(d.variantsInfo.variants[0].price.actualPrice.amount,'125.50');
 assert.equal(d.variantsInfo.variants[1].sku,'002');
 assert.equal(d.variantsInfo.variants[0].inventoryItem,undefined);
});
test('blocks unapproved, ambiguous or duplicate variants',()=>{
 for(const rows of [[{...v,price_pesewas:null}],[v,{...v,sku:'002'}],[v,{...v,sku:'002',options_json:'{"Size":"L"}'}]])assert.equal(sync.buildDraft(p,rows).payload,null);
 assert.equal(sync.buildDraft({...p,status:'draft'},[v]).payload,null);
});

test('long supplier titles are shortened for Wix only',()=>{const name='Outdoor Protective Combat Boots Steel Toe Cap Attack Shield And Anti-stab Safety Boots Wear-resistant High-top';const result=sync.buildDraft({...p,name},[v]);assert.ok(result.payload.product.name.length<=80);assert.ok(name.startsWith(result.payload.product.name));assert.equal(sync.wixProductName('  Switch PRO  Gamepad  '),'Switch PRO Gamepad');});
