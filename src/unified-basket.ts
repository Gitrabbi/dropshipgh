export type DirectLine={slug:string;offerId:string;quantity:number};
export type WixLine={productId:string;variantId:string;quantity:number};
export type UnifiedLine=({source:'direct'}&DirectLine)|({source:'wix'}&WixLine);
export const basketKey='dropshipgh-unified-basket-v2';
export const basketEvent='dropshipgh-unified-basket-change';
const oldDirect='dropshipgh-live-basket-v1',oldWix='dropshipgh-wix-basket-v1';
const valid=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,120}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
type State={lines:UnifiedLine[];wishlist:string[]};
function parse(key:string){try{return JSON.parse(localStorage.getItem(key)||'null');}catch{return null;}}
export function normalize(lines:unknown):UnifiedLine[]{
 if(!Array.isArray(lines))return [];
 const result=new Map<string,UnifiedLine>();
 for(const l of lines){
 if(!l||!Number.isInteger(l.quantity)||l.quantity<1||l.quantity>99)continue;
 let line:UnifiedLine;
 if(l.source==='direct'&&valid(l.slug)&&valid(l.offerId))line={source:'direct',slug:l.slug,offerId:l.offerId,quantity:l.quantity};
 else if(l.source==='wix'&&uuid(l.productId)&&uuid(l.variantId))line={source:'wix',productId:l.productId,variantId:l.variantId,quantity:l.quantity};
 else continue;
 const k=line.source==='direct'?'d:'+line.offerId:'w:'+line.productId+':'+line.variantId;
 if(!result.has(k))result.set(k,line);
 }
 return [...result.values()];
}
export function readBasket():State{
 const saved=parse(basketKey),legacy=parse(oldDirect),wix=parse(oldWix);
 const data=saved&&Array.isArray(saved.lines)?saved:{lines:[...(Array.isArray(legacy?.cart)?legacy.cart.map((l:any)=>({...l,source:'direct'})):[]),...(Array.isArray(wix)?wix.map((l:any)=>({...l,source:'wix'})):[])],wishlist:legacy?.wishlist};
 return {lines:normalize(data.lines),wishlist:Array.isArray(data.wishlist)?[...new Set<string>(data.wishlist.filter(valid))].slice(0,100):[]};
}
export function updateBasket(fn:(s:State)=>State){
 const next=fn(readBasket());localStorage.setItem(basketKey,JSON.stringify(next));window.dispatchEvent(new Event(basketEvent));return next;
}
export function directLines(s:State):DirectLine[]{return s.lines.flatMap(l=>l.source==='direct'?[{slug:l.slug,offerId:l.offerId,quantity:l.quantity}]:[]);}
export function wixLines(s:State):WixLine[]{return s.lines.flatMap(l=>l.source==='wix'?[{productId:l.productId,variantId:l.variantId,quantity:l.quantity}]:[]);}
