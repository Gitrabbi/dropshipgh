import type {AuthDB} from './auth';
import type {WixConfig} from './wix-connection';
import {wix} from './wix-sync';
type Variant={sku:string;price_pesewas:number|null};
type Draft={product:{name:string;variantsInfo:{variants:{sku:string;price:{actualPrice:{amount:string}}}[]}}};
const reply=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f-]{36}$/i.test(x);
const safeImage=(x:string)=>{try{const u=new URL(x);return u.protocol==='https:'&&!u.username&&!u.password&&u.port===''&&(u.hostname.endsWith('.cjdropshipping.com')||u.hostname==='cjdropshipping.com'||/^cc-[a-z0-9-]+\.oss-[a-z0-9-]+\.aliyuncs\.com$/.test(u.hostname)||u.hostname==='dropshipgh.com'||u.hostname==='static.wixstatic.com');}catch{return false;}};
const wixImage=(x:unknown):x is string=>typeof x==='string'&&x.startsWith('https://static.wixstatic.com/media/');
function match(p:any,id:string,rows:Variant[]){return p?.id===id&&p.productType==='PHYSICAL'&&Array.isArray(p.variantsInfo?.variants)&&p.variantsInfo.variants.length===rows.length&&rows.every(v=>p.variantsInfo.variants.filter((x:any)=>x.sku===v.sku&&Number(x.price?.actualPrice?.amount)===Number(v.price_pesewas)/100&&uuid(x.id)).length===1);}
export async function completeListing(db:AuthDB,c:WixConfig,actor:string,productId:string,name:string,description:string,rows:Variant[],payload:Draft){
 const site=c.WIX_SITE_ID!.trim();
 const claim=await db.prepare("UPDATE wix_draft_sync SET state='pending',actor_id=?,updated_at=CURRENT_TIMESTAMP WHERE site_id=? AND product_id=? AND wix_product_id IS NOT NULL AND state IN ('created','review_required') RETURNING wix_product_id").bind(actor,site,productId).first<{wix_product_id:string}>();
 if(!claim||!uuid(claim.wix_product_id))return reply({error:'No confirmed mapped product or transfer already running'},409);
 const id=claim.wix_product_id,path='/stores/v3/products/'+id;
 const get=async()=> (await wix(c,path+'?fields=MEDIA_ITEMS_INFO&fields=DESCRIPTION&fields=URL&fields=CURRENCY&fields=PRODUCT_CHOICES_MEDIA_REFERENCES&fields=PRODUCT_CHOICES_DISPLAY_IMAGE',undefined,'GET')).product;
 let stage='read mapped product';
 try{
 let p=await get();if(!match(p,id,rows)||p.currency!=='GHS'||p.name!==name)throw Error('Mapped product differs from approved catalogue; review required');
 if(p.visible===true){
 const complete=Array.isArray(p.media?.itemsInfo?.items)&&p.media.itemsInfo.items.length>0&&p.variantsInfo.variants.every((v:any)=>v.visible===true&&v.inventoryStatus?.inStock===false&&v.inventoryStatus?.preorderEnabled===false);
 if(!complete)throw Error('Existing visible listing requires review; no changes made');
 await db.prepare("UPDATE wix_draft_sync SET state='created',detail=?,updated_at=CURRENT_TIMESTAMP WHERE site_id=? AND product_id=?").bind('Visible listing verified; sales disabled pending order integration',site,productId).run();
 return reply({ok:true,wix_product_id:id,visible:true,url:p.url?.url,sellable:false});
 }
 stage='import catalogue images';
 const sources=(await db.prepare('SELECT source_url FROM product_images WHERE product_id=? ORDER BY sort_order LIMIT 3').bind(productId).all<{source_url:string}>()).results.map(x=>x.source_url);
 if(!sources.length||sources.some(x=>!safeImage(x)))throw Error('Missing or unsupported source images');
 if(!description.trim())throw Error('Missing approved description');
 const items:{url:string;altText:string}[]=[];
 for(const source of sources){
 const existing=await db.prepare('SELECT wix_url,file_id FROM wix_listing_media WHERE site_id=? AND product_id=? AND source_url=?').bind(site,productId,source).first<{wix_url:string|null;file_id:string}>();
 let file:any;
 if(existing){file=(await wix(c,'/site-media/v1/files/get-file-by-id?fileId='+encodeURIComponent(existing.file_id),undefined,'GET')).file;}
 else{
 const imported=await wix(c,'/site-media/v1/files/import',{url:source,displayName:name.slice(0,90),mediaType:'IMAGE'});file=imported.file;
 if(typeof file?.id!=='string'||!file.id)throw Error('Wix media import returned no file ID');
 await db.prepare('INSERT INTO wix_listing_media(site_id,product_id,source_url,file_id,wix_url) VALUES (?,?,?,?,?)').bind(site,productId,source,file.id,wixImage(file.url)?file.url:null).run();
 }
 if(file?.operationStatus!=='READY'||!wixImage(file.url))throw Error('Image processing not ready; retry completion');
 items.push({url:file.url,altText:name});
 }
 stage='prepare gallery and variants';
 p=await get();if(!match(p,id,rows)||p.visible!==false)throw Error('Mapped product changed during transfer');
 const options=(p.options||[]).map((o:any)=>({id:o.id,name:o.name,optionRenderType:o.optionRenderType,choicesSettings:{choices:o.choicesSettings.choices.map((v:any)=>({choiceId:v.choiceId,name:v.name,choiceType:v.choiceType,...(v.colorCode?{colorCode:v.colorCode}:{}),...(v.media?{media:v.media}:{}),...(v.displayImage?{displayImage:v.displayImage}:{})}))}}));
 const variants=p.variantsInfo.variants.map((v:any)=>({id:v.id,sku:v.sku,visible:true,choices:(v.choices||[]).map((x:any)=>({optionChoiceIds:x.optionChoiceIds})),price:{actualPrice:{amount:v.price.actualPrice.amount},...(v.price.compareAtPrice?{compareAtPrice:{amount:v.price.compareAtPrice.amount}}:{})},physicalProperties:v.physicalProperties||{},...(v.barcode?{barcode:v.barcode}:{})}));
 await wix(c,path,{product:{id,revision:p.revision,visible:false,plainDescription:description.replace(/<[^>]*>/g,' '),media:{itemsInfo:{items}},options,variantsInfo:{variants}}},'PATCH');
 stage='verify safe inventory';
 const query=async()=>await wix(c,'/stores/v3/inventory-items/query',{query:{filter:{productId:{$in:[id]}},cursorPaging:{limit:1000}}});
 let inv=await query();if(!Array.isArray(inv.inventoryItems)||inv.pagingMetadata?.cursors?.next)throw Error('Incomplete inventory read');
 const missing=variants.filter((v:any)=>!inv.inventoryItems.some((i:any)=>i.variantId===v.id));
 if(missing.length){const res=await wix(c,'/stores/v3/bulk/inventory-items/create',{inventoryItems:missing.map((v:any)=>({productId:id,variantId:v.id,quantity:0})),returnEntity:true});if(res.bulkActionMetadata?.totalFailures||!Array.isArray(res.results)||res.results.length!==missing.length||!res.results.every((x:any)=>x.itemMetadata?.success===true))throw Error('Inventory creation needs review');}
 inv=await query();
 if(!Array.isArray(inv.inventoryItems)||inv.pagingMetadata?.cursors?.next||!variants.every((v:any)=>inv.inventoryItems.some((i:any)=>i.variantId===v.id))||inv.inventoryItems.some((i:any)=>i.availabilityStatus!=='OUT_OF_STOCK'||i.preorderInfo?.enabled===true||i.inStock===true||Number(i.quantity||0)>0))throw Error('Inventory is not safely unavailable; review before publishing');
 stage='verify gallery and publish';
 p=await get();if(!match(p,id,rows)||p.visible!==false||!p.variantsInfo.variants.every((v:any)=>v.visible===true)||!Array.isArray(p.media?.itemsInfo?.items)||p.media.itemsInfo.items.length<items.length)throw Error('Gallery or variant verification failed');
 await wix(c,path,{product:{id,revision:p.revision,visible:true}},'PATCH');
 p=await get();if(!match(p,id,rows)||p.visible!==true||!p.variantsInfo.variants.every((v:any)=>v.visible===true&&v.inventoryStatus?.inStock===false&&v.inventoryStatus?.preorderEnabled===false)||p.media?.itemsInfo?.items?.length<items.length)throw Error('Final listing verification failed');
 await db.prepare("UPDATE wix_draft_sync SET state='created',snapshot_json=?,detail=?,updated_at=CURRENT_TIMESTAMP WHERE site_id=? AND product_id=?").bind(JSON.stringify(payload),'Visible listing verified; sales disabled pending order integration',site,productId).run();
 return reply({ok:true,wix_product_id:id,visible:true,url:p.url?.url,sellable:false});
 }catch(e){
 const message=e instanceof Error&&/^(Wix HTTP |Mapped product |Existing visible |Missing |Image processing |Wix media |Incomplete inventory |Inventory |Gallery |Final listing )/.test(e.message)?e.message:'Completion needs review';
 const detail=stage+': '+message;
 await db.prepare("UPDATE wix_draft_sync SET state='review_required',detail=?,updated_at=CURRENT_TIMESTAMP WHERE site_id=? AND product_id=?").bind(detail,site,productId).run();
 return reply({error:detail,wix_product_id:id},409);
 }
}
