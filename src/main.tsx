import {TogetherPage} from './Together';
import {SellerCentre} from './SellerCentre';
import {CheckoutPage} from './CheckoutPage';
import {StorefrontCollection} from './StorefrontDiscovery';
import {SourcePage,ResellerPage} from './SourcePage';
import {PasswordPage} from './PasswordPage';
import {AdminSetupPage} from './AdminSetupPage';
import {LiveCatalogue,useCategories} from './LiveCatalogue';
import {LiveProductPage} from './LiveProductPage';
import {LiveBasketProvider,LiveBasketLinks,LiveBasketPage} from './LiveBasket';
import {AdminPage} from './AdminPage';
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { AccountPage } from './AccountPage';
const divisions = [
{id:'shop',name:'GH Shop',icon:'▣',title:'Discover products',description:'Curated local and global products.'},
{id:'source',name:'GH Source',icon:'⌕',title:'Source anything',description:'Find products beyond our catalogue.'},
{id:'together',name:'GH Together',icon:'◎',title:'Buy together',description:'Unlock savings through group purchases.'},
{id:'reseller',name:'GH Reseller',icon:'↗',title:'Source in bulk for resale',description:'Wholesale procurement for your business.'},
{id:'industrial',name:'GH Industrial',icon:'⚙',title:'Industrial procurement',description:'Technical equipment and verified parts.'},
{id:'intelligence',name:'GH Intelligence',icon:'✧',title:'Shop smarter',description:'Intelligent discovery and demand insights.'}
];
function Art({kind}:{kind:string}){
const paths:Record<string,string>={headphones:'M18 62V49a32 32 0 0 1 64 0v13 M18 55h12v26H18a8 8 0 0 1-8-8V63a8 8 0 0 1 8-8Z M82 55H70v26h12a8 8 0 0 0 8-8V63a8 8 0 0 0-8-8Z',shirt:'M34 20 15 30 5 50l19 10 8-12v40h36V48l8 12 19-10-10-20-19-10c-4 14-28 14-32 0Z',home:'M12 47 50 12l38 35 M23 43v45h54V43 M42 88V60h16v28',beauty:'M35 30h30v58H35z M40 20h20v10H40z M44 12h12v8 M72 15v18 M63 24h18',car:'M13 67V47l12-25h50l12 25v20z M13 47h74 M21 67v12h15V67 M64 67v12h15V67 M24 57h10 M66 57h10',watch:'M38 8h24l5 21H33z M33 71h34l-5 21H38z M27 29h46v42H27z M50 39v12l10 6'};
return <svg viewBox="0 0 100 100" fill="none" aria-hidden="true"><path d={paths[kind]||paths.home} stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/></svg>;
}
function App(){
const [menu,setMenu]=useState(false);
const [query,setQuery]=useState('');
const [search,setSearch]=useState('');
const [categoryId,setCategoryId]=useState('');
const cats=useCategories(),[resetKey,setResetKey]=useState(0);
function browse(id:string){setCategoryId(id);setSearch('');setQuery('');setResetKey(n=>n+1);document.getElementById('catalogue')?.scrollIntoView({block:'start'});}
return <><div className="announcement">Ghana-first commerce · Local and global sourcing <span>Development preview</span></div><header><div className="header-main"><a className="brand" href="#home" aria-label="DropShipGH home">DropShip<span>GH</span></a><form className="search" role="search" onSubmit={e=>{e.preventDefault();setSearch(query);document.getElementById('catalogue')?.scrollIntoView({block:'start'});}}><label className="sr-only" htmlFor="search">Search products</label><input id="search" maxLength={120} placeholder="What are you looking for?" value={query} onChange={e=>setQuery(e.target.value)}/><button type="submit">Search</button></form><a className="header-link" href="/source">Source It For Me ↗</a><LiveBasketLinks/><a className="account-link" href="/account">My account</a><button className="menu" aria-expanded={menu} aria-controls="navigation" onClick={()=>setMenu(!menu)}>{menu?'Close':'Menu'}</button></div><nav id="navigation" className={menu?'open':''} aria-label="Main navigation">{divisions.map(d=><a key={d.id} href={d.id==='shop'?'#catalogue':'#'+d.id} onClick={()=>setMenu(false)}>{d.name}</a>)}</nav></header>
<main id="home"><section className="hero"><div><p className="eyebrow">BEYOND SHOPPING</p><h1>A world of<br/>possibilities<span>.</span></h1><p className="intro">Discover. Source. Save. Earn. Your gateway to local and global products, smarter purchasing and new business opportunities.</p><div className="actions"><a className="primary" href="#catalogue">Shop now →</a><a className="secondary" href="#source">Discover sourcing</a></div></div><div className="hero-art" aria-hidden="true"><div className="art-tile art-one"><Art kind="headphones"/></div><div className="art-tile art-two"><Art kind="watch"/></div><div className="art-tile art-three"><Art kind="shirt"/></div><span className="hero-label">LOCAL + GLOBAL</span></div></section>
<section className="trust" aria-label="Our design principles"><span>01 · Transparent pricing</span><span>02 · Smarter sourcing</span><span>03 · Clear availability information</span></section>
<section id="categories" className="section categories"><div className="section-heading"><div><p className="eyebrow">DISCOVER</p><h2>Shop by category</h2></div><button className="reset" onClick={()=>browse('')}>View all products →</button></div>{cats.loading?<p>Loading categories…</p>:cats.error?<p role="alert">{cats.error} <button className="reset" onClick={cats.retry}>Retry</button></p>:cats.data.length?<div className="category-grid">{cats.data.map(c=><button className="category category-button" key={c.id} onClick={()=>browse(c.slug)} aria-pressed={categoryId===c.slug}><strong>{c.name}</strong><small>{c.description}</small></button>)}</div>:<p>No published categories yet.</p>}</section>
<StorefrontCollection title="New in store" subtitle="LATEST CATALOGUE ADDITIONS" onBrowse={()=>browse('')}/><LiveCatalogue categories={cats.data} category={categoryId} setCategory={setCategoryId} search={search} setSearch={s=>{setSearch(s);setQuery(s);}} resetKey={resetKey}/>
<section id="platform" className="section"><div className="section-heading"><div><p className="eyebrow">ONE PLATFORM · SIX OPPORTUNITIES</p><h2>Explore our services</h2></div><p>Services in development</p></div><div className="division-grid">{divisions.map(d=><a className="service" key={d.id} href={'#'+d.id}><span className="service-icon" aria-hidden="true">{d.icon}</span><strong>{d.name}</strong><small>{d.title}</small></a>)}</div></section>
<section id="source" className="source-banner"><div><p className="eyebrow">GH SOURCE · CONTROLLED PILOT</p><h2>Can't find what you want?</h2><p>Request products using a description or HTTPS product link. Verified accounts can participate when the sourcing pilot is enabled.</p></div><a className="primary" href="/source">Start a sourcing request →</a></section>
<section id="how" className="section"><p className="eyebrow">OUR APPROACH</p><h2>From discovery to delivery.</h2><div className="steps">{['Tell us what you need','Review a transparent quote','Approve and track your order'].map((s,i)=><article key={s}><span>0{i+1}</span><h3>{s}</h3></article>)}</div><p className="muted">Sourcing requests are non-binding. Quotes, orders and payments are not enabled yet.</p></section>
<section className="section"><h2>Built for more than shopping.</h2><div className="detail-grid">{divisions.filter(d=>d.id!=='source').map(d=><article id={d.id} key={d.id}><span className="status">{d.id==='shop'?'Browse catalogue':['reseller','together'].includes(d.id)?'Controlled pilot':'Planned'}</span><h3>{d.name}</h3><p>{d.description}</p>{d.id==='shop'&&<a href="#catalogue">Browse catalogue →</a>}{d.id==='reseller'&&<a href="/reseller">Start bulk sourcing →</a>}{d.id==='together'&&<a href="/together">Explore group sourcing →</a>}</article>)}</div></section></main>
<footer><div><a className="brand" href="#home">DropShip<span>GH</span></a><p>Beyond Shopping. Built for Ghana.</p></div><div className="footer-links">{divisions.map(d=><a key={d.id} href={'#'+d.id}>{d.name}</a>)}</div><small>Development preview · No live orders or payments.</small></footer></>;
}
const root=document.getElementById('root'); if(!root) throw new Error('Missing root');
const productRoute=window.location.pathname.match(/^\/product\/([^/]+)\/?$/);
const basketRoute=window.location.pathname.replace(/\/$/,'');
const secondary=basketRoute==='/account'||productRoute||basketRoute==='/cart'||basketRoute==='/wishlist'||basketRoute==='/checkout';
createRoot(root).render(<StrictMode><LiveBasketProvider>{basketRoute==='/seller'?<SellerCentre/>:basketRoute==='/together'?<TogetherPage/>:basketRoute==='/reseller'?<ResellerPage/>:basketRoute==='/source'?<SourcePage/>:basketRoute==='/forgot-password'?<PasswordPage mode="forgot"/>:basketRoute==='/reset-password'?<PasswordPage mode="reset"/>:basketRoute==='/change-password'?<PasswordPage mode="change"/>:basketRoute==='/admin/setup'?<AdminSetupPage/>:basketRoute==='/admin'?<AdminPage/>:secondary?<><header className="detail-header"><a className="brand" href="/">DropShip<span>GH</span></a><LiveBasketLinks/><a className="account-link" href="/account">My account</a><a href="/#catalogue">Browse catalogue</a></header>{basketRoute==='/account'?<AccountPage/>:basketRoute==='/checkout'?<CheckoutPage/>:productRoute?<LiveProductPage slug={productRoute[1]}/>:<LiveBasketPage wishlist={basketRoute==='/wishlist'}/>}<footer><p>DropShipGH · Development preview · No live orders or payments</p></footer></>:<App/>}</LiveBasketProvider></StrictMode>);
