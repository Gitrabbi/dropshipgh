import {body,rate,type AuthDB} from './auth';
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function businessInventory(req:Request,db:AuthDB,actor:string){
 if(req.method==='GET'){
 const rows=await db.prepare('SELECT campaign_id,title,quantity,unit_pesewas,acquisition_pesewas,inventory_status,created_at FROM business_test_inventory_register WHERE user_id=? ORDER BY created_at DESC,campaign_id LIMIT 100').bind(actor).all();
 const sources=await db.prepare("SELECT campaign_id,title,quantity,unit_pesewas,amount_pesewas FROM business_test_inventory_sources WHERE user_id=? AND import_status='eligible' ORDER BY campaign_id LIMIT 100").bind(actor).all();
 const totals=await db.prepare("SELECT count(*) AS lots,COALESCE(sum(quantity),0) AS units,COALESCE(sum(acquisition_pesewas),0) AS acquisition_pesewas FROM business_test_inventory_register WHERE user_id=? AND inventory_status='simulation_only'").bind(actor).first();
 return json({data:rows.results,sources:sources.results,totals,mode:'simulation',sellable:false});
 }
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Request origin not allowed'},403);
 if(!await rate(db,'business-inventory:'+actor,30))return json({error:'Too many requests'},429);
 const d=await body(req);if(!d||d.confirm_test!==true||typeof d.campaign_id!=='string'||!d.campaign_id||d.campaign_id.length>100)return json({error:'Select an eligible simulated delivery and confirm simulation only'},400);
 try{
 const row=await db.prepare("INSERT INTO business_test_inventory(campaign_id,user_id,quantity,unit_pesewas) SELECT campaign_id,user_id,quantity,unit_pesewas FROM business_test_inventory_sources WHERE campaign_id=? AND user_id=? AND import_status='eligible' RETURNING campaign_id").bind(d.campaign_id,actor).first();
 return row?json({data:row,mode:'simulation'},201):json({error:'Delivery not eligible or already imported'},409);
 }catch{return json({error:'Unable to import simulated delivery. Refresh and check eligibility.'},409);}
}
