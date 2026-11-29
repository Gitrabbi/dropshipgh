import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
const divisions = [
{id:'shop',name:'GH Shop',icon:'01',title:'Discover products',description:'Explore curated local and international products.'},
{id:'source',name:'GH Source',icon:'02',title:'Source anything',description:'Request a product using a link, photo or description.'},
{id:'together',name:'GH Together',icon:'03',title:'Buy together',description:'Combine purchasing power to unlock better prices.'},
{id:'reseller',name:'GH Reseller',icon:'04',title:'Build your business',description:'Sell curated products through your own storefront.'},
{id:'industrial',name:'GH Industrial',icon:'05',title:'Procure with confidence',description:'Request technical equipment and verified part numbers.'},
{id:'intelligence',name:'GH Intelligence',icon:'06',title:'Shop smarter',description:'Demand insights and intelligent product discovery.'}
];
function App(){
const [menu,setMenu]=useState(false);
return <><header><a className="brand" href="#home" aria-label="DropShipGH home">DropShip<span>GH</span></a><button className="menu" aria-expanded={menu} aria-controls="navigation" onClick={()=>setMenu(!menu)}>Menu</button><nav id="navigation" className={menu?'open':''} aria-label="Main navigation">{divisions.slice(0,5).map(d=><a key={d.id} href={'#'+d.id} onClick={()=>setMenu(false)}>{d.name}</a>)}</nav><a className="header-link" href="#platform">Explore platform ↗</a></header>
<main id="home"><section className="hero"><div><p className="eyebrow">GHANA · LOCAL & GLOBAL COMMERCE</p><h1>Beyond<br/>shopping<span>.</span></h1><p className="intro">Discover. Source. Save. Earn. A smarter way to connect with products, suppliers and business opportunities.</p><div className="actions"><a className="primary" href="#platform">Explore DropShipGH →</a><a className="secondary" href="#source">Discover sourcing</a></div><p className="preview">Development preview — ordering and payments are not yet available.</p></div><div className="hero-art" aria-hidden="true"><div className="orbit"></div><div className="parcel"><svg viewBox="0 0 200 200" fill="none"><path d="M25 58 100 18 175 58 175 143 100 183 25 143Z M25 58 100 98 175 58 M100 98V183 M62 38 137 78V110" stroke="currentColor" strokeWidth="3" strokeLinejoin="round"/></svg></div><span className="tag tag-a">LOCAL + GLOBAL</span><span className="tag tag-b">BUILT FOR GHANA</span></div></section>
<section className="trust" aria-label="Our design principles"><span>Transparent pricing</span><span>Reliable fulfilment</span><span>Smarter sourcing</span></section>
<section id="platform" className="platform"><p className="eyebrow">ONE PLATFORM · SIX OPPORTUNITIES</p><h2>Commerce built around you.</h2><p className="sub">Explore the services we're building, one phase at a time.</p><div className="division-grid">{divisions.map(d=><article id={d.id} key={d.id}><div className="card-top"><span className="number">{d.icon}</span><span className="status">Planned</span></div><p className="division-name">{d.name}</p><h3>{d.title}</h3><p>{d.description}</p></article>)}</div></section></main><footer><a className="brand" href="#home">DropShip<span>GH</span></a><p>Beyond Shopping. Built for Ghana.</p><small>Foundation preview · No live transactions</small></footer></>;
}
const root=document.getElementById('root'); if(!root) throw new Error('Missing root');
createRoot(root).render(<StrictMode><App/></StrictMode>);
