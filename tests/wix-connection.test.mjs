import test from 'node:test';
import assert from 'node:assert/strict';
import wix from '../.test-build/worker/wix-connection.js';
test('Wix configuration requires enabled flag, key and valid site id',()=>{
 const c={WIX_ENABLED:'true',WIX_API_KEY:'dummy-secret',WIX_SITE_ID:'5f81b6df-526f-4b58-bf32-23c82ca15632'};
 assert.equal(wix.wixStatus(c).configured,true);
 assert.equal(wix.wixStatus({...c,WIX_ENABLED:'false'}).configured,false);
 assert.equal(wix.wixStatus({...c,WIX_API_KEY:''}).configured,false);
 assert.equal(wix.wixStatus({...c,WIX_SITE_ID:'wrong'}).configured,false);
 assert.ok(!JSON.stringify(wix.wixStatus(c)).includes('dummy-secret'));
});
