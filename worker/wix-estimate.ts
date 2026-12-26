export function money(value:unknown):number|null{
 if(typeof value!=='string'||!/^\d{1,10}(\.\d{1,2})?$/.test(value))return null;
 const [whole,fraction='']=value.split('.');
 return Number(whole)*100+Number(fraction.padEnd(2,'0'));
}
export function reconcileEstimate(summary:any,expectedSubtotal:number){
 if(!summary||Object.keys(summary.calculationErrors??{}).length||!summary.deliverySummary?.method?.code||summary.deliverySummary.method.pickup!==false||typeof summary.taxSummary?.pricesIncludeTax!=='boolean')return null;
 const p=summary.priceSummary;
 const values=['subtotal','discount','delivery','additionalFees','tax','total'].map(k=>money(p?.[k]?.amount));
 if(values.some(v=>v===null))return null;
 const [subtotal,discount,delivery,fees,tax,total]=values as number[];
 if(subtotal!==expectedSubtotal||discount>subtotal||subtotal-discount+delivery+fees+tax!==total||total<=0||(summary.taxSummary.pricesIncludeTax&&tax!==0))return null;
 return {subtotal_pesewas:subtotal,discount_pesewas:discount,delivery_pesewas:delivery,fees_pesewas:fees,tax_pesewas:tax,total_pesewas:total};
}
