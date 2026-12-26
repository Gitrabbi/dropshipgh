import type {AuthDB} from './auth';
export type PublicWixVariant={id:string;label:string;price_pesewas:number;available:boolean};
export function publicVariants(p:any):PublicWixVariant[]{
 if(!Array.isArray(p?.variants))return [];
 return p.variants.flatMap((v:any)=>{
 const price=Math.round(Number(v.price?.actualPrice?.amount)*100);
 if(v.visible!==true||typeof v.id!=='string'||!/^[0-9a-f-]{36}$/i.test(v.id)||!Number.isSafeInteger(price)||price<=0)return [];
 const labels=(Array.isArray(v.choices)?v.choices:[]).map((c:any)=>{
 const names=c.optionChoiceNames;
 if(typeof names?.choiceName==='string')return [names.optionName,names.choiceName].filter(Boolean).join(': ');
 const ids=c.optionChoiceIds;
 const option=(p.options||[]).find((o:any)=>o.id===ids?.optionId);
 const choice=option?.choicesSettings?.choices?.find((x:any)=>x.choiceId===ids?.choiceId);
 return choice?[option.name,choice.name].join(': '):'';
 }).filter(Boolean);
 const label=labels.length?labels.join(' / '):typeof v.sku==='string'&&v.sku?v.sku:p.variants.length===1?'Standard':'Variant '+v.id.slice(0,8);
 return [{id:v.id,label,price_pesewas:price,available:v.inventoryStatus?.inStock===true&&v.inventoryStatus?.preorderEnabled!==true}];
 });
}
export function preview(p:any){
 if(p?.visible!==true||p.currency!=='GHS'||typeof p.name!=='string'||!Array.isArray(p.variants))return null;
 const prices=p.variants.filter((v:any)=>v.visible===true).map((v:any)=>Math.round(Number(v.price?.actualPrice?.amount)*100)).filter((n:number)=>Number.isSafeInteger(n)&&n>0);
 if(!prices.length)return null;
 const images=(p.media?.itemsInfo?.items||[]).map((i:any)=>i.image?.url||i.url).filter((u:unknown)=>typeof u==='string'&&u.startsWith('https://static.wixstatic.com/media/')).slice(0,15);
 return {id:p.id,name:p.name,price_pesewas:Math.min(...prices),images,variant_count:p.variants.filter((v:any)=>v.visible===true).length,variants:publicVariants(p)};
}
export async function publicWix(db:AuthDB,site:string){
 const rows=await db.prepare("SELECT snapshot_json FROM wix_inbound_products i WHERE site_id=? AND published=1 AND sync_status='verified' AND length(delivery_evidence)>=10 AND checked_at>=datetime('now','-24 hours') AND NOT EXISTS(SELECT 1 FROM wix_draft_sync d WHERE d.site_id=i.site_id AND d.wix_product_id=i.wix_product_id) ORDER BY approved_at DESC LIMIT 100").bind(site).all<{snapshot_json:string}>();
 return rows.results.map(r=>preview(JSON.parse(r.snapshot_json))).filter(Boolean);
}
