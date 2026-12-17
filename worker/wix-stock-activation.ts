import type {AuthDB} from './auth';
import type {WixConfig} from './wix-connection';
import {wix} from './wix-sync';
import {stockEvidence} from './wix-stock';
const reply=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
type Variant={sku:string;variant_id:string;price_pesewas:number|null};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
// A bounded initial allocation, not a supplier warehouse balance. Never replenish sold units by retrying.
export function initialWixQuantity(q:number|null){return Number.isSafeInteger(q)&&Number(q)>0?1:0;}
export async function activateWixStock(db:AuthDB,c:WixConfig,actor:string,productId:string,name:string,rows:Variant[]){
 const site=c.WIX_SITE_ID!.trim();
 const mapping=await db.prepare("SELECT wix_product_id,state FROM wix_draft_sync WHERE site_id=? AND product_id=?").bind(site,productId).first<{wix_product_id:string;state:string}>();
 if(!mapping||mapping.state!=='created'||!uuid(mapping.wix_product_id))return reply({error:'Complete the mapped Wix listing first'},409);
 const id=mapping.wix_product_id;
 const old=await db.prepare("SELECT state,detail FROM wix_stock_activations WHERE site_id=? AND product_id=?").bind(site,productId).first<{state:string;detail:string}>();
 if(old)return reply({error:'Initial stock already attempted: '+old.state+'. Review Wix inventory and orders; no stock reset.'},409);
 let claimed=false;
 try{
 const evidence=await stockEvidence(db,productId);
 const p=(await wix(c,'/stores/v3/products/'+id+'?fields=CURRENCY&fields=MEDIA_ITEMS_INFO',undefined,'GET')).product;
 const variants=p?.variantsInfo?.variants;
 if(p?.id!==id||p.name!==name||p.currency!=='GHS'||p.visible!==true||!p.media?.itemsInfo?.items?.length||!Array.isArray(variants)||variants.length!==rows.length||!rows.every(v=>variants.filter((x:any)=>uuid(x.id)&&x.sku===v.sku&&x.visible===true&&Number(x.price?.actualPrice?.amount)===Number(v.price_pesewas)/100).length===1))throw Error('Mapped listing differs from approved catalogue');
 const query=async()=>await wix(c,'/stores/v3/inventory-items/query',{query:{filter:{productId:{$in:[id]}},cursorPaging:{limit:1000}}});
 const inv=await query();
 if(!Array.isArray(inv.inventoryItems)||inv.pagingMetadata?.cursors?.next)throw Error('Inventory lookup is incomplete');
 const allocations=rows.map(v=>{
 const remote=variants.find((x:any)=>x.sku===v.sku);
 const items=inv.inventoryItems.filter((i:any)=>i.productId===id&&i.variantId===remote.id);
 if(items.length!==1||!uuid(items[0].id)||typeof items[0].revision!=='string'||items[0].availabilityStatus!=='OUT_OF_STOCK'||items[0].preorderInfo?.enabled===true||items[0].inStock===true||Number(items[0].quantity||0)>0)throw Error('Inventory is missing, ambiguous or no longer zero; review Wix inventory');
 return {sku:v.sku,variant_id:remote.id,item_id:items[0].id,revision:items[0].revision,quantity:initialWixQuantity(evidence.find(e=>e.variant_id===v.variant_id&&e.sku===v.sku)?.quantity??null)};
 });
 const positive=allocations.filter(a=>a.quantity>0);
 if(!positive.length)return reply({error:'No verified supplier stock. Refresh supplier availability in Import Centre; unknown quantities stay unavailable.'},409);
 // Recheck fresh supplier evidence immediately before claiming the one-time write.
 const fresh=await stockEvidence(db,productId);
 if(positive.some(a=>!fresh.some(e=>e.sku===a.sku&&initialWixQuantity(e.quantity)>0)))return reply({error:'Supplier stock changed. Refresh and try again.'},409);
 const claim=await db.prepare("INSERT INTO wix_stock_activations(site_id,product_id,wix_product_id,actor_id,state,allocation_json) VALUES (?,?,?,?,'pending',?) ON CONFLICT(site_id,product_id) DO NOTHING RETURNING product_id").bind(site,productId,id,actor,JSON.stringify(allocations)).first();
 if(!claim)return reply({error:'Stock activation already attempted; no duplicate inventory write'},409);
 claimed=true;
 const res=await wix(c,'/stores/v3/bulk/inventory-items/update',{inventoryItems:positive.map(a=>({inventoryItem:{id:a.item_id,revision:a.revision,quantity:a.quantity}})),reason:'MANUAL',returnEntity:true});
 if(res.bulkActionMetadata?.totalFailures||!Array.isArray(res.results)||res.results.length!==positive.length||!res.results.every((x:any)=>x.itemMetadata?.success===true))throw Error('Wix inventory update partially failed; review before any further changes');
 const check=await query();
 if(!Array.isArray(check.inventoryItems)||check.pagingMetadata?.cursors?.next||!positive.every(a=>check.inventoryItems.some((i:any)=>i.id===a.item_id&&i.trackQuantity===true&&i.quantity===a.quantity&&i.availabilityStatus==='IN_STOCK')))throw Error('Wix inventory read-back requires review');
 const detail='Initial verified stock activated: '+positive.length+' variant(s), one unit each; fulfill orders manually in Wix';
 await db.prepare("UPDATE wix_stock_activations SET state='verified',detail=? WHERE site_id=? AND product_id=?").bind(detail,site,productId).run();
 await db.prepare("UPDATE wix_draft_sync SET detail=?,updated_at=CURRENT_TIMESTAMP WHERE site_id=? AND product_id=?").bind(detail,site,productId).run();
 return reply({ok:true,sellable:true,activated:positive.length,detail});
 }catch(e){
 const detail=e instanceof Error?e.message:'Inventory activation needs review';
 if(claimed)await db.prepare("UPDATE wix_stock_activations SET state='review_required',detail=? WHERE site_id=? AND product_id=?").bind(detail,site,productId).run();
 return reply({error:detail},409);
 }
}

 // Never increase stock from the scheduled check. Wix owns order decrements.
export async function scheduledWixStockGuard(db:AuthDB,c:WixConfig){
 if(c.WIX_ENABLED?.trim().toLowerCase()!=='true'||!c.WIX_API_KEY||!c.WIX_SITE_ID)return;
 const site=c.WIX_SITE_ID.trim();
 const rows=(await db.prepare("SELECT product_id,wix_product_id,allocation_json FROM wix_stock_activations WHERE site_id=? AND state IN ('verified','review_required','pending') AND created_at<=datetime('now','-2 minutes') ORDER BY COALESCE(checked_at,'1970-01-01'),product_id LIMIT 3").bind(site).all<{product_id:string;wix_product_id:string;allocation_json:string}>()).results;
 for(const row of rows){
 try{
 const allocations=JSON.parse(row.allocation_json) as {sku:string;variant_id:string;item_id:string;quantity:number}[];
 const evidence=await stockEvidence(db,row.product_id);
 const unavailable=allocations.filter(a=>a.quantity>0&&!evidence.some(e=>e.sku===a.sku&&initialWixQuantity(e.quantity)>0));
 if(!unavailable.length)continue;
 const inv=await wix(c,'/stores/v3/inventory-items/query',{query:{filter:{productId:{$in:[row.wix_product_id]}},cursorPaging:{limit:1000}}});
 if(!Array.isArray(inv.inventoryItems)||inv.pagingMetadata?.cursors?.next)throw Error('Incomplete Wix inventory lookup');
 const updates=[];
 for(const a of unavailable){
 const item=inv.inventoryItems.find((i:any)=>i.id===a.item_id&&i.productId===row.wix_product_id&&i.variantId===a.variant_id);
 if(!item||typeof item.revision!=='string')throw Error('Mapped Wix inventory item missing');
 if(item.trackQuantity!==true||item.preorderInfo?.enabled===true||Number(item.quantity)>1)throw Error('Inventory manually changed; review required');
 if(Number(item.quantity)>0)updates.push({inventoryItem:{id:item.id,revision:item.revision,quantity:0}});
 }
 if(updates.length){
 const result=await wix(c,'/stores/v3/bulk/inventory-items/update',{inventoryItems:updates,reason:'MANUAL',returnEntity:true});
 if(result.bulkActionMetadata?.totalFailures||!Array.isArray(result.results)||result.results.length!==updates.length||!result.results.every((x:any)=>x.itemMetadata?.success===true&&x.item?.quantity===0))throw Error('Wix stock withdrawal needs review');
 const detail='Initial stock withdrawn for '+updates.length+' variant(s) with expired or unavailable supplier evidence; no automatic replenishment';
 await db.prepare('UPDATE wix_stock_activations SET detail=? WHERE site_id=? AND product_id=?').bind(detail,site,row.product_id).run();
 }
 }catch(e){const detail='Inventory safety check needs review: '+(e instanceof Error?e.message:'Unknown failure');await db.prepare('UPDATE wix_stock_activations SET detail=? WHERE site_id=? AND product_id=?').bind(detail,site,row.product_id).run();}
 finally{await db.prepare('UPDATE wix_stock_activations SET checked_at=CURRENT_TIMESTAMP WHERE site_id=? AND product_id=?').bind(site,row.product_id).run();}
 }
}
