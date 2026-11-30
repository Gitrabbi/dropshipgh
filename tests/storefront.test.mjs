import test from 'node:test';
import assert from 'node:assert/strict';
import {categories,products,filterProducts,parseBudget} from '../.test-build/catalogue.js';
import {getProductDetail} from '../.test-build/product-details.js';
import {getSourcing,deliveryLabel} from '../.test-build/sourcing.js';
test('catalogue identifiers and categories are consistent',()=>{
 assert.equal(new Set(products.map(p=>p.id)).size,products.length);
 assert.equal(new Set(categories.map(c=>c.id)).size,categories.length);
 for(const p of products){assert.ok(categories.some(c=>c.id===p.categoryId));assert.ok(Number.isSafeInteger(p.pricePesewas)&&p.pricePesewas>=0);assert.equal(p.status,'demo');}
});
test('search supports multiple words, case and punctuation',()=>{assert.ok(filterProducts('','WIRELESS-headphones').some(p=>p.id==='wireless-headphones'));assert.equal(filterProducts('','nonexistent xyz').length,0);});
test('combined filters respect category, budget, region and speed',()=>{const rows=filterProducts('electronics','',{minPesewas:10000,maxPesewas:20000,region:'local',speed:'local-standard'});assert.deepEqual(rows.map(p=>p.id),['portable-speaker']);assert.equal(filterProducts('electronics','',{region:'local',speed:'international-express'}).length,0);});
test('sorting is non-mutating and ordered',()=>{const before=products.map(p=>p.id);for(const sort of ['price-asc','price-desc','name-asc','name-desc']){const rows=filterProducts('','',{sort});for(let i=1;i<rows.length;i++){const a=rows[i-1],b=rows[i];assert.ok(sort==='price-asc'?a.pricePesewas<=b.pricePesewas:sort==='price-desc'?a.pricePesewas>=b.pricePesewas:sort==='name-asc'?a.name.localeCompare(b.name)<=0:a.name.localeCompare(b.name)>=0);}}assert.deepEqual(products.map(p=>p.id),before);});
test('budget parser handles zero, decimals and invalid values',()=>{assert.equal(parseBudget('0'),0);assert.equal(parseBudget('12.34'),1234);for(const v of ['', '-1','NaN','Infinity','1e99'])assert.equal(parseBudget(v),undefined);});
test('all products have unique priced variants and unknown products fail safely',()=>{for(const p of products){const d=getProductDetail(p.id);assert.ok(d.variants.length);assert.equal(new Set(d.variants.map(v=>v.id)).size,d.variants.length);assert.equal(d.variants[0].pricePesewas,p.pricePesewas);for(const v of d.variants)assert.ok(Number.isSafeInteger(v.pricePesewas)&&v.pricePesewas>=0);}assert.equal(getProductDetail('missing'),undefined);});
test('sourcing remains unverified and windows valid',()=>{for(const p of products){const s=getSourcing(p.id);assert.equal(s.verified,false);assert.equal(s.availability,'unverified');if(s.minDays!==null){assert.ok(s.minDays>0&&s.maxDays>=s.minDays);assert.match(deliveryLabel(s),/example/);}else assert.equal(deliveryLabel(s),'Not confirmed');}assert.equal(getSourcing('missing').region,'unconfirmed');assert.equal(getSourcing('constructor').region,'unconfirmed');});
