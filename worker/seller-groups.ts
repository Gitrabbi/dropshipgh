export type SellerLine={offerId:string;quantity:number;line_pesewas:number|null;seller_id:string;seller_name:string;source_region:string};
export function groupSellerLines<T extends SellerLine>(items:T[]){
 const groups=new Map<string,{seller_id:string;seller_name:string;source_region:string;items:T[];subtotal_pesewas:number;delivery_pesewas:number|null}>();
 for(const item of items){
 const key=item.seller_id+'|'+item.source_region;
 let group=groups.get(key);
 if(!group){group={seller_id:item.seller_id,seller_name:item.seller_name,source_region:item.source_region,items:[],subtotal_pesewas:0,delivery_pesewas:null};groups.set(key,group);}
 group.items.push(item);group.subtotal_pesewas+=item.line_pesewas??0;
 }
 return [...groups.values()].sort((a,b)=>(a.seller_id+'|'+a.source_region).localeCompare(b.seller_id+'|'+b.source_region));
}
