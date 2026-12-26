import {useEffect,useState} from 'react';
export type WixVariant={id:string;label:string;price_pesewas:number;available:boolean};
export type WixProduct={id:string;name:string;price_pesewas:number;images:string[];variant_count:number;variants:WixVariant[]};
type Line={productId:string;variantId:string;quantity:number};
const key='dropshipgh-wix-basket-v1';
const id=(x:unknown)=>typeof x==='string'&&/^[0-9a-f-]{36}$/i.test(x);
function read():Line[]{try{const x=JSON.parse(localStorage.getItem(key)||'[]');return Array.isArray(x)?x.filter(l=>l&&id(l.productId)&&id(l.variantId)&&Number.isInteger(l.quantity)&&l.quantity>=1&&l.quantity<=99).slice(0,100):[];}catch{return [];}}
function write(lines:Line[]){localStorage.setItem(key,JSON.stringify(lines));window.dispatchEvent(new Event('wix-basket-change'));}
function useLines(){const [lines,L]=useState(read);useEffect(()=>{const sync=()=>L(read());window.addEventListener('wix-basket-change',sync);window.addEventListener('storage',sync);return()=>{window.removeEventListener('wix-basket-change',sync);window.removeEventListener('storage',sync);};},[]);return lines;}
export function WixSelect({product:p}:{product:WixProduct}){
 const [selected,S]=useState(''),[quantity,Q]=useState(1),[message,M]=useState('');
 const v=p.variants?.find(v=>v.id===selected);
 function add(){if(!v?.available)return;try{const lines=read(),existing=lines.find(l=>l.productId===p.id&&l.variantId===v.id);if(existing){existing.quantity=Math.min(99,existing.quantity+quantity);}else{if(lines.length>=100)throw Error();lines.push({productId:p.id,variantId:v.id,quantity});}write(lines);M('Saved to Wix basket for review.');}catch{M('Unable to save basket.');}}
 return <div><label>Variant<select value={selected} onChange={e=>{S(e.target.value);M('');}}><option value="">Select variant</option>{(p.variants||[]).map(v=><option key={v.id} value={v.id} disabled={!v.available}>{v.label} · GH₵{(v.price_pesewas/100).toFixed(2)}{v.available?'':' · Unavailable'}</option>)}</select></label><label>Quantity<input type="number" min={1} max={99} value={quantity} onChange={e=>Q(Math.max(1,Math.min(99,Math.trunc(Number(e.target.value)||1))))}/></label><button className="secondary" disabled={!v?.available} onClick={add}>Add to basket for review</button><p role="status">{message}</p></div>;
}
export function WixBasketCount(){const lines=useLines();return <a href="/cart">Wix items ({lines.reduce((n,l)=>n+l.quantity,0)})</a>;}
export function WixBasketReview(){const lines=useLines(),[products,P]=useState<WixProduct[]>([]),[status,S]=useState('Checking Wix availability…'),[retry,R]=useState(0),[error,E]=useState('');
 useEffect(()=>{const c=new AbortController();P([]);S('Checking Wix availability…');fetch('/api/wix-products',{cache:'no-store',signal:c.signal}).then(r=>{if(!r.ok)throw Error();return r.json();}).then(d=>{if(!c.signal.aborted){P(d.data);S('Latest approved catalogue snapshot; stock is not reserved.');}}).catch(()=>{if(!c.signal.aborted)S('Wix catalogue could not be verified.');});return()=>c.abort();},[retry]);
 if(!lines.length)return null;
 function change(l:Line,n:number){try{write(read().flatMap(x=>x.productId===l.productId&&x.variantId===l.variantId?n>0?[{...x,quantity:Math.min(99,n)}]:[]:[x]));E('');}catch{E('Unable to update basket.');}}
 return <section className="basket-summary"><h2>Wix-managed items</h2><p>{status}</p><button className="secondary" onClick={()=>R(n=>n+1)}>Refresh Wix availability</button>{lines.map(l=>{const p=products.find(p=>p.id===l.productId),v=p?.variants?.find(v=>v.id===l.variantId);return <article key={l.productId+':'+l.variantId}><h3>{p?.name||'Wix product'}</h3><p>{v?.label||'Variant not verified'} · {v?.available?'Available in snapshot':'Unavailable or unverified'}</p><p>{v?.available?'Indicative total GH₵'+(v.price_pesewas*l.quantity/100).toFixed(2):'Excluded from total'}</p><button disabled={l.quantity<=1} onClick={()=>change(l,l.quantity-1)}>−</button> {l.quantity} <button disabled={l.quantity>=99||!v?.available} onClick={()=>change(l,l.quantity+1)}>+</button> <button className="reset" onClick={()=>change(l,0)}>Remove</button></article>;})}<p role="alert">{error}</p><p>Wix items are saved separately and are not included in existing checkout. Payment is not enabled for these items.</p></section>;
}
