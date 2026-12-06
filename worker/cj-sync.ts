import {body,rate,type AuthDB} from './auth';
import {cjProductCall,cjFailure,safeError,type CJConfig} from './cj-connection';
import {normalizeCJDetails,type CJDetailSnapshot} from './cj-details';
const json=(d:unknown,status=200,headers:Record<string,string>={})=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store',...headers}});
type Observation={vid:string;label:string;previous_usd:string|null;current_usd:string|null;state:'unchanged'|'price_changed'|'missing'|'unknown_price';warehouses:{country:string;cj:number;factory:number;total:number;verified:boolean}[]};
export function compareSupplier(old:CJDetailSnapshot,fresh:CJDetailSnapshot,inventory:unknown,mapped:string[]):Observation[]{
 const records=(inventory as {variantInventories?:unknown}|null)?.variantInventories;
 if(!Array.isArray(records))throw Error('Unexpected CJ inventory response');
 const count=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
 return mapped.map(vid=>{
 const a=old.variants.find(v=>v.vid===vid),n=fresh.variants.find(v=>v.vid===vid&&!v.combined);
 const entries=records.filter(x=>x?.vid===vid);
 const warehouses=entries.length===1&&Array.isArray(entries[0].inventory)?entries[0].inventory.flatMap((w:any)=>typeof w?.countryCode==='string'&&/^[A-Z]{2}$/.test(w.countryCode)&&count(w.cjInventory)&&count(w.factoryInventory)&&count(w.totalInventory)?[{country:w.countryCode,cj:w.cjInventory,factory:w.factoryInventory,total:w.totalInventory,verified:w.verifiedWarehouse===1}]:[]):[];
 return {vid,label:a?.label||vid,previous_usd:a?.price_usd??null,current_usd:n?.price_usd??null,state:!n?'missing':n.price_usd===null?'unknown_price':a?.price_usd===null||a?.price_usd===undefined||Number(a.price_usd)!==Number(n.price_usd)?'price_changed':'unchanged',warehouses};
 });
}
export async function cjSync(req:Request,db:AuthDB,c:CJConfig,path:string,actor:string,scheduled=false){
 const m=path.match(/^\/api\/admin\/product-imports\/([A-Za-z0-9_-]{1,100})\/supplier-sync$/);if(!m)return json({error:'Not found'},404);
 const key=m[1];const item=await db.prepare("SELECT i.external_id,i.product_id,d.snapshot_json,d.revision FROM product_imports i JOIN cj_import_details d ON d.import_id=i.id WHERE i.id=? AND i.provider='cj' AND i.product_id IS NOT NULL").bind(key).first<{external_id:string;product_id:string;snapshot_json:string;revision:number}>();
 if(!item)return json({error:'Transfer a CJ product before synchronization'},404);
 if(req.method==='GET'){const saved=await db.prepare('SELECT snapshot_revision,observation_json,checked_at FROM cj_supplier_sync WHERE import_id=?').bind(key).first<{snapshot_revision:number;observation_json:string;checked_at:string}>();return json({data:saved?{...JSON.parse(saved.observation_json),snapshot_revision:saved.snapshot_revision,checked_at:saved.checked_at}:null,current_revision:item.revision});}
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 if(!scheduled&&req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Request origin not allowed'},403);
 const d=await body(req,4096);if(!d||d.revision!==item.revision)return json({error:'Source details changed. Reload first.'},409);
 if(!await rate(db,scheduled?'cj:scheduled':'cj:products:'+actor,30))return json({error:'CJ request limit reached. Retry later.'},429);
 const old=JSON.parse(item.snapshot_json) as CJDetailSnapshot;
 const mappings=(await db.prepare('SELECT external_variant_id FROM import_variant_mappings WHERE import_id=? ORDER BY external_variant_id').bind(key).all<{external_variant_id:string}>()).results.map(x=>x.external_variant_id);
 if(!mappings.length)return json({error:'No mapped supplier variants'},409);
 try{
 const fresh=normalizeCJDetails(await cjProductCall(db,c,'/product/query',new URLSearchParams({pid:item.external_id})));
 if(fresh.pid!==item.external_id||!fresh.variants.length)throw Error('Incomplete or mismatched CJ product response');
 if(!await rate(db,scheduled?'cj:scheduled':'cj:products:'+actor,30))return json({error:'CJ request limit reached. Retry later.'},429);
 const inventory=await cjProductCall(db,c,'/product/stock/getInventoryByPid',new URLSearchParams({pid:item.external_id}));
 const variants=compareSupplier(old,fresh,inventory,mappings);
 const changed=variants.some(v=>v.state==='price_changed'||((v.state==='missing'||v.state==='unknown_price')&&v.previous_usd!==null));
 // Only supplier price observations change the source snapshot. Preserve merchant metadata, selected gallery and mapping.
 const next={...old,variants:old.variants.map(v=>{const n=fresh.variants.find(x=>x.vid===v.vid&&!x.combined);return mappings.includes(v.vid)?{...v,price_usd:n?.price_usd??null}:v;})};
 const record={variants,price_review_required:changed,stock_note:'Supplier inventory evidence only; shipping and sellable stock are not confirmed.'};
 const guard=db.prepare("INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) SELECT ?,?,'cj_sync_guard','product_imports',CASE WHEN EXISTS(SELECT 1 FROM cj_import_details WHERE import_id=? AND revision=?) THEN ? ELSE NULL END").bind(crypto.randomUUID(),actor,key,item.revision,key);
 const writes=[guard];
 if(changed)writes.push(db.prepare('UPDATE cj_import_details SET snapshot_json=?,revision=revision+1,fetched_at=CURRENT_TIMESTAMP,actor_id=? WHERE import_id=? AND revision=?').bind(JSON.stringify(next),actor,key,item.revision),db.prepare('UPDATE cj_publications SET approved=0,actor_id=?,updated_at=CURRENT_TIMESTAMP WHERE import_id=?').bind(actor,key),db.prepare("UPDATE supplier_offers SET status='suspended',verified_at=NULL WHERE id IN (SELECT offer_id FROM cj_published_offers WHERE import_id=?)").bind(key),db.prepare("UPDATE products SET status='draft' WHERE id=? AND status='active'").bind(item.product_id));
 writes.push(db.prepare('INSERT INTO cj_supplier_sync(import_id,snapshot_revision,observation_json,actor_id) VALUES(?,?,?,?) ON CONFLICT(import_id) DO UPDATE SET snapshot_revision=excluded.snapshot_revision,observation_json=excluded.observation_json,actor_id=excluded.actor_id,checked_at=CURRENT_TIMESTAMP').bind(key,item.revision+(changed?1:0),JSON.stringify(record),actor));
 await db.batch(writes);return json({data:record,current_revision:item.revision+(changed?1:0)});
 }catch(e){const failure=cjFailure(e);return json({error:e instanceof Error&&e.message==='Unexpected CJ inventory response'?e.message:safeError(e)},failure.status,failure.headers);}
}
