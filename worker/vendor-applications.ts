import {body,rate,type AuthDB} from './auth';
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const clean=(v:unknown,max:number)=>typeof v==='string'&&v.trim().length<=max?v.trim():'';
export async function vendorApplications(req:Request,db:AuthDB,path:string,actor:string,admin:boolean){
 const base=admin?'/api/admin/vendor-applications':'/api/account/vendor-application';
 if(path!==base)return json({error:'Not found'},404);
 if(req.method==='GET'){
 try{
 if(admin){const raw=new URL(req.url).searchParams.get('offset')||'0';if(!/^\d{1,5}$/.test(raw))return json({error:'Invalid offset'},400);
 const rows=await db.prepare('SELECT * FROM marketplace_vendor_applications ORDER BY created_at DESC,id LIMIT 26 OFFSET ?').bind(Number(raw)).all();
 return json({data:rows.results.slice(0,25),has_more:rows.results.length>25});}
 const row=await db.prepare('SELECT id,store_name,slug,location,business_description,status,created_at FROM marketplace_vendor_applications WHERE applicant_id=?').bind(actor).first();
 const eligible=await db.prepare('SELECT vendor_id,membership_role FROM marketplace_vendor_eligible_members WHERE user_id=?').bind(actor).all();
 return json({data:row,stores:eligible.results});
 }catch(error){console.error('VENDOR_APPLICATION_READ_FAILED',error instanceof Error?error.name:'unknown');return json({error:'Vendor application service unavailable. Contact support if this persists.'},503);}
 }
 if(req.method!==(admin?'PATCH':'POST'))return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Request origin not allowed'},403);
 if(!await rate(db,'vendor-application:'+actor,admin?100:10))return json({error:'Too many requests'},429);
 const d=await body(req);if(!d)return json({error:'Invalid request'},400);
 if(admin){
 const id=clean(d.id,100),status=d.status,note=clean(d.review_note,1000);
 if(!id||!['approved','rejected'].includes(status)||!note||d.confirm_review!==true)return json({error:'Review decision, note and confirmation required'},400);
 try{const row=await db.prepare("UPDATE marketplace_vendor_applications SET status=?,reviewed_by=?,review_note=?,reviewed_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending' AND applicant_id<>? RETURNING id,status").bind(status,actor,note,id,actor).first();return row?json({data:row}):json({error:'Application unavailable for review'},409);}catch{return json({error:'Review could not be completed; verify applicant and store identity'},409);}
 }
 const name=clean(d.store_name,120),slug=clean(d.slug,100),location=clean(d.location,200),description=clean(d.business_description,1000);
 if(!name||!location||!description||! /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))return json({error:'Enter store name, lowercase store slug, Ghana location and business description'},400);
 try{const row=await db.prepare("INSERT INTO marketplace_vendor_applications(id,applicant_id,store_name,slug,location,business_description) SELECT ?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM marketplace_vendors WHERE slug=?) RETURNING id,status").bind(crypto.randomUUID(),actor,name,slug,location,description,slug).first();return row?json({data:row},201):json({error:'Store name unavailable'},409);}catch(error){const existing=await db.prepare('SELECT id,status FROM marketplace_vendor_applications WHERE applicant_id=?').bind(actor).first().catch(()=>null);if(existing)return json({data:existing},200);const conflict=await db.prepare('SELECT id FROM marketplace_vendor_applications WHERE slug=? UNION ALL SELECT id FROM marketplace_vendors WHERE slug=? LIMIT 1').bind(slug,slug).first().catch(()=>null);if(conflict)return json({error:'Store address already in use. Choose another.'},409);console.error('VENDOR_APPLICATION_WRITE_FAILED',error instanceof Error?error.name:'unknown');return json({error:'Unable to save application. Please retry or contact support.'},503);}
}
