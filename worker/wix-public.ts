import type {AuthDB} from './auth';
export function preview(p:any){
 if(p?.visible!==true||p.currency!=='GHS'||typeof p.name!=='string'||!Array.isArray(p.variants))return null;
 const prices=p.variants.filter((v:any)=>v.visible===true).map((v:any)=>Math.round(Number(v.price?.actualPrice?.amount)*100)).filter((n:number)=>Number.isSafeInteger(n)&&n>0);
 if(!prices.length)return null;
 const images=(p.media?.itemsInfo?.items||[]).map((i:any)=>i.image?.url||i.url).filter((u:unknown)=>typeof u==='string'&&u.startsWith('https://static.wixstatic.com/media/')).slice(0,15);
 return {id:p.id,name:p.name,price_pesewas:Math.min(...prices),images,variant_count:p.variants.filter((v:any)=>v.visible===true).length};
}
export async function publicWix(db:AuthDB,site:string){
 const rows=await db.prepare("SELECT snapshot_json FROM wix_inbound_products i WHERE site_id=? AND published=1 AND sync_status='verified' AND length(delivery_evidence)>=10 AND checked_at>=datetime('now','-24 hours') AND NOT EXISTS(SELECT 1 FROM wix_draft_sync d WHERE d.site_id=i.site_id AND d.wix_product_id=i.wix_product_id) ORDER BY approved_at DESC LIMIT 100").bind(site).all<{snapshot_json:string}>();
 return rows.results.map(r=>preview(JSON.parse(r.snapshot_json))).filter(Boolean);
}
