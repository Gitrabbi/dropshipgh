import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {money,reconcileEstimate}=createRequire(import.meta.url)('../.test-build/worker/wix-estimate.js');
test('money rejects missing and fractional pesewas',()=>{assert.equal(money('328.50'),32850);for(const v of [null,0,'1.001','-1','1e3'])assert.equal(money(v),null);});
test('estimate must reconcile explicit components',()=>{
 const p=Object.fromEntries(Object.entries({subtotal:'100',discount:'5',delivery:'10',additionalFees:'2',tax:'3',total:'110'}).map(([k,amount])=>[k,{amount}]));
 const s={priceSummary:p,deliverySummary:{method:{code:'standard',pickup:false}},taxSummary:{pricesIncludeTax:false}};
 assert.equal(reconcileEstimate(s,10000).total_pesewas,11000);
 delete p.tax;assert.equal(reconcileEstimate(s,10000),null);
});
