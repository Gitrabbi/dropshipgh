import {getPricingProfiles,profileFor,type PricingProfile} from './CJPricingProfiles';
import {useEffect,useRef,useState} from 'react';
import {cataloguePricing} from '../worker/catalogue-pricing-math';
import {costKeys,validateCosts,type CostKey} from '../worker/truecost-math';
type Row={id:string;provider:string;external_id:string;source_url:string;title:string;description:string;source_currency:string;source_price_minor:number|null;category_id:string|null;supplier_id:string|null;status:string;revision:number;product_id:string|null;review_notes:string};
type Choice={id:string;name:string;active?:number;verification_status?:string;country_code?:string};
type Pricing={fx:{rate_decimal:string;revision:number}|null;snapshot_revision:number|null;variants:{vid:string;label:string;price_usd:string|null;estimate:{revision:number;stale:boolean;inputs:unknown;totals:{selling_pesewas:number}}|null}[]};
type Details={data:{description:string;images:string[]}|null};
type Publication={ready:boolean;approved:boolean;slug:string;checks:{label:string;ok:boolean}[];fx_revision:number;snapshot_revision:number;variants:{vid:string;price_pesewas:number|null}[]};
const labels:Record<CostKey,string>={freight:'International freight',insurance:'Insurance',duty:'Import duty',import_taxes:'Import taxes',handling:'Handling',local_delivery:'Local delivery',other_cost:'Other costs',service_fee:'Service fee',customer_tax:'Customer tax'};
async function api<T>(url:string,data?:unknown,method='POST'):Promise<T>{const r=await fetch(url,data===undefined?{cache:'no-store'}:{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});const d=await r.json();if(!r.ok)throw Error(d.error||'Request failed');return d;}
const money=(p:number)=>new Intl.NumberFormat('en-GH',{style:'currency',currency:'GHS'}).format(p/100);
function minor(s:string){if(!/^\d{1,10}(?:\.\d{1,2})?$/.test(s.trim()))throw Error('Enter valid costs and markup, including explicit zero where applicable.');const [a,b='']=s.trim().split('.');return Number(a)*100+Number(b.padEnd(2,'0'));}
export function CJExpressListing({id,onClose,onChanged}:{id:string;onClose:()=>void;onChanged:()=>void}){
 const url='/api/admin/product-imports/'+encodeURIComponent(id);
 const [row,setRow]=useState<Row|null>(null),[pricing,setPricing]=useState<Pricing|null>(null),[details,setDetails]=useState<Details|null>(null),[categories,setCategories]=useState<Choice[]>([]),[suppliers,setSuppliers]=useState<Choice[]>([]);
 const [title,setTitle]=useState(''),[description,setDescription]=useState(''),[category,setCategory]=useState(''),[supplier,setSupplier]=useState(''),[dispatch,setDispatch]=useState(''),[markup,setMarkup]=useState(''),[basis,setBasis]=useState(''),[amounts,setAmounts]=useState<Record<string,string>>({}),[confirm,setConfirm]=useState(false);
 const [busy,setBusy]=useState(true),[error,setError]=useState(''),[stage,setStage]=useState('Retrieving product details…'),[result,setResult]=useState(''),[pub,setPub]=useState<Publication|null>(null);
 const lock=useRef(false);
 const [supplierOptions,setSupplierOptions]=useState<Choice[]>([]),[setupId,setSetupId]=useState(''),[setupCountry,setSetupCountry]=useState('CN'),[setupConfirm,setSetupConfirm]=useState(false),[setupBusy,setSetupBusy]=useState(false),[setupMessage,setSetupMessage]=useState('');
 const [missing,setMissing]=useState<string[]>([]);
 const [profiles,setProfiles]=useState<PricingProfile[]>([]),[profileNote,setProfileNote]=useState('');
 const pricingEdited=useRef(false);
 function applyProfile(p:PricingProfile){setAmounts(Object.fromEntries(costKeys.map(k=>[k,String(p.inputs[k]/100)])));setMarkup(String(p.inputs.markup_bps/100));setBasis(p.inputs.basis);setDispatch(p.dispatch_country);setConfirm(false);setProfileNote((p.scope==='global'?'Global':'Category')+' pricing defaults applied. Review costs and dispatch before listing.');pricingEdited.current=false;}
 function changeCategory(value:string){setCategory(value);setConfirm(false);const p=profileFor(profiles,value);if(!pricingEdited.current&&p)applyProfile(p);else if(!pricingEdited.current){setAmounts({});setMarkup('');setBasis('');setDispatch('');setProfileNote('No matching pricing profile. Enter costs manually.');}else setProfileNote('Manual pricing retained. Use Apply saved defaults to replace it.');}
 function markEdited(){pricingEdited.current=true;setConfirm(false);setProfileNote('Product-specific pricing — saved profiles are unchanged.');}
 const cjName=(name:string)=>/^(cj|cjdropshipping)(company|limited|ltd|coltd|china|supplier)?$/i.test(name.replace(/[^a-z0-9]/gi,''));
 async function loadSuppliers(current:string|null){
  const s=await api<{suppliers:Choice[]}>('/api/admin/offer-options?q=CJ');
  const candidates=s.suppliers.filter(x=>cjName(x.name));
  setSupplierOptions(candidates);
  const verified=candidates.filter(x=>x.verification_status==='verified');
  setSuppliers(verified);
  setSupplier(old=>verified.some(x=>x.id===old)?old:verified.some(x=>x.id===current)?current!:verified.length===1?verified[0].id:'');
  const pending=candidates.filter(x=>x.verification_status==='pending');
  if(pending.length===1){setSetupId(pending[0].id);setSetupCountry(pending[0].country_code||'CN');}
 }
 async function setupSupplier(){
  if(lock.current||!setupConfirm||!/^[A-Z]{2}$/.test(setupCountry)){setSetupMessage('Confirm supplier review and enter its registered country code.');return;}
  if(supplierOptions.some(x=>x.verification_status==='rejected'||x.verification_status==='suspended')){setSetupMessage('A rejected or suspended CJ record exists. Resolve it in Suppliers before continuing.');return;}
  if(supplierOptions.length&&!setupId){setSetupMessage('Choose the existing CJ supplier to verify.');return;}
  const existing=supplierOptions.find(x=>x.id===setupId);
  if(existing&&existing.verification_status!=='pending'){setSetupMessage('Only pending supplier records can be verified here.');return;}
  lock.current=true;setSetupBusy(true);setSetupMessage('');
  try{
   const saved=await api<{id:string}>('/api/admin/suppliers'+(existing?'/'+encodeURIComponent(existing.id):''),{name:existing?.name||'CJdropshipping',country_code:setupCountry,verification_status:'verified',confirm_review:true},existing?'PATCH':'POST');
   await loadSuppliers(saved.id);setSupplier(saved.id);setSetupConfirm(false);setConfirm(false);setMissing(m=>m.filter(x=>x!=='supplier'));setSetupMessage('CJ supplier configured. Future listings will use this registered supplier automatically.');
  }catch(e){setSetupMessage(e instanceof Error?e.message:'Supplier setup failed');}finally{lock.current=false;setSetupBusy(false);}
 }
 async function refresh(initialize:boolean){
  let item=(await api<{data:Row}>(url)).data;
  let detail=await api<Details>(url+'/cj-details');
  if(initialize&&!detail.data&&!item.product_id&&item.status!=='rejected'){setStage('Retrieving CJ images and variants…');await api(url+'/cj-details',{revision:item.revision});item=(await api<{data:Row}>(url)).data;detail=await api<Details>(url+'/cj-details');}
  const p=await api<Pricing>(url+'/pricing');
  setRow(item);setDetails(detail);setPricing(p);
  if(item.product_id)setPub(await api<Publication>(url+'/publication'));
  if(initialize){const c=await api<{data:Choice[]}>('/api/admin/category-options?q=');setCategories(c.data.filter(x=>x.active!==0));await loadSuppliers(item.supplier_id);setTitle(item.title);setDescription(item.description||detail.data?.description?.slice(0,4000)||'');setCategory(item.category_id||'');try{const defaults=await getPricingProfiles();setProfiles(defaults);if(!item.product_id){const existing=p.variants.find(v=>v.estimate)?.estimate;const saved=validateCosts(existing?.inputs);if(saved){setAmounts(Object.fromEntries(costKeys.map(k=>[k,String(saved[k]/100)])));setMarkup(String(saved.markup_bps/100));setBasis(saved.basis);pricingEdited.current=true;setProfileNote('Existing estimate restored for review; shared costs may replace variant-specific estimates.');}else{const profile=profileFor(defaults,item.category_id||'');if(profile)applyProfile(profile);}}}catch{setProfileNote('Pricing profiles unavailable; enter costs manually or reload the editor.');}}
 }
 useEffect(()=>{let active=true;setBusy(true);refresh(true).catch(e=>{if(active)setError(e instanceof Error?e.message:'Unable to prepare listing');}).finally(()=>{if(active){setBusy(false);setStage('');}});return()=>{active=false;};},[id]);
 let inputs:ReturnType<typeof validateCosts>=null,validation='';const previews=new Map<string,number>();
 try{inputs=validateCosts({...Object.fromEntries(costKeys.map(k=>[k,minor(amounts[k]||'')])),markup_bps:minor(markup),basis});if(!inputs)throw Error('Enter documented costs and markup.');if(!pricing?.fx)throw Error('Configure the catalogue exchange rate in Settings.');for(const v of pricing.variants){if(v.price_usd===null)throw Error(v.label+': missing CJ supplier price.');const t=cataloguePricing(v.price_usd,pricing.fx.rate_decimal,inputs);if(t.selling_pesewas<1||t.selling_pesewas>100000000000)throw Error('Selling price outside allowed range');previews.set(v.vid,t.selling_pesewas);}}catch(e){validation=e instanceof Error?e.message:'Invalid pricing';}
 async function submit(publish:boolean){
  if(lock.current||!row)return;setError('');setResult('');
  if(!confirm){setError('Confirm that you reviewed the product, costs and dispatch information.');return;}
  if(publish&&!/^[A-Z]{2}$/.test(dispatch)){setError('Enter the reviewed two-letter dispatch country code.');return;}
  if(!row.product_id){const issues:[string,string][]=[];
   if(!title.trim())issues.push(['title','Enter a product title.']);
   if(!category)issues.push(['category','Choose an active store category.']);
   if(!supplier||!suppliers.some(x=>x.id===supplier))issues.push(['supplier','Configure or select a verified CJ supplier in the supplier section.']);
   if(!description.trim())issues.push(['description','Enter a product description in Product description and gallery.']);
   if(!details?.data?.images.length)issues.push(['description','No supplier images retrieved. Reopen listing to retrieve details.']);
   if(!pricing?.variants.length)issues.push(['pricing','No supported variants retrieved.']);
   if(validation||!inputs||!pricing?.fx)issues.push(['pricing',validation||'Configure pricing and exchange rate.']);
   setMissing(issues.map(x=>x[0]));
   if(issues.length){setError(issues.map(x=>x[1]).join(' '));const field=document.getElementById('express-'+id+'-'+issues[0][0]);if(field instanceof HTMLDetailsElement)field.open=true;field?.scrollIntoView({behavior:'smooth',block:'center'});return;}
  }
  lock.current=true;setBusy(true);
  try{
   let item=(await api<{data:Row}>(url)).data;
   if(item.revision!==row.revision||item.product_id!==row.product_id)throw Error('Product changed in another session. Reopen the editor before continuing.');
   if(!item.product_id){
    if(!pricing?.fx||!inputs)throw Error('Pricing unavailable');
    const p=pricing;
    for(let i=0;i<p.variants.length;i++){const v=p.variants[i];setStage('Saving price '+(i+1)+' of '+p.variants.length);await api(url+'/pricing',{vid:v.vid,inputs,fx_revision:p.fx!.revision,snapshot_revision:p.snapshot_revision,revision:v.estimate?.revision??null});}
    setStage('Saving reviewed product…');
    await api(url,{...item,title:title.trim(),description:description.trim(),category_id:category,supplier_id:supplier,status:'reviewed',review_notes:'Express listing review: '+basis.trim().slice(0,1900),confirm_review:true},'PATCH');
    item=(await api<{data:Row}>(url)).data;
    setStage('Creating catalogue draft…');await api(url+'/transfer',{revision:item.revision});
   }
   setStage('Checking publication readiness…');const ready=await api<Publication>(url+'/publication');setPub(ready);
   if(publish){if(!ready.ready)throw Error('Listing saved as catalogue draft. '+ready.checks.filter(c=>!c.ok).map(c=>c.label).join('; '));
    if(!row.product_id&&(ready.fx_revision!==pricing?.fx?.revision||ready.snapshot_revision!==pricing?.snapshot_revision||ready.variants.some(v=>previews.get(v.vid)!==v.price_pesewas)))throw Error('Prices changed during preparation. Review the saved catalogue draft before publishing.');
    if(row.product_id&&(!pub||ready.fx_revision!==pub.fx_revision||ready.snapshot_revision!==pub.snapshot_revision||JSON.stringify(ready.variants)!==JSON.stringify(pub.variants)))throw Error('Publication prices changed. Review again.');
    setStage('Publishing product…');await api(url+'/publication',{action:'publish',confirm:true,dispatch_country:dispatch,fx_revision:ready.fx_revision,snapshot_revision:ready.snapshot_revision});setResult('Listed successfully for browsing. Checkout remains disabled.');
   }else setResult('Catalogue draft saved. Nothing published.');
   await refresh(false);setConfirm(false);onChanged();
  }catch(e){setError(e instanceof Error?e.message:'Listing failed');try{await refresh(false);onChanged();}catch{}setConfirm(false);}finally{lock.current=false;setBusy(false);setStage('');}
 }
 return <section className="candidate-card cj-detail-panel"><h2>List to DropShipGH</h2><button type="button" className="secondary" disabled={busy} onClick={onClose}>Back to discovery</button>{stage&&<p role="status">{stage}</p>}{error&&<p role="alert">{error}</p>}{result&&<p role="status">{result}</p>}{row&&<><p>CJ PID: {row.external_id}</p>{details?.data?.images[0]&&<img className="prep-thumb" src={details.data.images[0]} alt={title} referrerPolicy="no-referrer"/>}{row.status==='rejected'?<p>This import was rejected. Reopen it in the advanced preparation workspace first.</p>:<><fieldset disabled={busy||setupBusy||!!row.product_id}><label id={'express-'+id+'-title'}>Product title<input aria-invalid={missing.includes('title')&&!title.trim()} maxLength={160} value={title} onChange={e=>{setTitle(e.target.value);setConfirm(false);}}/></label><label id={'express-'+id+'-category'}>Store category<select aria-invalid={missing.includes('category')&&!category} value={category} onChange={e=>changeCategory(e.target.value)}><option value="">Choose category</option>{categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><div id={'express-'+id+'-supplier'} style={{border:missing.includes('supplier')&&!supplier?'2px solid #b42318':undefined,padding:'8px',borderRadius:'8px'}}><label>Verified CJ supplier<select aria-invalid={missing.includes('supplier')&&!supplier} value={supplier} onChange={e=>{setSupplier(e.target.value);setConfirm(false);}}><option value="">Choose verified CJ supplier</option>{suppliers.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>{supplier&&<p role="status">Registered CJ supplier selected. No repeated setup needed.</p>}{!suppliers.length&&<section className="candidate-card"><h3>One-time CJ supplier setup</h3><p>Your CJ API connection retrieves products, but supplier approval is separate. Review the supplier identity once to enable future listings.</p>{supplierOptions.length>0&&<label>Existing supplier<select value={setupId} onChange={e=>{setSetupId(e.target.value);setSetupCountry(supplierOptions.find(x=>x.id===e.target.value)?.country_code||'CN');setSetupConfirm(false);}}><option value="">Select existing record</option>{supplierOptions.map(x=><option key={x.id} value={x.id} disabled={x.verification_status!=='pending'}>{x.name} — {x.verification_status}</option>)}</select></label>}<label>Registered supplier country code<input maxLength={2} value={setupCountry} onChange={e=>{setSetupCountry(e.target.value.toUpperCase());setSetupConfirm(false);}}/></label><label><span><input type="checkbox" checked={setupConfirm} onChange={e=>setSetupConfirm(e.target.checked)}/> I have reviewed CJdropshipping as our supplier and confirm its identity and registered country. This does not verify stock or shipping.</span></label><button type="button" className="primary" disabled={setupBusy||!setupConfirm} onClick={()=>void setupSupplier()}>{setupBusy?'Saving supplier…':'Save and verify CJ supplier'}</button></section>}{setupMessage&&<p role="status">{setupMessage}</p>}</div><details id={'express-'+id+'-description'}><summary>Product description and gallery ({details?.data?.images.length||0} images)</summary><textarea maxLength={4000} rows={5} value={description} onChange={e=>{setDescription(e.target.value);setConfirm(false);}}/><div className="cj-detail-images">{details?.data?.images.map(u=><img key={u} src={u} alt="Supplier product" loading="lazy" referrerPolicy="no-referrer"/>)}</div></details>{!row.product_id&&<><h3 id={'express-'+id+'-pricing'}>Pricing</h3>{profileNote&&<p role="status">{profileNote}</p>}{profileFor(profiles,category)&&<button type="button" className="secondary" onClick={()=>{const p=profileFor(profiles,category);if(p)applyProfile(p);}}>Apply saved defaults</button>}<p>Configured exchange rate: {pricing?.fx?.rate_decimal||'Not configured'} GHS/USD</p><label>Markup (%)<input inputMode="decimal" value={markup} onChange={e=>{setMarkup(e.target.value);markEdited();}}/></label><label>International freight per unit (GHS)<input inputMode="decimal" value={amounts.freight||''} onChange={e=>{setAmounts(a=>({...a,freight:e.target.value}));markEdited();}}/></label><details><summary>Advanced TrueCost charges</summary>{costKeys.filter(k=>k!=='freight').map(k=><label key={k}>{labels[k]} (GHS per unit)<input inputMode="decimal" value={amounts[k]||''} onChange={e=>{setAmounts(a=>({...a,[k]:e.target.value}));markEdited();}}/></label>)}</details><button type="button" className="secondary" onClick={()=>{setAmounts(a=>Object.fromEntries(costKeys.map(k=>[k,a[k]?.trim()?a[k]:'0'])));markEdited();}}>Set remaining blank charges to zero if applicable</button><label>Cost evidence / assumptions<textarea maxLength={1800} value={basis} onChange={e=>{setBasis(e.target.value);markEdited();}}/></label></>}</fieldset><h3>Variant prices</h3><p>All supported individual variants are included. Combined variants are excluded.</p><div style={{overflowX:'auto'}}><table style={{width:'100%',borderCollapse:'separate',borderSpacing:'8px 6px',minWidth:'320px',textAlign:'left'}}><thead><tr><th>Variant</th><th>Supplier USD</th><th>GHS selling price</th></tr></thead><tbody>{pricing?.variants.map(v=><tr key={v.vid}><td>{v.label}</td><td>{v.price_usd??'Unknown'}</td><td>{row.product_id?(pub?.variants.find(x=>x.vid===v.vid)?.price_pesewas!=null?money(pub.variants.find(x=>x.vid===v.vid)!.price_pesewas!):'Pricing required'):previews.has(v.vid)?money(previews.get(v.vid)!):'—'}</td></tr>)}</tbody></table></div>{!row.product_id&&validation&&<p>{validation}</p>}{pub?.checks.filter(c=>!c.ok).map(c=><p key={c.label}>Required: {c.label}</p>)}<label>Reviewed dispatch country<input disabled={busy} maxLength={2} value={dispatch} onChange={e=>{setDispatch(e.target.value.toUpperCase());markEdited();}} placeholder="e.g. CN"/></label><label><span><input type="checkbox" disabled={busy} checked={confirm} onChange={e=>setConfirm(e.target.checked)}/> I reviewed the product and indicative prices. Shared pricing replaces existing estimates for all supported variants before transfer. Stock and shipping are not verified; public listing is browse-only.</span></label>{!row.product_id&&<button type="button" className="secondary" disabled={busy||setupBusy} onClick={()=>void submit(false)}>Save catalogue draft</button>}<button type="button" className="primary" disabled={busy} onClick={()=>void submit(true)}>{busy?'Processing…':'List It Now'}</button>{pub?.approved&&<a href={'/product/'+pub.slug} target="_blank" rel="noreferrer">View public listing</a>}{error&&<p role="alert">{error}</p>}</>}</>}</section>;
}
