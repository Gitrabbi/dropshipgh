// All amounts are whole pesewas, rates are basis points. No assumed statutory rates.
export const costKeys=['freight','insurance','duty','import_taxes','handling','local_delivery','other_cost','service_fee','customer_tax'] as const;
export type CostKey=typeof costKeys[number];
export type CostInputs=Record<CostKey,number>&{markup_bps:number;basis:string};
const integer=(v:unknown,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=max;
export function validateCosts(raw:unknown):CostInputs|null{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
 const d=raw as Record<string,unknown>;
 if(!costKeys.every(k=>integer(d[k],100000000000))||!integer(d.markup_bps,100000)||typeof d.basis!=='string'||!d.basis.trim()||d.basis.trim().length>2000)return null;
 return {...Object.fromEntries(costKeys.map(k=>[k,d[k]])),markup_bps:d.markup_bps,basis:d.basis.trim()} as CostInputs;
}
export function calculateCosts(quantity:number,unit:number,inputs:CostInputs){
 if(!Number.isSafeInteger(quantity)||quantity<1||quantity>100000||!integer(unit,100000000000))throw Error('Invalid supplier price or quantity');
 const goods=BigInt(quantity)*BigInt(unit);
 const landed=goods+costKeys.slice(0,7).reduce((sum,k)=>sum+BigInt(inputs[k]),0n);
 const profit=(landed*BigInt(inputs.markup_bps)+5000n)/10000n;
 const beforeTax=landed+profit+BigInt(inputs.service_fee);
 const selling=beforeTax+BigInt(inputs.customer_tax);
 const n=(v:bigint)=>{if(v>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Estimate exceeds supported monetary range');return Number(v);};
 return {goods_pesewas:n(goods),landed_pesewas:n(landed),profit_pesewas:n(profit),service_fee_pesewas:inputs.service_fee,before_tax_pesewas:n(beforeTax),customer_tax_pesewas:inputs.customer_tax,selling_pesewas:n(selling),landed_unit_pesewas:n((landed+BigInt(quantity)/2n)/BigInt(quantity)),selling_unit_pesewas:n((selling+BigInt(quantity)/2n)/BigInt(quantity))};
}
