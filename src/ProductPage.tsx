import { useEffect, useState } from 'react';
import { categories, formatPrice, products } from './catalogue';
import { getProductDetail } from './product-details';
import { useBasket, WishButton } from './basket';
import { SourcingInfo } from './SourcingInfo';
const drawings:Record<string,string>={
'wireless-headphones':'M20 65V48a30 30 0 0 1 60 0v17 M20 57H33V82H20Q12 82 12 70T20 57 M80 57H67V82H80Q88 82 88 70T80 57',
'portable-speaker':'M20 32Q20 25 30 25H70Q80 25 80 32V70Q80 77 70 77H30Q20 77 20 70Z M30 42H70 M30 51H70 M30 60H70',
'casual-tshirt':'M34 20 15 30 5 50 24 60 32 48V88H68V48L76 60 95 50 85 30 66 20Q50 38 34 20Z',
'travel-backpack':'M35 25V18Q50 8 65 18V25 M20 40Q20 24 50 24T80 40V84H20Z M30 58H70V78H30Z',
'desk-organizer':'M12 38H88V82H12Z M38 38V82 M65 38V82 M22 38V18 M48 38V12 M75 38V24',
'kitchen-storage':'M15 40H48V84H15Z M12 33H51V40H12Z M58 24H85V84H58Z M55 17H88V24H55Z',
'travel-bottles':'M15 38H34V83H15Z M19 26H30V38H19Z M42 29H61V83H42Z M46 17H57V29H46Z M69 48H88V83H69Z M73 36H84V48H73Z',
'makeup-organizer':'M15 35H85V85H15Z M15 52H85 M15 69H85 M43 44H57 M43 61H57 M43 77H57',
'car-phone-mount':'M28 12H72V65H28Z M20 30V55H28 M80 30V55H72 M50 65V84 M30 84H70',
'car-organizer':'M22 18H78V85H22Z M33 18V10H67V18 M22 43H78 M22 63H78 M50 43V85',
'smart-watch':'M38 8H62L67 29H33Z M33 71H67L62 92H38Z M27 29H73V71H27Z M50 39V51L60 57',
'usb-desk-fan':'M50 15A30 30 0 1 0 50 75A30 30 0 1 0 50 15 M50 45Q15 22 40 30Q62 35 50 45Q80 20 76 48Q70 65 50 45Q46 80 30 60Q23 44 50 45 M50 75V87 M29 87H71'
};
function Illustration({id,color,view}:{id:string;color:string;view:number}){
return <svg viewBox="0 0 100 100" role="img" aria-label={view===0?'Concept illustration':'Enlarged concept illustration'} style={{color}}><g transform={view===1?'translate(-10 -10) scale(1.2)':undefined}><path d={drawings[id]||drawings['desk-organizer']} stroke="currentColor" strokeWidth="3" fill="none" strokeLinejoin="round" strokeLinecap="round"/></g></svg>;
}
export function ProductPage({id}:{id:string}){
 const detail=getProductDetail(id);
 const basket=useBasket();
 const [quantity,setQuantity]=useState(1);
 const [notice,setNotice]=useState('');
 const [variantId,setVariantId]=useState('');
 const [view,setView]=useState(0);
 useEffect(()=>{window.scrollTo(0,0);document.title=detail?detail.product.name+' | DropShipGH':'Product not found | DropShipGH';return()=>{document.title='DropShipGH | Beyond Shopping';};},[id,detail?.product.name]);
 if(!detail)return <main className="section"><h1>Product not found</h1><a className="primary" href="/#catalogue">Back to catalogue</a></main>;
 const {product,variants,optionName,specifications}=detail;
 const selected=variants.find(v=>v.id===variantId)||variants[0];
 const category=categories.find(c=>c.id===product.categoryId);
 return <main className="section product-page"><nav className="breadcrumbs" aria-label="Breadcrumb"><a href="/#home">Home</a><span> / </span><a href="/#catalogue">Catalogue</a><span> / </span><span>{product.name}</span></nav><p className="catalogue-notice">Demonstration product. All options, illustrations and prices are illustrative, not verified supplier offers. Not for sale.</p><div className="product-detail-layout"><section aria-label="Product illustration gallery"><div className="detail-art"><Illustration id={id} color={selected.color} view={view}/></div><div className="gallery-options">{['Concept view','Enlarged view'].map((label,i)=><button key={label} aria-pressed={view===i} onClick={()=>setView(i)}>{label}</button>)}</div><p className="muted">Original concept illustration; not a supplier photograph.</p></section><section className="detail-info"><p className="eyebrow">{category?.name} · DEMO</p><h1>{product.name}</h1><p>{product.description}</p><strong className="detail-price" aria-live="polite">{formatPrice(selected.pricePesewas)}</strong><p className="muted">Illustrative variant price · excludes unconfirmed delivery and import charges</p><fieldset><legend>{optionName}: {selected.label}</legend><div className="gallery-options">{variants.map(v=><button key={v.id} aria-pressed={selected.id===v.id} onClick={()=>{setVariantId(v.id);setNotice('');}}>{v.label}</button>)}</div></fieldset><SourcingInfo id={id} expanded/><p className="muted">Availability, delivery and warranty will be confirmed after supplier onboarding.</p><div className="quantity-control"><button aria-label="Decrease quantity" disabled={quantity<=1} onClick={()=>setQuantity(q=>q-1)}>−</button><span>{quantity}</span><button aria-label="Increase quantity" disabled={quantity>=99} onClick={()=>setQuantity(q=>q+1)}>+</button></div><button className="primary" disabled={(basket.cart.find(c=>c.productId===id&&c.variantId===selected.id)?.quantity||0)+quantity>99} onClick={()=>{basket.add(id,selected.id,quantity);setNotice("Added to your demo cart");}}>Add to demo cart</button><WishButton id={id}/><p role="status">{notice}</p><a className="detail-back" href="/cart">View cart →</a><p className="muted">Preview only. Checkout is disabled; maximum 99 units per variant.</p><a className="detail-back" href="/#catalogue">← Continue browsing</a></section></div><section className="detail-specs"><h2>Specifications</h2><dl>{specifications.map(s=><div key={s.label}><dt>{s.label}</dt><dd>{s.value}</dd></div>)}</dl></section><section><h2>Related products</h2><div className="detail-grid">{products.filter(p=>p.categoryId===product.categoryId&&p.id!==id).map(p=><article key={p.id}><h3><a href={'/product/'+p.id}>{p.name}</a></h3><p>{formatPrice(p.pricePesewas)} · Sample price</p></article>)}</div></section></main>;
}
