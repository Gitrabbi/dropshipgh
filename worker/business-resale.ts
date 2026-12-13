import {body,rate,type AuthDB} from './auth';
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function businessResale(req:Request,db:AuthDB,actor:string){
 if(req.method==='GET'){
 const vendors=await db.prepare('SELECT v.id,v.store_name FROM marketplace_vendor_eligible_members m JOIN marketplace_vendors v ON v.id=m.vendor_id WHERE m.user_id=? ORDER BY v.store_name').bind(actor).all();
 const lots=await db.prepare("SELECT i.campaign_id,i.title,i.unit_pesewas,i.quantity-COALESCE((SELECT sum(p.quantity) FROM business_test_resale_plans p WHERE p.campaign_id=i.campaign_id AND p.user_id=i.user_id AND p.status='draft'),0) AS available FROM business_test_inventory_register i WHERE i.user_id=? AND i.inventory_status='simulation_only'").bind(actor).all();
 const plans=await db.prepare('SELECT id,title,store_name,quantity,unit_cost_pesewas,resale_unit_pesewas,commission_bps,other_cost_pesewas,acquisition_pesewas,revenue_pesewas,commission_pesewas,projected_profit_pesewas,status,effective_status,revision FROM business_test_resale_summary WHERE user_id=? ORDER BY created_at DESC,id LIMIT 100').bind(actor).all();
 const policy=await db.prepare('SELECT rate_bps FROM marketplace_test_commission_policy ORDER BY revision DESC LIMIT 1').first<{rate_bps:number}>();
 return json({vendors:vendors.results,lots:lots.results,plans:plans.results,rate_bps:policy?.rate_bps??null,mode:'simulation',sellable:false});
 }
 if(!['POST','PATCH'].includes(req.method))return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Request origin not allowed'},403);
 if(!await rate(db,'business-resale:'+actor,30))return json({error:'Too many requests'},429);
 const d=await body(req);if(!d||d.confirm_test!==true)return json({error:'Confirm simulation only'},400);
 const integer=(v:unknown,min:number,max:number)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
 const str=(v:unknown,max:number)=>typeof v==='string'&&v.trim().length>0&&v.trim().length<=max;
 try{
 if(req.method==='PATCH'){
 if(!str(d.id,100)||!integer(d.revision,1,1000000))return json({error:'Invalid plan'},400);
 const row=await db.prepare("UPDATE business_test_resale_plans SET status='archived',revision=revision+1 WHERE id=? AND user_id=? AND revision=? AND status='draft' RETURNING id").bind(d.id,actor,d.revision).first();
 return row?json({data:row}):json({error:'Plan changed or unavailable'},409);
 }
 if(!str(d.campaign_id,100)||!str(d.vendor_id,100)||!str(d.title,120)||!integer(d.quantity,1,100000)||!integer(d.resale_unit_pesewas,1,100000000)||!integer(d.other_cost_pesewas,0,100000000000)||!integer(d.commission_bps,0,10000))return json({error:'Check vendor, lot, quantity and price'},400);
 const row=await db.prepare("INSERT INTO business_test_resale_plans(id,campaign_id,user_id,vendor_id,title,quantity,unit_cost_pesewas,resale_unit_pesewas,commission_bps,other_cost_pesewas) SELECT ?,i.campaign_id,i.user_id,?,?,?,i.unit_pesewas,?,?,? FROM business_test_inventory_register i WHERE i.campaign_id=? AND i.user_id=? AND EXISTS(SELECT 1 FROM marketplace_test_commission_policy WHERE revision=(SELECT MAX(revision) FROM marketplace_test_commission_policy) AND rate_bps=?) RETURNING id").bind(crypto.randomUUID(),d.vendor_id,d.title.trim(),d.quantity,d.resale_unit_pesewas,d.commission_bps,d.other_cost_pesewas,d.campaign_id,actor,d.commission_bps).first();
 return row?json({data:row},201):json({error:'Inventory or commission policy changed; refresh'},409);
 }catch{return json({error:'Insufficient simulated inventory or vendor not eligible. Refresh and review.'},409);}
}
