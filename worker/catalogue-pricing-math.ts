import {calculateCosts,validateCosts} from './truecost-math';
function decimal(v:unknown,max:number){if(typeof v!=='string'||!/^\d{1,10}(?:\.\d{1,6})?$/.test(v)||Number(v)>max)throw Error('Invalid decimal amount');const [a,b='']=v.split('.');return BigInt(a)*1000000n+BigInt(b.padEnd(6,'0'));}
export function validateFx(v:unknown):v is string{try{return decimal(v,10000)>0n;}catch{return false;}}
export function cataloguePricing(usd:string,fx:string,raw:unknown){
 const inputs=validateCosts(raw);if(!inputs||!validateFx(fx))throw Error('Invalid pricing inputs');
 const source=decimal(usd,1e9),rate=decimal(fx,10000);
 // USD × GHS/USD × 100, rounded once to nearest pesewa.
 const goods=(source*rate+5000000000n)/10000000000n;
 if(goods>100000000000n)throw Error('Converted cost exceeds allowed range');
 const totals=calculateCosts(1,Number(goods),inputs);
 return {...totals,contribution_pesewas:totals.profit_pesewas+totals.service_fee_pesewas};
}
