import test from 'node:test';
import assert from 'node:assert/strict';
import checkout from '../.test-build/worker/checkout.js';
test('published offers can be requested without confirmed stock but known shortages remain blocked',()=>{
 const check=checkout.orderBlocker;
 assert.equal(check({stock_status:'unknown',stock_quantity:null},1),null);
 assert.equal(check({stock_status:'on_request',stock_quantity:null},5),null);
 assert.equal(check({stock_status:'in_stock',stock_quantity:10},10),null);
 assert.ok(check({stock_status:'in_stock',stock_quantity:10},11));
 assert.ok(check({stock_status:'out_of_stock',stock_quantity:0},1));
 assert.ok(check({stock_status:'unknown',stock_quantity:0},1));
 assert.ok(check({stock_status:'in_stock',stock_quantity:null},1));
 assert.ok(check(undefined,1));
 assert.ok(check({stock_status:'unavailable',stock_quantity:null},1));
});
