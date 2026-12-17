import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {initialWixQuantity}=require('../.test-build/worker/wix-stock-activation.js');
test('initial allocation is limited to one per verified positive variant',()=>{
 for(const q of [1,2,100,100000])assert.equal(initialWixQuantity(q),1);
 for(const q of [null,0,-1,NaN,Infinity,1.5,'10',undefined])assert.equal(initialWixQuantity(q),0);
});
