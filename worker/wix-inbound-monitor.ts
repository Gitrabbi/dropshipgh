import type {AuthDB} from './auth';
import {wixStatus,type WixConfig} from './wix-connection';
import {wix} from './wix-sync';
import {preview} from './wix-public';
export function inboundSnapshot(p:any,id:string){
 if(p?.id!==id||p.currency!=='GHS'||p.productType!=='PHYSICAL'||!Array.isArray(p.variantsInfo?.variants)||!p.variantsInfo.variants.length)throw Error('Invalid product');
 const result={id:p.id,name:p.name,visible:p.visible,currency:p.currency,description:p.description,media:p.media,options:p.options,variants:p.variantsInfo.variants,inventory:p.inventory,url:p.url,price:p.actualPriceRange,revision:p.revision};
 if(JSON.stringify(result).length>750000)throw Error('Snapshot too large');
 return result;
}
export function reviewKey(p:any){
 // Changes to commercial terms or variant identity require a new delivery review.
 return JSON.stringify([p.name,p.description,p.options,p.variants.map((v:any)=>[v.id,v.sku,v.choices,v.price,v.physicalProperties,v.visible]).sort((a:any,b:any)=>String(a[0]).localeCompare(String(b[0])))]);
}
export async function scheduledInbound(db:AuthDB,c:WixConfig){
 if(!wixStatus(c).configured)return;
 const site=c.WIX_SITE_ID!.trim();
 const rows=await db.prepare("SELECT wix_product_id,snapshot_json FROM wix_inbound_products WHERE site_id=? AND published=1 AND (sync_attempt_at IS NULL OR sync_attempt_at<=datetime('now','-1 hour')) ORDER BY COALESCE(sync_attempt_at,'') LIMIT 3").bind(site).all<{wix_product_id:string;snapshot_json:string}>();
 for(const row of rows.results){
 const id=row.wix_product_id;
 const claim=await db.prepare("UPDATE wix_inbound_products SET sync_attempt_at=CURRENT_TIMESTAMP,sync_status='checking' WHERE site_id=? AND wix_product_id=? AND published=1 AND snapshot_json=? AND (sync_attempt_at IS NULL OR sync_attempt_at<=datetime('now','-1 hour')) RETURNING sync_attempt_at").bind(site,id,row.snapshot_json).first<{sync_attempt_at:string}>();
 if(!claim)continue;
 try{
 const p=(await wix(c,'/stores/v3/products/'+encodeURIComponent(id)+'?fields=CURRENCY&fields=MEDIA_ITEMS_INFO&fields=DESCRIPTION&fields=URL&fields=VARIANT_OPTION_CHOICE_NAMES',undefined,'GET')).product;
 const next=inboundSnapshot(p,id);
 const keep=!!preview(next)&&reviewKey(next)===reviewKey(JSON.parse(row.snapshot_json));
 await db.prepare("UPDATE wix_inbound_products SET snapshot_json=?,checked_at=CURRENT_TIMESTAMP,published=?,sync_status=? WHERE site_id=? AND wix_product_id=? AND published=1 AND snapshot_json=? AND sync_attempt_at=? AND sync_status='checking'").bind(JSON.stringify(next),keep?1:0,keep?'verified':'review_required',site,id,row.snapshot_json,claim.sync_attempt_at).run();
 }catch{
 await db.prepare("UPDATE wix_inbound_products SET sync_status='unverified' WHERE site_id=? AND wix_product_id=? AND snapshot_json=? AND sync_attempt_at=? AND sync_status='checking'").bind(site,id,row.snapshot_json,claim.sync_attempt_at).run();
 }
 }
}
