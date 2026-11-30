import {createContext,useContext,useEffect,useState,type ReactNode} from 'react';
import {getProductDetail} from './product-details';
import {products,formatPrice} from './catalogue';
import {SourcingInfo} from './SourcingInfo';
export interface CartLine {productId:string;variantId:string;quantity:number}
interface Basket {cart:CartLine[];wishlist:string[]}
const key='dropshipgh-basket-v1';
const limit=99;
function read():Basket{
 try{const raw=JSON.parse(localStorage.getItem(key)||'{}');const cart:CartLine[]=[];
 if(Array.isArray(raw.cart))for(const row of raw.cart){if(!row||typeof row.productId!=='string'||typeof row.variantId!=='string'||!Number.isInteger(row.quantity)||row.quantity<1||!getProductDetail(row.productId)?.variants.some(v=>v.id===row.variantId))continue;const existing=cart.find(c=>c.variantId===row.variantId&&c.productId===row.productId);if(existing)existing.quantity=Math.min(limit,existing.quantity+row.quantity);else cart.push({productId:row.productId,variantId:row.variantId,quantity:Math.min(limit,row.quantity)});}
 const wishlist=Array.isArray(raw.wishlist)?[...new Set<string>(raw.wishlist.filter((id:unknown)=>typeof id==='string'&&products.some(p=>p.id===id)))]:[];
 return {cart,wishlist};}catch{return {cart:[],wishlist:[]};}
}
interface BasketContext extends Basket{add:(productId:string,variantId:string,quantity?:number)=>void;setQuantity:(productId:string,variantId:string,quantity:number)=>void;toggleWish:(id:string)=>void;count:number;subtotal:number;storageWarning:boolean}
const Context=createContext<BasketContext|null>(null);
export function BasketProvider({children}:{children:ReactNode}){
 const [basket,setBasket]=useState(read);const [storageWarning,setStorageWarning]=useState(false);
 useEffect(()=>{try{localStorage.setItem(key,JSON.stringify(basket));setStorageWarning(false);}catch{setStorageWarning(true);}},[basket]);
 useEffect(()=>{const sync=(e:StorageEvent)=>{if(e.key===key||e.key===null)setBasket(read());};window.addEventListener('storage',sync);return()=>window.removeEventListener('storage',sync);},[]);
 function add(productId:string,variantId:string,quantity=1){if(!Number.isInteger(quantity)||quantity<1||!getProductDetail(productId)?.variants.some(v=>v.id===variantId))return;setBasket(b=>{const row=b.cart.find(c=>c.productId===productId&&c.variantId===variantId);return {...b,cart:row?b.cart.map(c=>c===row?{...c,quantity:Math.min(limit,c.quantity+quantity)}:c):[...b.cart,{productId,variantId,quantity:Math.min(limit,quantity)}]};});}
 function setQuantity(productId:string,variantId:string,quantity:number){if(!Number.isInteger(quantity)||quantity<0||quantity>limit)return;setBasket(b=>({...b,cart:b.cart.flatMap(c=>c.productId===productId&&c.variantId===variantId?(quantity?[{...c,quantity}]:[]):[c])}));}
 function toggleWish(id:string){if(!products.some(p=>p.id===id))return;setBasket(b=>({...b,wishlist:b.wishlist.includes(id)?b.wishlist.filter(x=>x!==id):[...b.wishlist,id]}));}
 const count=basket.cart.reduce((n,c)=>n+c.quantity,0);
 const subtotal=basket.cart.reduce((n,c)=>n+c.quantity*(getProductDetail(c.productId)?.variants.find(v=>v.id===c.variantId)?.pricePesewas||0),0);
 return <Context.Provider value={{...basket,add,setQuantity,toggleWish,count,subtotal,storageWarning}}>{children}</Context.Provider>;
}
export function useBasket(){const b=useContext(Context);if(!b)throw new Error('Basket provider missing');return b;}
export function BasketLinks(){const b=useBasket();return <div className="basket-links"><a href="/wishlist">Wishlist ({b.wishlist.length})</a><a href="/cart">Cart ({b.count})</a>{b.storageWarning&&<small role="status">Browser storage unavailable</small>}</div>;}
export function WishButton({id}:{id:string}){const b=useBasket();const saved=b.wishlist.includes(id);return <button className="wish-button" aria-pressed={saved} onClick={()=>b.toggleWish(id)}>{saved?'♥ Saved':'♡ Save to wishlist'}</button>;}
export function BasketPage({wishlist=false}:{wishlist?:boolean}){
 const b=useBasket();
 return <main className="section basket-page"><a className="detail-back" href="/#catalogue">← Continue browsing</a><h1>{wishlist?'Your wishlist':'Your shopping cart'}</h1><p className="catalogue-notice">Development preview only. Saved items and prices are illustrative. No orders or payments will be taken. Lists are stored in this browser, not an account.</p>{wishlist?<>{!b.wishlist.length&&<p className="empty">Your wishlist is empty.</p>}<div className="basket-list">{b.wishlist.map(id=>{const p=products.find(p=>p.id===id);if(!p)return null;return <article key={id}><div><h3><a href={'/product/'+id}>{p.name}</a></h3><p>{formatPrice(p.pricePesewas)} · Sample base price</p><SourcingInfo id={id}/><a className="detail-back" href={'/product/'+id}>Choose options →</a></div><WishButton id={id}/></article>;})}</div></>:<>{!b.cart.length&&<p className="empty">Your cart is empty.</p>}<div className="basket-list">{b.cart.map(c=>{const d=getProductDetail(c.productId);const v=d?.variants.find(v=>v.id===c.variantId);if(!d||!v)return null;return <article key={c.variantId}><div><h3><a href={'/product/'+c.productId}>{d.product.name}</a></h3><p>{d.optionName}: {v.label} · {formatPrice(v.pricePesewas)} each</p><SourcingInfo id={c.productId}/><div className="quantity-control"><button aria-label={'Decrease '+d.product.name+' '+v.label} disabled={c.quantity<=1} onClick={()=>b.setQuantity(c.productId,c.variantId,c.quantity-1)}>−</button><span aria-live="polite">{c.quantity}</span><button aria-label={'Increase '+d.product.name+' '+v.label} disabled={c.quantity>=99} onClick={()=>b.setQuantity(c.productId,c.variantId,c.quantity+1)}>+</button></div></div><div className="line-total"><strong>{formatPrice(v.pricePesewas*c.quantity)}</strong><button className="reset" onClick={()=>b.setQuantity(c.productId,c.variantId,0)}>Remove</button></div></article>;})}</div><section className="basket-summary"><h2>Order summary</h2><p>{b.count} sample items</p><strong aria-live="polite">Subtotal: {formatPrice(b.subtotal)}</strong><p className="muted">Shipping, taxes and duties not calculated. Final pricing requires verified supplier offers.</p><button className="primary" disabled>Checkout coming soon</button></section></>}</main>;
}
