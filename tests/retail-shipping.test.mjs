import test from 'node:test';
import assert from 'node:assert/strict';
import checkout from '../.test-build/worker/checkout.js';
test('configured shipment charge credits embedded unit allowances',()=>{
 const f=checkout.shipmentCharge;
 assert.equal(f(3000,[{local_allowance:null,quantity:2}]),3000);
 assert.equal(f(3000,[{local_allowance:1000,quantity:2}]),1000);
 assert.equal(f(3000,[{local_allowance:2000,quantity:2}]),0);
 assert.equal(f(0,[{local_allowance:1000,quantity:1}]),0);
});
