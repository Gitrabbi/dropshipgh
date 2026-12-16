import {body,rate,type AuthDB} from './auth';
import {wixStatus,type WixConfig} from './wix-connection';
import {eligible,joins} from './catalogue-eligibility';
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
type Row={id:string;name:string;description:string;sku:string;price_pesewas:number;variant_count:number;offer_count:number;options_json:string};
const select="SELECT p.id,p.name,p.description,v.sku,o.price_pesewas,v.options_json,(SELECT count(*) FROM product_variants vv WHERE vv.product_id=p.id AND vv.active=1) variant_count,(SELECT count(*) FROM supplier_offers oo JOIN product_variants vv ON vv.id=oo.variant_id WHERE vv.product_id=p.id AND vv.active=1 AND oo.status='active') offer_count"+joins+" WHERE "+eligible;
export function draftPayload(row:Row){
 if(row.variant_count!==1||row.offer_count!==1||!row.name||!row.sku||!Number.isSafeInteger(row.price_pesewas)||row.price_pesewas<=0||!/^\s*\{\s*\}\s*$/.test(row.options_json))return null;
 return {product:{name:row.name,plainDescription:row.description.replace(/<[^>]*>/g,' '),productType:'PHYSICAL',physicalProperties:{},visible:false,visibleInPos:false,variantsInfo:{variants:[{sku:row.sku,price:{actualPrice:{amount:(row.price_pesewas/100).toFixed(2)}},physicalProperties:{},visible:false}]}}};
}
async function wix(c:WixConfig,path:string,payload:unknown){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
 try{const res=await fetch('https://www.wixapis.com'+path,{method:'POST',headers:{Authorization:c.WIX_API_KEY!.trim(),'wix-site-id':c.WIX_SITE_ID!.trim(),'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(payload),redirect:'manual',signal:controller.signal});if(!res.ok)throw Error('Wix HTTP '+res.status);return await res.json() as any;}finally{clearTimeout(timer);}
}
export async function wixSync(req:Request,db:AuthDB,c:WixConfig,actor:string){
 const site=c.WIX_SITE_ID?.trim()||'';
 if(!wixStatus(c).configured)return json({error:'Wix connection is not configured'},409);
 if(req.method==='GET'){
 const u=new URL(req.url),page=Math.max(0,Math.min(10000,Number(u.searchParams.get('page'))||0));
 const rows=await db.prepare(select+" ORDER BY p.id,v.id,o.id LIMIT 51 OFFSET ?").bind(page*50).all<Row>();
 const history=await db.prepare('SELECT product_id,wix_product_id,state,detail,updated_at FROM wix_draft_sync WHERE site_id=? ORDER BY updated_at DESC LIMIT 100').bind(site).all();
 return json({data:rows.results.slice(0,50).map(x=>({...x,eligible:!!draftPayload(x)})),has_more:rows.results.length>50,history:history.results});
 }
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Origin not allowed'},403);
 const d=await body(req);if(!d)return json({error:'Invalid request'},400);
 if(!await rate(db,'wix:sync:'+actor,20))return json({error:'Request limit reached'},429);
 if(d.action==='list'){try{const x=await wix(c,'/stores/v3/products/query',{query:{cursorPaging:{limit:50,...(typeof d.cursor==='string'&&d.cursor.length<=16000?{cursor:d.cursor}:{})}}});if(!Array.isArray(x.products))throw Error('Unexpected response');return json({data:x.products.map((p:any)=>({id:p.id,name:p.name,visible:p.visible})),next:x.pagingMetadata?.cursors?.next||null});}catch{return json({error:'Unable to read Wix catalogue'},502);}}
 if(d.action!=='create'||typeof d.product_id!=='string'||d.product_id.length>100||d.confirm!==true)return json({error:'Confirm a specific draft export'},400);
 const row=await db.prepare(select+' AND p.id=? LIMIT 1').bind(d.product_id).first<Row>();
 const payload=row&&draftPayload(row);if(!row||!payload)return json({error:'Only approved single-variant, single-offer products without options are supported in this pilot.'},409);
 if(d.price_pesewas!==row.price_pesewas)return json({error:'Price changed. Refresh and review again.'},409);
 const claimed=await db.prepare("INSERT INTO wix_draft_sync(site_id,product_id,state,snapshot_json,actor_id) VALUES (?,?,'pending',?,?) ON CONFLICT(site_id,product_id) DO NOTHING RETURNING product_id").bind(site,row.id,JSON.stringify(payload),actor).first();
 if(!claimed)return json({error:'Already exported or awaiting reconciliation. No duplicate request sent.'},409);
 let id:string|null=null;
 try{
 const result=await wix(c,'/stores/v3/products',payload);const p=result.product;
 if(typeof p?.id==='string')id=p.id;
 if(!id||p.visible!==false||p.name!==row.name||!Array.isArray(p.variantsInfo?.variants)||p.variantsInfo.variants.length!==1||p.variantsInfo.variants[0].sku!==row.sku||Number(p.variantsInfo.variants[0].price?.actualPrice?.amount)!==row.price_pesewas/100)throw Error('Creation response requires review');
 await db.prepare("UPDATE wix_draft_sync SET state='created',wix_product_id=?,detail='Hidden draft created; inventory and media not transferred',updated_at=CURRENT_TIMESTAMP WHERE site_id=? AND product_id=?").bind(id,site,row.id).run();
 return json({ok:true,wix_product_id:id},201);
 }catch(e){
 const detail=e instanceof Error&&/^Wix HTTP [0-9]{3}$/.test(e.message)?e.message:'Outcome uncertain; check Wix before any retry';
 await db.prepare("UPDATE wix_draft_sync SET state='review_required',wix_product_id=?,detail=?,updated_at=CURRENT_TIMESTAMP WHERE site_id=? AND product_id=?").bind(id,detail,site,row.id).run();
 return json({error:detail},502);
 }
}
