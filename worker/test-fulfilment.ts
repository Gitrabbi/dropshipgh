import {body,rate,type AuthDB} from './auth';
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function testFulfilment(req:Request,db:AuthDB,actor:string){
 const vendor=new URL(req.url).searchParams.get('vendor_id')||'';
 if(!vendor||vendor.length>100||!await db.prepare('SELECT 1 FROM marketplace_vendor_eligible_members WHERE vendor_id=? AND user_id=?').bind(vendor,actor).first())return json({error:'Store access unavailable'},404);
 if(req.method==='GET'){
 const rows=await db.prepare("SELECT o.test_order_id,o.source_region,o.subtotal_pesewas,o.items_json,o.status,o.created_at,f.fulfilment_state,f.fulfilment_revision,f.fulfilment_updated_at,(SELECT json_group_array(json_object('state',h.state,'note',h.note,'created_at',h.created_at,'revision',h.revision)) FROM (SELECT state,note,created_at,revision FROM marketplace_test_fulfilment_events WHERE test_order_id=o.test_order_id AND supplier_id=o.supplier_id AND source_region=o.source_region ORDER BY revision) h) AS history_json FROM marketplace_test_seller_orders o JOIN marketplace_test_fulfilment_current f USING(test_order_id,supplier_id,source_region) JOIN marketplace_vendor_eligible_members e ON e.supplier_id=o.supplier_id WHERE e.vendor_id=? AND e.user_id=? ORDER BY o.created_at DESC,o.test_order_id LIMIT 100").bind(vendor,actor).all();
 return json({data:rows.results,mode:'test'});
 }
 if(req.method!=='PATCH')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Request origin not allowed'},403);
 if(!await rate(db,'test-fulfilment:'+actor,100))return json({error:'Too many requests'},429);
 const d=await body(req);
 if(!d||d.confirm_test!==true||typeof d.test_order_id!=='string'||d.test_order_id.length>150||!['local','international'].includes(d.source_region)||!['accepted','processing','ready_for_dispatch','shipped','delivered','cancelled'].includes(d.state)||!Number.isSafeInteger(d.revision)||d.revision<0||d.revision>10||typeof d.note!=='string'||d.note.length>500||(d.state==='cancelled'&&!d.note.trim()))return json({error:'Confirm test transition and provide cancellation reason if needed'},400);
 try{
 const row=await db.prepare("INSERT INTO marketplace_test_fulfilment_events(id,test_order_id,supplier_id,source_region,actor_id,revision,state,note) SELECT ?,o.test_order_id,o.supplier_id,o.source_region,?,?,?,? FROM marketplace_test_seller_orders o JOIN marketplace_vendor_eligible_members e ON e.supplier_id=o.supplier_id WHERE o.test_order_id=? AND o.source_region=? AND e.vendor_id=? AND e.user_id=? RETURNING revision,state").bind(crypto.randomUUID(),actor,d.revision+1,d.state,d.note.trim(),d.test_order_id,d.source_region,vendor,actor).first();
 return row?json({data:row,mode:'test'}):json({error:'Order unavailable'},404);
 }catch{return json({error:'Order changed or transition not allowed. Refresh and retry.'},409);}
}
