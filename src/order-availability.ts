type Stock={stock_status:string;stock_quantity?:number|null};
export function orderLimit(o:Stock|undefined){
 if(!o||o.stock_status==='out_of_stock'||o.stock_quantity===0)return 0;
 if(o.stock_status==='in_stock')return typeof o.stock_quantity==='number'?Math.max(0,Math.min(99,o.stock_quantity)):0;
 return ['unknown','on_request'].includes(o.stock_status)?Math.min(99,o.stock_quantity??99):0;
}
export function orderLabel(o:Stock){return orderLimit(o)===0?'Out of stock':o.stock_status==='in_stock'?'In stock':'Available to order';}
