import test from 'node:test';
import assert from 'node:assert/strict';
import payment from '../.test-build/worker/paystack.js';
test('payment configuration explains unavailable test checkout without enabling live keys',()=>{
 const f=payment.testPaymentStatus;
 assert.equal(f({}),'disabled');
 assert.equal(f({PAYSTACK_ENABLED:'true'}),'missing_key');
 assert.equal(f({PAYSTACK_ENABLED:'true',PAYSTACK_SECRET_KEY:'pk_test_abc'}),'invalid_key');
 assert.equal(f({PAYSTACK_ENABLED:'true',PAYSTACK_SECRET_KEY:'sk_live_abc'}),'live_key_refused');
 assert.equal(f({PAYSTACK_ENABLED:' TRUE ',PAYSTACK_SECRET_KEY:' sk_test_abc\n'}),'configured');
 assert.equal(payment.testPaymentsEnabled({PAYSTACK_ENABLED:'false',PAYSTACK_SECRET_KEY:'sk_test_abc'}),false);
});
