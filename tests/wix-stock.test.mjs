import test from 'node:test';
import assert from 'node:assert/strict';
import stock from '../.test-build/worker/wix-stock.js';
import orders from '../.test-build/worker/wix-order-audit.js';
test('verified stock is distinguished from unknown stock',()=>{
 assert.equal(stock.verifiedQuantity(500,'in_stock'),500);
 assert.equal(stock.verifiedQuantity(0,'out_of_stock'),0);
 for(const [q,s] of [[500,'unknown'],[null,'in_stock'],[-2,'in_stock'],[1.5,'in_stock'],[0,'in_stock']])assert.equal(stock.verifiedQuantity(q,s),null);
});
test('order evidence retains identifiers without customer details',()=>{
 const d=orders.normalizeOrder({id:'order-1',status:'APPROVED',paymentStatus:'PAID',buyerInfo:{email:'private@example.com'},lineItems:[{id:'line-1',quantity:2,catalogReference:{catalogItemId:'product-1',options:{variantId:'variant-1'}}}]});
 assert.equal(d.lines[0].variant_id,'variant-1');
 assert.equal(d.lines[0].quantity,2);
 assert.equal(JSON.stringify(d).includes('private@example.com'),false);
 assert.equal(orders.normalizeOrder({id:'o',status:'APPROVED',lineItems:[{id:'l',quantity:-1}]}),null);
});
