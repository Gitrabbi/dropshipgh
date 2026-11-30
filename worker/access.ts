import {sessionUser,type AuthDB} from './auth';
export type Role='customer'|'supplier'|'admin';
export type Permission='account:read'|'orders:own:read'|'supplier:access'|'admin:overview';
const grants:Record<Role,readonly Permission[]>={customer:['account:read','orders:own:read'],supplier:['account:read','supplier:access'],admin:['account:read','admin:overview']};
export async function principal(request:Request,db:AuthDB){
 const user=await sessionUser(request,db);if(!user)return null;
 const rows=await db.prepare('SELECT role_id FROM user_roles WHERE user_id=? ORDER BY role_id').bind(user.id).all<{role_id:string}>();
 const roles=rows.results.map(r=>r.role_id).filter((r):r is Role=>Object.hasOwn(grants,r));
 const permissions=[...new Set(roles.flatMap(r=>grants[r]))];
 return {user,roles,permissions};
}
export type Principal=NonNullable<Awaited<ReturnType<typeof principal>>>;
export function permitted(p:Principal,permission:Permission){return p.permissions.includes(permission)&&(permission==='account:read'||!!p.user.email_verified_at);}
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...(status===405?{'Allow':'GET'}:{})}});
export async function protectedApi(request:Request,db:AuthDB,path:string,enabled:boolean){
 if(!enabled)return json({error:'Account access is not yet enabled'},503);
 const p=await principal(request,db);if(!p)return json({error:'Authentication required'},401);
 if(request.method!=='GET')return json({error:'Method not allowed'},405);
 if(path==='/api/account/access')return json({roles:p.roles,permissions:p.permissions.filter(x=>permitted(p,x)),email_verified:!!p.user.email_verified_at});
 if(path==='/api/account/orders'){
 if(!permitted(p,'orders:own:read'))return json({error:'Forbidden'},403);
 const rows=await db.prepare('SELECT id,status,currency,created_at FROM orders WHERE customer_id=? ORDER BY created_at DESC,id LIMIT 100').bind(p.user.id).all();return json({data:rows.results});
 }
 if(path==='/api/supplier/access'){
 if(!permitted(p,'supplier:access'))return json({error:'Forbidden'},403);
 return json({status:'authorized',management:'not_enabled'});
 }
 if(path==='/api/admin/overview'){
 if(!permitted(p,'admin:overview'))return json({error:'Forbidden'},403);
 const counts=await db.prepare("SELECT (SELECT count(*) FROM products) AS products,(SELECT count(*) FROM categories) AS categories,(SELECT count(*) FROM suppliers) AS suppliers,(SELECT count(*) FROM supplier_offers) AS offers,(SELECT count(*) FROM user_profiles) AS users,(SELECT count(*) FROM orders) AS orders").first();
 return json({data:counts,commerce:'disabled'});
 }
 return json({error:'Not found'},404);
}
