import test from 'node:test';
import assert from 'node:assert/strict';
import math from '../.test-build/worker/catalogue-pricing-math.js';
const inputs={freight:2000,insurance:0,duty:500,import_taxes:300,handling:200,local_delivery:1000,other_cost:0,service_fee:200,customer_tax:0,markup_bps:2500,basis:'Test estimates only'};
test('USD conversion, landed cost and markup use precise integer pesewas',()=>{
 const t=math.cataloguePricing('10','12.50',inputs);
 assert.equal(t.goods_pesewas,12500);assert.equal(t.landed_pesewas,16500);assert.equal(t.profit_pesewas,4125);assert.equal(t.selling_pesewas,20825);
 assert.equal(math.cataloguePricing('0.001','15',inputs).goods_pesewas,2);
});
test('reject missing costs, zero rates, exponent notation and negative inputs',()=>{
 assert.equal(math.validateFx('0'),false);assert.equal(math.validateFx('1e2'),false);assert.equal(math.validateFx('12.345678'),true);
 assert.throws(()=>math.cataloguePricing('10','0',inputs));assert.throws(()=>math.cataloguePricing('10','12',{...inputs,freight:-1}));assert.throws(()=>math.cataloguePricing('10','12',{...inputs,basis:''}));
});
