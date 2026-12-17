import type {AuthDB} from './auth';
import {eligible,joins,stockQuantity,stockStatus} from './catalogue-eligibility';
export type StockRow={variant_id:string;sku:string;offer_id:string|null;quantity:number|null;status:string};
export function verifiedQuantity(quantity:unknown,status:unknown):number|null{
 if(status==='out_of_stock')return 0;
 return status==='in_stock'&&typeof quantity==='number'&&Number.isSafeInteger(quantity)&&quantity>0?quantity:null;
}
export async function stockEvidence(db:AuthDB,id:string){
 const rows=(await db.prepare("SELECT v.id variant_id,v.sku,o.id offer_id,("+stockQuantity+") quantity,("+stockStatus+") status"+joins+" WHERE "+eligible+" AND p.id=? ORDER BY v.id,o.id LIMIT 1001").bind(id).all<StockRow>()).results;
 const variants=(await db.prepare("SELECT id variant_id,sku FROM product_variants WHERE product_id=? AND active=1 ORDER BY id LIMIT 101").bind(id).all<{variant_id:string;sku:string}>()).results;
 return variants.map(v=>{const matches=rows.filter(r=>r.variant_id===v.variant_id);const row=matches.length===1&&rows.length<1001?matches[0]:null;return {...v,offer_id:row?.offer_id??null,quantity:row?verifiedQuantity(row.quantity,row.status):null,reason:!row?'Missing or ambiguous approved offer':verifiedQuantity(row.quantity,row.status)===null?'Supplier availability unconfirmed':row.status};});
}
