import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {safeCheckoutUrl,cartItems,matchesCart}=require('../.test-build/worker/wix-cart.js');
test('checkout destination must match configured HTTPS host',()=>{
 assert.equal(safeCheckoutUrl('https://example.com/checkout','example.com'),'https://example.com/checkout');
 for(const u of ['http://example.com/checkout','https://example.com.evil.test/checkout','https://user@example.com/checkout','https://example.com:444/checkout'])assert.equal(safeCheckoutUrl(u,'example.com'),null);
});
test('cart matching rejects adjusted quantity and duplicate input',()=>{
 const l={productId:'00000000-0000-0000-0000-000000000001',variantId:'00000000-0000-0000-0000-000000000002',quantity:2};
 const items=cartItems([l]);
 const cart={lineItems:[{source:{catalogReference:items[0].catalogReference},quantityInfo:{requestedQuantity:2,quantity:2}}]};
 assert.equal(matchesCart(cart,items),true);
 cart.lineItems[0].quantityInfo.quantity=1;assert.equal(matchesCart(cart,items),false);
 assert.throws(()=>cartItems([l,l]));
});
