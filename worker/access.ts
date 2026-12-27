import {wixCart} from './wix-cart';
import {wixOrderAudit} from './wix-order-audit';
import {wixSync} from './wix-sync';
import {wixConnection,type WixConfig} from './wix-connection';
import {retailOrders} from './retail-orders';
import {refreshAvailability} from './availability';
import {launchReadiness} from './launch-readiness';
import {businessDashboard} from './business-dashboard';
import {businessResale} from './business-resale';
import {businessInventory} from './business-inventory';
import {togetherDistribution} from './together-distribution';
import {togetherAllocations} from './together-allocations';
import {togetherRounds} from './together-rounds';
import {together} from './together';
import {resellerProcurement} from './reseller-procurement';
import {resellerQuotes} from './reseller-quotes';
import {testSettlements} from './test-settlements';
import {testEarnings} from './test-earnings';
import {testFulfilment} from './test-fulfilment';
import {vendorInventory} from './vendor-inventory';
import {vendorCatalogue} from './vendor-catalogue';
import {vendorListings} from './vendor-listings';
import {sellerCentre} from './seller-centre';
import {vendorApplications} from './vendor-applications';
import {emailStatus,type EmailConfig} from './transactional-email';
import {paymentAdmin,paymentCustomer,paymentDiagnostics,type PaymentConfig} from './paystack';
import {checkout} from './checkout';
import {customerAccount} from './customer-account';
import {monitorApi} from './cj-monitor';
import {adminDelivery} from './ghana-delivery';
import {cjShipping} from './cj-shipping';
import {cjSync} from './cj-sync';
import {publication} from './cj-publication';
import {cataloguePricingApi} from './catalogue-pricing';
import {cjDetails} from './cj-details';
import {cjProducts} from './cj-products';
import {cjConnection,cjStatus,type CJConfig} from './cj-connection';
import {providers} from './import-providers';
import {productImports} from './product-imports';
import {trueCost} from './truecost';
import {sourceCandidates} from './source-candidates';
import {sourcePhotos} from './source-photos';
import {sourcingApi} from './sourcing';
import {manageSuppliers} from './supplier-admin';
import {manageCatalogue} from './catalogue-admin';
import {sessionUser,type AuthDB} from './auth';
export type Role='customer'|'supplier'|'admin';
export type Permission='account:read'|'orders:own:read'|'supplier:access'|'admin:overview'|'admin:catalogue:write'|'admin:supplier:write';
const grants:Record<Role,readonly Permission[]>={customer:['account:read','orders:own:read'],supplier:['account:read','supplier:access'],admin:['account:read','admin:overview','admin:catalogue:write','admin:supplier:write']};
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
export async function protectedApi(request:Request,db:AuthDB,path:string,enabled:boolean,sourcingEnabled=false,photosEnabled=false,cjConfig:CJConfig&PaymentConfig&EmailConfig&WixConfig={}){
 if(!enabled)return json({error:'Account access is not yet enabled'},503);
 const p=await principal(request,db);if(!p)return json({error:'Authentication required'},401);
 if(/^\/api\/(account|admin)\/reseller-procurement\//.test(path)){
 const admin=path.startsWith('/api/admin/');
 if(admin?!permitted(p,'admin:overview'):!p.user.email_verified_at||!p.roles.includes('customer'))return json({error:'Forbidden'},403);
 return resellerProcurement(request,db,path,p.user.id,admin,sourcingEnabled);
 }
 if(/^\/api\/(account|admin)\/reseller-quotes\//.test(path)){
 const admin=path.startsWith('/api/admin/');
 if(admin?!permitted(p,'admin:overview'):!p.user.email_verified_at||!p.roles.includes('customer'))return json({error:'Forbidden'},403);
 return resellerQuotes(request,db,path,p.user.id,admin,sourcingEnabled);
 }
 if(path==='/api/admin/wix-order-audit'){
 if(!permitted(p,'admin:catalogue:write'))return json({error:'Forbidden'},403);
 return wixOrderAudit(request,db,cjConfig,p.user.id);
 }
 if(path==='/api/admin/wix-sync'){
 if(!permitted(p,'admin:catalogue:write'))return json({error:'Forbidden'},403);
 return wixSync(request,db,cjConfig,p.user.id);
 }
 if(path==='/api/admin/wix-connection'){
 if(!permitted(p,'admin:overview'))return json({error:'Forbidden'},403);
 return wixConnection(request,db,cjConfig,p.user.id);
 }
 if(path==='/api/admin/launch-readiness'){
 if(!permitted(p,'admin:overview'))return json({error:'Forbidden'},403);
 return launchReadiness(request,db,cjConfig);
 }
 if(path==='/api/account/retail-orders'||path==='/api/admin/retail-orders'){
 const admin=path.startsWith('/api/admin/');
 if(admin?!permitted(p,'admin:overview'):!p.user.email_verified_at||!p.roles.includes('customer'))return json({error:'Forbidden'},403);
 return retailOrders(request,db,p.user.id,admin);
 }
 if(path==='/api/account/availability'){
 if(!p.user.email_verified_at||!p.roles.includes('customer'))return json({error:'Verified customer account required'},403);
 return refreshAvailability(request,db,cjConfig,p.user.id);
 }
 if(path==='/api/account/business-dashboard'){
 if(!p.user.email_verified_at||!p.roles.includes('customer'))return json({error:'Verified customer account required'},403);
 return businessDashboard(request,db,p.user.id);
 }
 if(path==='/api/account/business-resale'){
 if(!p.user.email_verified_at||!p.roles.includes('customer'))return json({error:'Verified customer account required'},403);
 return businessResale(request,db,p.user.id);
 }
 if(path==='/api/account/business-inventory'){
 if(!p.user.email_verified_at||!p.roles.includes('customer'))return json({error:'Verified customer account required'},403);
 return businessInventory(request,db,p.user.id);
 }
 if(path==='/api/account/together-distribution'||path==='/api/admin/together-distribution'){
 const admin=path.startsWith('/api/admin/');
 if(admin?!permitted(p,'admin:overview'):!p.user.email_verified_at||!p.roles.includes('customer'))return json({error:'Forbidden'},403);
 return togetherDistribution(request,db,p.user.id,admin,sourcingEnabled);
 }
 if(path==='/api/account/together-allocations'||path==='/api/admin/together-allocations'){
 const admin=path.startsWith('/api/admin/');
 if(admin?!permitted(p,'admin:overview'):!p.user.email_verified_at||!p.roles.includes('customer'))return json({error:'Forbidden'},403);
 return togetherAllocations(request,db,p.user.id,admin,sourcingEnabled);
 }
 if(path==='/api/account/together-rounds'||path==='/api/admin/together-rounds'){
 const admin=path.startsWith('/api/admin/');
 if(admin?!permitted(p,'admin:overview'):!p.user.email_verified_at||!p.roles.includes('customer'))return json({error:'Forbidden'},403);
 return togetherRounds(request,db,p.user.id,admin,sourcingEnabled);
 }
 if(path==='/api/account/together'||path==='/api/admin/together'){
 const admin=path.startsWith('/api/admin/');
 if(admin?!permitted(p,'admin:overview'):!p.user.email_verified_at||!p.roles.includes('customer'))return json({error:'Forbidden'},403);
 return together(request,db,p.user.id,admin,sourcingEnabled);
 }
 if(path==='/api/admin/vendor-catalogue'){
 if(!permitted(p,'admin:catalogue:write'))return json({error:'Forbidden'},403);
 return vendorCatalogue(request,db,p.user.id);
 }
 if(path==='/api/account/vendor-listings'||path==='/api/admin/vendor-listings'){
 const admin=path.startsWith('/api/admin/');
 if(admin?!permitted(p,'admin:catalogue:write'):!p.user.email_verified_at)return json({error:'Forbidden'},403);
 return vendorListings(request,db,p.user.id,admin);
 }
 if(path==='/api/account/vendor-inventory'){
 if(!p.user.email_verified_at)return json({error:'Verified account required'},403);
 return vendorInventory(request,db,p.user.id);
 }
 if(path==='/api/account/test-settlements'||path==='/api/admin/test-settlements'){
 const admin=path.startsWith('/api/admin/');
 if(admin?!permitted(p,'admin:supplier:write'):!p.user.email_verified_at)return json({error:'Forbidden'},403);
 return testSettlements(request,db,p.user.id,admin);
 }
 if(path==='/api/account/test-earnings'||path==='/api/admin/test-earnings'){
 const admin=path.startsWith('/api/admin/');
 if(admin?!permitted(p,'admin:supplier:write'):!p.user.email_verified_at)return json({error:'Forbidden'},403);
 return testEarnings(request,db,p.user.id,admin);
 }
 if(path==='/api/account/seller-test-orders'){
 if(!p.user.email_verified_at)return json({error:'Verified account required'},403);
 return testFulfilment(request,db,p.user.id);
 }
 if(path==='/api/account/seller-centre'){
 if(!p.user.email_verified_at)return json({error:'Verified account required'},403);
 return sellerCentre(request,db,p.user.id);
 }
 if(path==='/api/account/vendor-application'||path==='/api/admin/vendor-applications'){
 const admin=path.startsWith('/api/admin/');
 if(admin?!permitted(p,'admin:supplier:write'):(!p.user.email_verified_at||!p.roles.includes('customer')))return json({error:'Forbidden'},403);
 return vendorApplications(request,db,path,p.user.id,admin);
 }
 if(path==='/api/admin/email-status'&&request.method==='GET'){
 if(!permitted(p,'admin:overview'))return json({error:'Forbidden'},403);
 return json({...emailStatus(cjConfig),note:'Configuration check only; delivery requires a real verification request.'});
 }
 if(path==='/api/admin/payment-diagnostics'){
 if(!permitted(p,'admin:overview'))return json({error:'Forbidden'},403);
 return paymentDiagnostics(request,db,cjConfig,p.user.id);
 }
 if(path==='/api/admin/payments'){
 if(!permitted(p,'admin:overview'))return json({error:'Forbidden'},403);
 return paymentAdmin(request,db,cjConfig,p.user.id);
 }
 if(path==='/api/account/payments'){
 if(!p.user.email_verified_at||!p.roles.includes('customer'))return json({error:'Verified customer account required'},403);
 return paymentCustomer(request,db,cjConfig,p.user);
 }
 if(path==='/api/account/wix-cart'){
 if(!permitted(p,'orders:own:read'))return json({error:'Verified customer account required'},403);
 return wixCart(request,db,cjConfig,p.user.id);
 }
 if(path==='/api/account/checkout'){
 if(!p.user.email_verified_at||!p.roles.includes('customer'))return json({error:'Verified customer account required'},403);
 return checkout(request,db,p.user.id,cjConfig);
 }
 if(['/api/account/addresses','/api/account/wishlist'].includes(path)){
 if(!p.user.email_verified_at||!p.roles.includes('customer'))return json({error:'Verified customer account required'},403);
 return customerAccount(request,db,path,p.user.id);
 }
 if(/^\/api\/(account|admin)\/sourcing(\/|$)/.test(path)){
 const admin=permitted(p,'admin:overview');
 if(!p.user.email_verified_at||(!admin&&!p.roles.includes('customer')))return json({error:'Verified customer or administrator account required'},403);
 if(/^\/api\/(account|admin)\/sourcing\/[^/]+\/photos(?:\/|$)/.test(path))return sourcePhotos(request,db,path,p.user.id,admin,sourcingEnabled&&photosEnabled);
 if(/^\/api\/(account|admin)\/sourcing\/[^/]+\/candidates(?:\/|$)/.test(path)){
 if(!admin||!path.startsWith('/api/admin/'))return json({error:'Forbidden'},403);
 if(path.endsWith('/truecost'))return trueCost(request,db,path,p.user.id,sourcingEnabled);
 return sourceCandidates(request,db,path,p.user.id,sourcingEnabled);
 }
 return sourcingApi(request,db,path,p.user.id,admin,sourcingEnabled,photosEnabled);
 }
 if(path==='/api/admin/cj-products'||path==='/api/admin/cj-products/import'){
 if(!permitted(p,'admin:catalogue:write'))return json({error:'Forbidden'},403);
 return cjProducts(request,db,cjConfig,path,p.user.id);
 }
 if(path==='/api/admin/ghana-delivery'){
 if(!permitted(p,'admin:catalogue:write'))return json({error:'Forbidden'},403);
 return adminDelivery(request,db,p.user.id);
 }
 if(path==='/api/admin/cj-monitor'){
 if(!permitted(p,'admin:catalogue:write'))return json({error:'Forbidden'},403);
 return monitorApi(request,db,cjConfig,p.user.id);
 }
 if(path==='/api/admin/cj-connection'){
 if(!permitted(p,'admin:catalogue:write'))return json({error:'Forbidden'},403);
 return cjConnection(request,db,cjConfig,p.user.id);
 }
 if(path==='/api/admin/import-providers'&&request.method==='GET'){
 if(!permitted(p,'admin:catalogue:write'))return json({error:'Forbidden'},403);
 const cj=await cjStatus(db,cjConfig);
 return json({data:providers.map(x=>x.id==='cj'?{...x,...cj}:x)});
 }
 if(/^\/api\/admin\/product-imports\/[^/]+\/cj-details$/.test(path)){
 if(!permitted(p,'admin:catalogue:write'))return json({error:'Forbidden'},403);
 return cjDetails(request,db,cjConfig,path,p.user.id);
 }
 if(/^\/api\/admin\/product-imports\/[^/]+\/shipping$/.test(path)){
 if(!permitted(p,'admin:catalogue:write'))return json({error:'Forbidden'},403);
 return cjShipping(request,db,cjConfig,path,p.user.id);
 }
 if(/^\/api\/admin\/product-imports\/[^/]+\/supplier-sync$/.test(path)){
 if(!permitted(p,'admin:catalogue:write'))return json({error:'Forbidden'},403);
 return cjSync(request,db,cjConfig,path,p.user.id);
 }
 if(path==='/api/admin/cj-pricing-profiles'||path==='/api/admin/catalogue-fx'||/^\/api\/admin\/product-imports\/[^/]+\/pricing$/.test(path)){
 if(!permitted(p,'admin:catalogue:write'))return json({error:'Forbidden'},403);
 return cataloguePricingApi(request,db,path,p.user.id);
 }
 if(/^\/api\/admin\/product-imports\/[^/]+\/publication$/.test(path)){
 if(!permitted(p,'admin:catalogue:write'))return json({error:'Forbidden'},403);
 return publication(request,db,path,p.user.id);
 }
 if(path==='/api/admin/import-providers'||/^\/api\/admin\/product-imports(?:\/|$)/.test(path)){
 if(!permitted(p,'admin:catalogue:write'))return json({error:'Forbidden'},403);
 return productImports(request,db,path,p.user.id);
 }
 if(path==='/api/admin/category-options'&&request.method==='GET'){
 if(!permitted(p,'admin:catalogue:write'))return json({error:'Forbidden'},403);
 const q=(new URL(request.url).searchParams.get('q')||'').trim().slice(0,100),like='%'+q.replace(/[!%_]/g,c=>'!'+c)+'%';
 const rows=await db.prepare("SELECT id,name,slug,active FROM categories WHERE name LIKE ? ESCAPE '!' OR slug LIKE ? ESCAPE '!' OR id=? ORDER BY name,id LIMIT 100").bind(like,like,q).all();
 return json({data:rows.results});
 }
 if(/^\/api\/admin\/(products|categories|variants|specifications)(\/|$)/.test(path)&&(request.method!=='GET'||/^\/api\/admin\/(products|categories)\//.test(path))){
 if(!permitted(p,'admin:catalogue:write'))return json({error:'Forbidden'},403);
 return manageCatalogue(request,db,path,p.user.id);
 }
 if(path==='/api/admin/offer-options'||(/^\/api\/admin\/(suppliers|offers)(\/|$)/.test(path)&&(request.method!=='GET'||/^\/api\/admin\/(suppliers|offers)\//.test(path)))){
 if(!permitted(p,'admin:supplier:write'))return json({error:'Forbidden'},403);
 return manageSuppliers(request,db,path,p.user.id);
 }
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
 const counts=await db.prepare("SELECT (SELECT count(*) FROM products) AS products,(SELECT count(*) FROM categories) AS categories,(SELECT count(*) FROM suppliers) AS suppliers,(SELECT count(*) FROM supplier_offers) AS offers,(SELECT count(*) FROM user_profiles) AS users,(SELECT count(*) FROM orders) AS orders,(SELECT count(*) FROM products WHERE status='draft') AS draft_products,(SELECT count(*) FROM products WHERE status='active') AS active_products,(SELECT count(*) FROM categories WHERE active=1) AS active_categories,(SELECT count(*) FROM suppliers WHERE verification_status='verified') AS verified_suppliers,(SELECT count(*) FROM suppliers WHERE verification_status='pending') AS pending_suppliers,(SELECT count(*) FROM supplier_offers WHERE status='active') AS active_offers,(SELECT count(*) FROM user_profiles WHERE status='active') AS active_users,(SELECT count(*) FROM orders WHERE status='draft') AS draft_orders").first();
 return json({data:counts,commerce:'disabled',database:'ready',generated_at:new Date().toISOString()});
 }
 const sections:Record<string,string>={
 '/api/admin/audit':"SELECT id,actor_id,action,entity_type,entity_id,created_at FROM audit_events ORDER BY created_at DESC,id DESC",
 '/api/admin/products':"SELECT p.id,p.name,p.slug,p.status,c.name AS category FROM products p JOIN categories c ON c.id=p.category_id ORDER BY p.name,p.id",
 '/api/admin/categories':"SELECT id,name,slug,active,parent_id FROM categories ORDER BY name,id",
 '/api/admin/suppliers':"SELECT id,name,country_code,verification_status FROM suppliers ORDER BY name,id",
 '/api/admin/offers':"SELECT o.id,p.name AS product,v.label AS variant,s.name AS supplier,o.source_region,o.price_pesewas,o.stock_status,o.status FROM supplier_offers o JOIN suppliers s ON s.id=o.supplier_id JOIN product_variants v ON v.id=o.variant_id JOIN products p ON p.id=v.product_id ORDER BY p.name,o.id"
 };
 if(Object.hasOwn(sections,path)){
 if(!permitted(p,'admin:overview'))return json({error:'Forbidden'},403);
 const params=new URL(request.url).searchParams,raw=params.get('offset')||'0';
 if(!/^\d+$/.test(raw)||Number(raw)>100000)return json({error:'Invalid pagination'},400);
 const offset=Number(raw),limit=25;
 const rows=await db.prepare(sections[path]+' LIMIT ? OFFSET ?').bind(limit+1,offset).all();
 return json({data:rows.results.slice(0,limit),pagination:{offset,limit,has_more:rows.results.length>limit}});
 }
 return json({error:'Not found'},404);
}
