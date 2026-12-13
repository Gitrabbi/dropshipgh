import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from '../.test-build/worker/index.js';
const origin='https://example.test';
function fixture(){const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');for(const file of ['0001_foundation.sql','0002_authentication.sql','0003_admin_setup.sql','0004_password_recovery.sql','0011_product_imports.sql','0013_cj_import_metadata.sql','0014_cj_product_details.sql','0015_catalogue_pricing.sql','0016_cj_publication.sql','0021_cj_supplier_sync.sql','0024_customer_accounts.sql'])db.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
const binding={prepare(sql){const stmt=db.prepare(sql);let args=[];const w={bind(...values){args=values;return w;},async first(){return stmt.get(...args)||null;},async all(){return {results:stmt.all(...args)};},async run(){return stmt.run(...args);},execute(){return stmt.run(...args);}};return w;},async batch(stmts){db.exec('BEGIN');try{const result=stmts.map(s=>s.execute());db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}};return {db,env:{DB:binding}};}
function req(env,path,data,cookie='',site=origin){return worker.default.fetch(new Request(origin+'/api/auth/'+path,{method:data===undefined?'GET':'POST',headers:{Origin:site,'Content-Type':'application/json',Cookie:cookie},...(data===undefined?{}:{body:JSON.stringify(data)})}),env);}
test('auth is disabled by default and rejects cross-origin writes',async()=>{const {db,env}=fixture();try{assert.equal((await req(env,'register',{})).status,503);assert.equal((await req(env,'logout',{},'','https://other.test')).status,403);assert.deepEqual(await (await req(env,'me')).json(),{user:null,registration_enabled:false,login_enabled:false});}finally{db.close();}});
test('gated test registration, login, session and logout',async()=>{const {db,env}=fixture();env.AUTH_ENABLED='true';env.REGISTRATION_ENABLED='true';try{const data={name:'Test',email:'test@example.test',password:'A test password 123'};const registered=await req(env,'register',data);assert.equal(registered.status,201);const header=registered.headers.get('set-cookie');assert.match(header,/HttpOnly/);assert.match(header,/Secure/);const cookie=header.split(';')[0];assert.equal((await (await req(env,'me',undefined,cookie)).json()).user.email,data.email);assert.equal(db.prepare('SELECT role_id FROM user_roles').get().role_id,'customer');assert.notEqual(db.prepare('SELECT password_hash FROM auth_credentials').get().password_hash,data.password);assert.equal((await req(env,'login',{...data,password:'wrong password 123'})).status,401);assert.equal((await req(env,'login',data)).status,200);assert.equal((await req(env,'logout',{},cookie)).status,200);assert.equal((await (await req(env,'me',undefined,cookie)).json()).user,null);}finally{db.close();}});

test('role checks deny guest, unverified users and unauthorized customers; revocation takes effect',async()=>{const {db,env}=fixture();env.AUTH_ENABLED='true';env.REGISTRATION_ENABLED='true';try{
 const get=(path,cookie='')=>worker.default.fetch(new Request(origin+path,{headers:{Cookie:cookie}}),env);
 assert.equal((await get('/api/admin/overview')).status,401);
 const registered=await req(env,'register',{name:'Test',email:'roles@example.test',password:'A test password 123',role:'admin'});assert.equal(registered.status,201);const cookie=registered.headers.get('set-cookie').split(';')[0];
 const id=db.prepare('SELECT id FROM user_profiles').get().id;
 assert.deepEqual((await (await get('/api/account/access',cookie)).json()).roles,['customer']);
 assert.equal((await get('/api/account/orders',cookie)).status,403);
 assert.equal((await get('/api/admin/overview',cookie)).status,403);
 db.prepare("UPDATE auth_credentials SET email_verified_at=CURRENT_TIMESTAMP WHERE user_id=?").run(id);
 assert.equal((await get('/api/account/orders',cookie)).status,200);
 assert.equal((await get('/api/admin/overview',cookie)).status,403);
 assert.equal((await get('/api/supplier/access',cookie)).status,403);
 db.prepare("INSERT INTO user_roles VALUES (?,'admin')").run(id);
 assert.equal((await get('/api/admin/overview',cookie)).status,200);
 db.prepare("DELETE FROM user_roles WHERE user_id=? AND role_id='admin'").run(id);
 assert.equal((await get('/api/admin/overview',cookie)).status,403);
 db.prepare("INSERT INTO user_roles VALUES (?,'supplier')").run(id);
 assert.equal((await get('/api/supplier/access',cookie)).status,200);
 db.prepare("UPDATE user_profiles SET status='suspended' WHERE id=?").run(id);
 assert.equal((await get('/api/account/access',cookie)).status,401);
}finally{db.close();}});
test('customer orders are scoped to session identity',async()=>{const {db,env}=fixture();env.AUTH_ENABLED='true';env.REGISTRATION_ENABLED='true';try{
 const registered=await req(env,'register',{name:'Test',email:'own@example.test',password:'A test password 123'});const cookie=registered.headers.get('set-cookie').split(';')[0];
 const id=db.prepare('SELECT id FROM user_profiles').get().id;
 db.prepare("UPDATE auth_credentials SET email_verified_at=CURRENT_TIMESTAMP WHERE user_id=?").run(id);
 db.exec("INSERT INTO user_profiles(id,auth_subject) VALUES ('other','other'); INSERT INTO orders(id,customer_id) VALUES ('other-order','other');");
 db.prepare("INSERT INTO orders(id,customer_id) VALUES ('own-order',?)").run(id);
 const response=await worker.default.fetch(new Request(origin+'/api/account/orders?customer_id=other',{headers:{Cookie:cookie}}),env);
 assert.equal(response.status,200);assert.deepEqual((await response.json()).data.map(x=>x.id),['own-order']);
}finally{db.close();}});

test('admin registers require verified administrator and use paginated real data',async()=>{const {db,env}=fixture();env.AUTH_ENABLED='true';env.REGISTRATION_ENABLED='true';try{
 const get=(path,cookie='')=>worker.default.fetch(new Request(origin+path,{headers:{Cookie:cookie}}),env);
 assert.equal((await get('/api/admin/products')).status,401);
 const registered=await req(env,'register',{name:'Test',email:'dashboard@example.test',password:'A test password 123'});assert.equal(registered.status,201);const cookie=registered.headers.get('set-cookie').split(';')[0];
 const id=db.prepare('SELECT id FROM user_profiles').get().id;
 db.prepare("UPDATE auth_credentials SET email_verified_at=CURRENT_TIMESTAMP WHERE user_id=?").run(id);
 assert.equal((await get('/api/admin/products',cookie)).status,403);
 db.prepare("INSERT INTO user_roles VALUES (?,'admin')").run(id);
 db.exec("INSERT INTO categories(id,slug,name) VALUES ('c','category','Category'); INSERT INTO products(id,category_id,slug,name) VALUES ('p','c','product','Product');");
 const overview=await (await get('/api/admin/overview',cookie)).json();assert.equal(overview.data.products,1);assert.equal(overview.data.draft_products,1);
 const products=await (await get('/api/admin/products',cookie)).json();assert.equal(products.data[0].name,'Product');assert.equal(products.pagination.has_more,false);
 assert.equal((await get('/api/admin/products?offset=-1',cookie)).status,400);
 assert.equal((await get('/api/admin/suppliers',cookie)).status,200);
 db.prepare("DELETE FROM user_roles WHERE user_id=? AND role_id='admin'").run(id);
 assert.equal((await get('/api/admin/products',cookie)).status,403);
}finally{db.close();}});

test('catalogue writes require verified admin, validate references and create audit events',async()=>{const {db,env}=fixture();env.AUTH_ENABLED='true';env.REGISTRATION_ENABLED='true';try{
 const registered=await req(env,'register',{name:'Test',email:'catalogue@example.test',password:'A test password 123'});assert.equal(registered.status,201);
 const cookie=registered.headers.get('set-cookie').split(';')[0],id=db.prepare('SELECT id FROM user_profiles').get().id;
 const write=(path,data,method='POST',site=origin)=>worker.default.fetch(new Request(origin+path,{method,headers:{Cookie:cookie,Origin:site,'Content-Type':'application/json'},body:JSON.stringify(data)}),env);
 const cat={name:'Electronics',slug:'electronics',active:true};
 assert.equal((await write('/api/admin/categories',cat)).status,403);
 db.prepare("INSERT INTO user_roles VALUES (?,'admin')").run(id);
 assert.equal((await write('/api/admin/categories',cat)).status,403);
 db.prepare("UPDATE auth_credentials SET email_verified_at=CURRENT_TIMESTAMP WHERE user_id=?").run(id);
 assert.equal((await write('/api/admin/categories',cat,'POST','https://other.test')).status,403);
 const cr=await write('/api/admin/categories',cat);assert.equal(cr.status,201);const category=(await cr.json()).id;
 assert.equal((await write('/api/admin/categories',cat)).status,409);
 assert.equal((await write('/api/admin/categories/'+category,{...cat,parent_id:category},'PATCH')).status,400);
 const productData={name:'Test product',slug:'test-product',category_id:category,status:'draft'};
 assert.equal((await write('/api/admin/products',{...productData,category_id:'missing'})).status,400);
 const pr=await write('/api/admin/products',productData);assert.equal(pr.status,201);const product=(await pr.json()).id;
 const variant=await write('/api/admin/variants',{product_id:product,sku:'TEST-01',label:'Standard',active:true,options:{colour:'black'}});assert.equal(variant.status,201);
 assert.equal((await write('/api/admin/specifications/'+product,{name:'Material',value:'Steel'})).status,201);
 assert.equal((await write('/api/admin/products/'+product,{...productData,status:'archived'},'PATCH')).status,200);
 assert.equal(db.prepare('SELECT status FROM products WHERE id=?').get(product).status,'archived');
 assert.equal(db.prepare('SELECT count(*) AS n FROM audit_events').get().n,5);
 assert.equal(db.prepare('SELECT count(*) AS n FROM audit_events WHERE actor_id=?').get(id).n,5);
}finally{db.close();}});

test('supplier management verifies reviewed offers, validates money and sourcing, and withdraws suspended suppliers',async()=>{const {db,env}=fixture();env.AUTH_ENABLED='true';env.REGISTRATION_ENABLED='true';try{
 const registered=await req(env,'register',{name:'Test',email:'supplier-admin@example.test',password:'A test password 123'});assert.equal(registered.status,201);
 const cookie=registered.headers.get('set-cookie').split(';')[0],id=db.prepare('SELECT id FROM user_profiles').get().id;
 const write=(path,data,method='POST',site=origin)=>worker.default.fetch(new Request(origin+path,{method,headers:{Cookie:cookie,Origin:site,'Content-Type':'application/json'},body:JSON.stringify(data)}),env);
 const supplier={name:'Example supplier',country_code:'GH',verification_status:'pending'};
 assert.equal((await write('/api/admin/suppliers',supplier)).status,403);
 db.prepare("INSERT INTO user_roles VALUES (?,'admin')").run(id);
 db.prepare("UPDATE auth_credentials SET email_verified_at=CURRENT_TIMESTAMP WHERE user_id=?").run(id);
 assert.equal((await write('/api/admin/suppliers',supplier,'POST','https://other.test')).status,403);
 const sr=await write('/api/admin/suppliers',supplier);assert.equal(sr.status,201);const sid=(await sr.json()).id;
 db.exec("INSERT INTO categories(id,slug,name,active) VALUES ('c','cat','Category',1); INSERT INTO products(id,category_id,slug,name,status) VALUES ('p','c','product','Product','active'); INSERT INTO product_variants(id,product_id,sku,label,active) VALUES ('v','p','sku','Standard',1);");
 const offer={supplier_id:sid,variant_id:'v',supplier_sku:'SUP-1',dispatch_country:'GH',source_region:'local',price_pesewas:15999,stock_status:'in_stock',stock_quantity:5,delivery_min_days:1,delivery_max_days:3,status:'active',confirm_review:true};
 assert.equal((await write('/api/admin/offers',offer)).status,400);
 assert.equal((await write('/api/admin/suppliers/'+sid,{...supplier,verification_status:'verified'},'PATCH')).status,400);
 assert.equal((await write('/api/admin/suppliers/'+sid,{...supplier,verification_status:'verified',confirm_review:true},'PATCH')).status,200);
 for(const bad of [{price_pesewas:1.5},{source_region:'international'},{delivery_min_days:5},{stock_quantity:0},{confirm_review:false}])assert.equal((await write('/api/admin/offers',{...offer,...bad})).status,400);
 const or=await write('/api/admin/offers',offer);assert.equal(or.status,201);const oid=(await or.json()).id;
 assert.equal((await write('/api/admin/offers',offer)).status,409);
 const read=path=>worker.default.fetch(new Request(origin+path,{headers:{Cookie:cookie}}),env);
 assert.equal((await (await read('/api/products')).json()).data[0].from_price_pesewas,15999);
 assert.equal((await (await read('/api/admin/offer-options?q=sku')).json()).variants[0].id,'v');
 assert.equal((await write('/api/admin/suppliers/'+sid,{...supplier,verification_status:'suspended'},'PATCH')).status,200);
 assert.equal(db.prepare('SELECT status FROM supplier_offers WHERE id=?').get(oid).status,'suspended');
 assert.equal((await (await read('/api/products')).json()).data.length,0);
 assert.equal(db.prepare('SELECT count(*) AS n FROM audit_events').get().n,4);
}finally{db.close();}});

test('private login gate allows existing accounts without public registration',async()=>{const {db,env}=fixture();env.AUTH_ENABLED='true';env.REGISTRATION_ENABLED='true';try{
 const data={name:'Admin',email:'private@example.test',password:'A test password 123'};
 assert.equal((await req(env,'register',data)).status,201);env.REGISTRATION_ENABLED='false';
 assert.equal((await req(env,'register',{...data,email:'other@example.test'})).status,503);
 const response=await req(env,'login',data);assert.equal(response.status,200);
 const me=await (await req(env,'me',undefined,response.headers.get('set-cookie').split(';')[0])).json();assert.equal(me.login_enabled,true);assert.equal(me.registration_enabled,false);
}finally{db.close();}});

test('browser admin setup is default closed, owner-bound, atomic and permanently single-use',async()=>{const {db,env}=fixture();try{
 const path=origin+'/api/admin-setup',secret='a'.repeat(64),data={email:'owner@example.test',name:'Owner',password:'Unique test password 123!',secret,confirm_owner:true};
 const get=()=>worker.default.fetch(new Request(path),env);
 const post=(d=data,site=origin)=>worker.default.fetch(new Request(path,{method:'POST',headers:{Origin:site,'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1'},body:JSON.stringify(d)}),env);
 assert.equal((await get()).status,404);env.ADMIN_SETUP_ENABLED='true';env.ADMIN_SETUP_SECRET=secret;env.ADMIN_SETUP_EMAIL=data.email;
 assert.equal((await get()).status,200);
 assert.equal((await post(data,'https://other.test')).status,403);
 assert.equal((await post({...data,secret:'b'.repeat(64)})).status,403);
 assert.equal((await post({...data,email:'other@example.test'})).status,400);
 const results=await Promise.all([post(),post()]);assert.equal(results.filter(r=>r.status===201).length,1);
 const success=await results.find(r=>r.status===201).json();assert.equal(success.ok,true);assert.equal(success.available,false);assert.match(success.request_id,/^[a-f0-9-]{36}$/);
 assert.equal(db.prepare("SELECT count(*) AS n FROM user_roles WHERE role_id='admin'").get().n,1);
 assert.equal(db.prepare('SELECT count(*) AS n FROM audit_events').get().n,1);
 assert.equal((await get()).status,410);
 env.AUTH_ENABLED='true';const login=await req(env,'login',data);assert.equal(login.status,200);assert.equal((await req(env,'register',{...data,email:'other@example.test'})).status,503);
 const cookie=login.headers.get('set-cookie').split(';')[0];assert.equal((await worker.default.fetch(new Request(origin+'/api/admin/overview',{headers:{Cookie:cookie}}),env)).status,200);
 db.exec("DELETE FROM user_roles WHERE role_id='admin'");assert.equal((await get()).status,410);
}finally{db.close();}});
test('existing administrator closes browser setup even before explicit browser provisioning',async()=>{const {db,env}=fixture();try{db.exec("INSERT INTO user_profiles(id,auth_subject) VALUES ('admin','local:admin'); INSERT INTO user_roles VALUES ('admin','admin');");env.ADMIN_SETUP_ENABLED='true';env.ADMIN_SETUP_SECRET='a'.repeat(64);env.ADMIN_SETUP_EMAIL='owner@example.test';assert.equal((await worker.default.fetch(new Request(origin+'/api/admin-setup'),env)).status,410);}finally{db.close();}});

test('setup configuration diagnostics do not disclose bindings and tolerate harmless hex formatting',async()=>{const {db,env}=fixture();try{
 const path=origin+'/api/admin-setup',get=()=>worker.default.fetch(new Request(path),env);
 env.ADMIN_SETUP_ENABLED='true';env.ADMIN_SETUP_EMAIL='owner@example.test';env.ADMIN_SETUP_SECRET='invalid-secret';
 const bad=await get();assert.equal(bad.status,404);assert.deepEqual(await bad.json(),{available:false,error:'Setup unavailable',diagnostic:'CONFIG_CHECK_V2'});
 env.ADMIN_SETUP_SECRET='  '+ 'AB'.repeat(32)+'\n';env.ADMIN_SETUP_ENABLED=true;
 assert.equal((await get()).status,200);
 env.ADMIN_SETUP_ENABLED=false;assert.equal((await get()).status,404);
 env.ADMIN_SETUP_ENABLED=' true ';assert.equal((await get()).status,200);
 env.ADMIN_SETUP_EMAIL='invalid';assert.equal((await get()).status,404);
}finally{db.close();}});

test('failed admin setup rolls back lock and profile on duplicate email',async()=>{const {db,env}=fixture();try{env.AUTH_ENABLED='true';env.REGISTRATION_ENABLED='true';const data={name:'Test',email:'owner@example.test',password:'Unique test password 123!'};assert.equal((await req(env,'register',data)).status,201);env.ADMIN_SETUP_ENABLED='true';env.ADMIN_SETUP_EMAIL=data.email;env.ADMIN_SETUP_SECRET='a'.repeat(64);const r=await worker.default.fetch(new Request(origin+'/api/admin-setup',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({...data,secret:env.ADMIN_SETUP_SECRET,confirm_owner:true})}),env);assert.equal(r.status,409);assert.match((await r.json()).request_id,/^[a-f0-9-]{36}$/);assert.equal(db.prepare('SELECT count(*) AS n FROM admin_setup_lock').get().n,0);assert.equal(db.prepare('SELECT count(*) AS n FROM user_profiles').get().n,1);assert.equal(db.prepare("SELECT count(*) AS n FROM user_roles WHERE role_id='admin'").get().n,0);}finally{db.close();}});

test('operator-only provisioning is atomic, creates no usable password and closes setup',async()=>{const {db,env}=fixture();try{
 db.prepare('INSERT INTO admin_recovery_provision(singleton,email,display_name) VALUES (1,?,?)').run('owner@example.test','Owner');
 assert.equal(db.prepare("SELECT count(*) AS n FROM user_roles WHERE role_id='admin'").get().n,1);
 assert.equal(db.prepare('SELECT count(*) AS n FROM admin_setup_lock').get().n,1);
 assert.equal(db.prepare('SELECT email_verified_at FROM auth_credentials').get().email_verified_at,null);
 assert.throws(()=>db.prepare('INSERT INTO admin_recovery_provision(singleton,email,display_name) VALUES (1,?,?)').run('other@example.test','Other'));
 env.AUTH_ENABLED='true';assert.equal((await req(env,'login',{email:'owner@example.test',password:'Unknown password 123!'})).status,401);
}finally{db.close();}});
test('email recovery stores token hash, uses configured recipient, consumes token and revokes sessions',async()=>{const {db,env}=fixture();try{
 db.prepare('INSERT INTO admin_recovery_provision(singleton,email,display_name) VALUES (1,?,?)').run('owner@example.test','Owner');
 Object.assign(env,{PASSWORD_RECOVERY_ENABLED:'true',RECOVERY_FROM_EMAIL:'test@dropshipgh.com',RECOVERY_ORIGIN:'https://dropshipgh.com'});
 let sent;env.EMAIL={async send(message){sent=message;return {messageId:'test-message'};}};
 const origin='https://dropshipgh.com';
 const post=(path,data,cookie='')=>worker.default.fetch(new Request(origin+'/api/auth/'+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',Cookie:cookie},body:JSON.stringify(data)}),env);
 assert.equal((await post('forgot-password',{email:'owner@example.test'})).status,200);
 assert.equal(sent.to,'owner@example.test');assert.equal(sent.from,'test@dropshipgh.com');const token=sent.text.match(/#token=([a-f0-9]{64})/)[1];
 assert.notEqual(db.prepare('SELECT token_hash FROM auth_password_resets').get().token_hash,token);
 assert.equal((await post('reset-password',{token,password:'New unique password 123!'})).status,200);
 assert.equal(db.prepare('SELECT count(*) AS n FROM auth_password_resets').get().n,0);
 assert.ok(db.prepare('SELECT email_verified_at FROM auth_credentials').get().email_verified_at);
 assert.equal((await post('reset-password',{token,password:'Another unique password!'})).status,400);
 env.AUTH_ENABLED='true';
 const login=await post('login',{email:'owner@example.test',password:'New unique password 123!'});assert.equal(login.status,200);
 const cookie=login.headers.get('set-cookie').split(';')[0];
 assert.equal((await post('change-password',{current_password:'New unique password 123!',password:'Updated unique password 123!'},cookie)).status,200);
 assert.equal(db.prepare('SELECT count(*) AS n FROM auth_sessions').get().n,0);
 assert.equal((await post('login',{email:'owner@example.test',password:'New unique password 123!'})).status,401);
 assert.equal((await post('login',{email:'owner@example.test',password:'Updated unique password 123!'})).status,200);
}finally{db.close();}});

test('starter taxonomy is repeatable and preserves operator records',async()=>{const {db,env}=fixture();try{
 db.exec("INSERT INTO categories(id,slug,name,active) VALUES ('custom','electronics','Custom electronics',0)");
 const migration=readFileSync(new URL('../migrations/0005_catalogue_categories.sql',import.meta.url),'utf8');
 db.exec(migration);db.exec(migration);
 assert.equal(db.prepare('SELECT count(*) AS n FROM categories').get().n,6);
 assert.equal(db.prepare("SELECT name FROM categories WHERE slug='electronics'").get().name,'Custom electronics');
 assert.equal(db.prepare('SELECT count(*) AS n FROM products').get().n,0);
 assert.equal(db.prepare('SELECT count(*) AS n FROM suppliers').get().n,0);
 const publicCategories=await worker.default.fetch(new Request(origin+'/api/categories'),env);
 assert.equal((await publicCategories.json()).data.length,5);
}finally{db.close();}});
test('admin catalogue lifecycle from starter category to eligible public offer and withdrawal',async()=>{const {db,env}=fixture();try{
 db.exec(readFileSync(new URL('../migrations/0005_catalogue_categories.sql',import.meta.url),'utf8'));
 env.AUTH_ENABLED='true';env.REGISTRATION_ENABLED='true';
 const reg=await req(env,'register',{name:'QA operator',email:'catalogue-qa@example.test',password:'A test password 123'});
 assert.equal(reg.status,201);
 const cookie=reg.headers.get('set-cookie').split(';')[0],id=db.prepare('SELECT id FROM user_profiles').get().id;
 const read=(path,authenticated=true)=>worker.default.fetch(new Request(origin+path,{headers:authenticated?{Cookie:cookie}:{}}),env);
 const write=(path,data,method='POST')=>worker.default.fetch(new Request(origin+path,{method,headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(data)}),env);
 assert.equal((await read('/api/admin/category-options',false)).status,401);
 assert.equal((await read('/api/admin/category-options')).status,403);
 db.prepare("INSERT INTO user_roles VALUES (?,'admin')").run(id);
 db.prepare("UPDATE auth_credentials SET email_verified_at=CURRENT_TIMESTAMP WHERE user_id=?").run(id);
 const choices=await (await read('/api/admin/category-options?q=electronics')).json();
 assert.equal(choices.data.length,1);
 assert.equal((await (await read('/api/admin/category-options?q=%25')).json()).data.length,0);
 const product={name:'QA product',slug:'qa-product',category_id:choices.data[0].id,description:'Isolated test fixture',status:'draft'};
 const pr=await write('/api/admin/products',product);assert.equal(pr.status,201);const pid=(await pr.json()).id;
 const vr=await write('/api/admin/variants',{product_id:pid,sku:'QA-1',label:'Standard',active:true,options:{}});assert.equal(vr.status,201);const vid=(await vr.json()).id;
 const supplier={name:'QA supplier',country_code:'GH',verification_status:'pending'};
 const sr=await write('/api/admin/suppliers',supplier);assert.equal(sr.status,201);const sid=(await sr.json()).id;
 const offer={supplier_id:sid,variant_id:vid,supplier_sku:'QA-OFFER',dispatch_country:'GH',source_region:'local',price_pesewas:12345,stock_status:'in_stock',stock_quantity:3,delivery_min_days:1,delivery_max_days:3,status:'active',confirm_review:true};
 assert.equal((await write('/api/admin/offers',offer)).status,400);
 assert.equal((await write('/api/admin/suppliers/'+sid,{...supplier,verification_status:'verified',confirm_review:true},'PATCH')).status,200);
 assert.equal((await write('/api/admin/offers',offer)).status,201);
 assert.equal((await read('/api/products/qa-product',false)).status,404);
 assert.equal((await write('/api/admin/products/'+pid,{...product,status:'active'},'PATCH')).status,200);
 const detail=await read('/api/products/qa-product',false);assert.equal(detail.status,200);assert.equal((await detail.json()).data.offers[0].price_pesewas,12345);
 assert.equal((await write('/api/admin/suppliers/'+sid,{...supplier,verification_status:'suspended'},'PATCH')).status,200);
 assert.equal((await read('/api/products/qa-product',false)).status,404);
 assert.equal(db.prepare('SELECT count(*) AS n FROM audit_events WHERE actor_id=?').get(id).n,7);
}finally{db.close();}});

test('sourcing pilot enforces ownership, verification, status transitions and audit',async()=>{const {db,env}=fixture();try{
 db.exec(readFileSync(new URL('../migrations/0006_sourcing_requests.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../migrations/0036_reseller_procurement.sql',import.meta.url),'utf8'));
 env.AUTH_ENABLED='true';env.REGISTRATION_ENABLED='true';
 async function account(email){const r=await req(env,'register',{name:'QA',email,password:'A test password 123'});assert.equal(r.status,201);return r.headers.get('set-cookie').split(';')[0];}
 const a=await account('source-a@example.test'),b=await account('source-b@example.test'),admin=await account('source-admin@example.test');
 const call=(path,cookie,data,method='GET',site=origin)=>worker.default.fetch(new Request(origin+path,{method,headers:{Cookie:cookie,Origin:site,'Content-Type':'application/json'},...(data===undefined?{}:{body:JSON.stringify(data)})}),env);
 const base='/api/account/sourcing',inbox='/api/admin/sourcing';
 const payload={title:'Test part',description:'Test dimensions',reference_url:'https://example.test/item',quantity:2,budget_pesewas:15000,delivery_area:'Accra',source_preference:'either'};
 assert.equal((await call(base,a,payload,'POST')).status,403);
 db.exec("UPDATE auth_credentials SET email_verified_at=CURRENT_TIMESTAMP");
 assert.equal((await call(base,a,payload,'POST')).status,503);
 env.SOURCING_ENABLED='true';
 assert.equal((await call(base,'',undefined)).status,401);
 assert.equal((await call(base,a,payload,'POST','https://other.test')).status,403);
 assert.equal((await call(base,a,{...payload,reference_url:'javascript:alert(1)'},'POST')).status,400);
 const created=await call(base,a,payload,'POST');assert.equal(created.status,201);const {id}=await created.json();
 assert.equal((await call(base+'/'+id,b)).status,404);
 assert.equal((await call(inbox,b)).status,403);
 assert.equal((await (await call(base,b)).json()).data.length,0);
 const adminId=db.prepare("SELECT user_id FROM auth_credentials WHERE email='source-admin@example.test'").get().user_id;
 db.prepare("INSERT INTO user_roles VALUES (?,'admin')").run(adminId);
 assert.equal((await call(inbox,admin)).status,200);
 assert.equal((await call(inbox+'/'+id,admin,{status:'closed',revision:0},'PATCH')).status,400);
 assert.equal((await call(inbox+'/'+id,admin,{status:'reviewing',revision:0,customer_message:'Review started'},'PATCH')).status,200);
 assert.equal((await call(inbox+'/'+id,admin,{status:'sourcing',revision:0},'PATCH')).status,409);
 const row=(await (await call(base+'/'+id,a)).json()).data;
 assert.equal(row.customer_message,'Review started');
 assert.equal((await call(base+'/'+id,a,{status:'sourcing',revision:1},'PATCH')).status,400);
 assert.equal((await call(base+'/'+id,a,{status:'cancelled',revision:1},'PATCH')).status,200);
 assert.equal(db.prepare("SELECT count(*) AS n FROM audit_events WHERE entity_type='sourcing_requests'").get().n,3);
 assert.equal(db.prepare('SELECT count(*) AS n FROM orders').get().n,0);
}finally{db.close();}});

test('private sourcing photos enforce owner access, formats, limits and request status',async()=>{const {db,env}=fixture();try{
 for(const name of ['0006_sourcing_requests.sql','0036_reseller_procurement.sql','0007_sourcing_photos.sql','0008_d1_source_photos.sql'])db.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
 Object.assign(env,{AUTH_ENABLED:'true',REGISTRATION_ENABLED:'true',SOURCING_ENABLED:'true',SOURCE_PHOTOS_ENABLED:'true'});
 async function account(email){const r=await req(env,'register',{name:'QA',email,password:'A test password 123'});assert.equal(r.status,201);return r.headers.get('set-cookie').split(';')[0];}
 const a=await account('photo-a@example.test'),b=await account('photo-b@example.test'),admin=await account('photo-admin@example.test');
 db.exec("UPDATE auth_credentials SET email_verified_at=CURRENT_TIMESTAMP");
 const id=db.prepare("SELECT user_id FROM auth_credentials WHERE email='photo-a@example.test'").get().user_id;
 const adminId=db.prepare("SELECT user_id FROM auth_credentials WHERE email='photo-admin@example.test'").get().user_id;
 db.prepare("INSERT INTO user_roles VALUES (?,'admin')").run(adminId);
 db.prepare("INSERT INTO sourcing_requests(id,requester_id,title,description,quantity,delivery_area) VALUES ('r1',?,'Part','Description',1,'Accra')").run(id);
 const base='/api/account/sourcing/r1/photos',adminBase='/api/admin/sourcing/r1/photos';
 const png=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aCuoAAAAASUVORK5CYII=','base64'));
 const call=(path,cookie,body,kind='image/png',site=origin)=>worker.default.fetch(new Request(origin+path,{method:body?'POST':'GET',headers:{Cookie:cookie,Origin:site,'Content-Type':kind},...(body?{body}:{})}),env);
 assert.equal((await call(base,'')).status,401);
 assert.equal((await call(base,b)).status,404);
 assert.equal((await call(adminBase,b)).status,403);
 env.SOURCE_PHOTOS_ENABLED='false';assert.equal((await call(base,a)).status,503);env.SOURCE_PHOTOS_ENABLED='true';
 assert.equal((await call(base,a,png,'image/png','https://other.test')).status,403);
 assert.equal((await call(base,a,png,'image/svg+xml')).status,415);
 assert.equal((await call(base,a,new Uint8Array(30))).status,415);
 assert.equal((await call(base,a,new Uint8Array(250*1024+1))).status,413);
 const first=await call(base,a,png);assert.equal(first.status,201);const photo=(await first.json()).id;
 assert.equal((await call(base+'/'+photo,b)).status,404);
 const view=await call(adminBase+'/'+photo,admin);assert.equal(view.status,200);assert.equal(view.headers.get('Cache-Control'),'private, no-store');assert.deepEqual(new Uint8Array(await view.arrayBuffer()),png);
 assert.equal((await call(base,a,png)).status,201);assert.equal((await call(base,a,png)).status,201);assert.equal((await call(base,a,png)).status,409);
 assert.equal(db.prepare('SELECT count(*) AS n FROM sourcing_photos WHERE image_base64 IS NOT NULL').get().n,3);assert.equal(db.prepare('SELECT image_base64 FROM sourcing_photos WHERE id=?').get(photo).image_base64,Buffer.from(png).toString('base64'));assert.equal((await (await call(base,a)).json()).data.length,3);
 db.exec("UPDATE sourcing_requests SET status='closed' WHERE id='r1'");assert.equal((await call(base,a,png)).status,409);
 assert.equal(db.prepare("SELECT count(*) AS n FROM audit_events WHERE entity_type='sourcing_photos'").get().n,3);
}finally{db.close();}});

test('initial sourcing form saves photos and request atomically and permits link/photo-only reference',async()=>{const {db,env}=fixture();try{
 for(const name of ['0006_sourcing_requests.sql','0036_reseller_procurement.sql','0007_sourcing_photos.sql','0008_d1_source_photos.sql'])db.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
 Object.assign(env,{AUTH_ENABLED:'true',REGISTRATION_ENABLED:'true',SOURCING_ENABLED:'true',SOURCE_PHOTOS_ENABLED:'true'});
 const reg=await req(env,'register',{name:'QA',email:'inline-photo@example.test',password:'A test password 123'});assert.equal(reg.status,201);
 const cookie=reg.headers.get('set-cookie').split(';')[0];db.exec("UPDATE auth_credentials SET email_verified_at=CURRENT_TIMESTAMP");
 const base='/api/account/sourcing';
 const call=(path,data)=>worker.default.fetch(new Request(origin+path,{method:data===undefined?'GET':'POST',headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json'},...(data===undefined?{}:{body:JSON.stringify(data)})}),env);
 const photo={media_type:'image/png',image_base64:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aCuoAAAAASUVORK5CYII='};
 const payload={title:'Part',description:'',quantity:1,delivery_area:'Tema',source_preference:'either'};
 assert.equal((await (await call(base)).json()).photos_enabled,true);
 env.SOURCE_PHOTOS_ENABLED='false';assert.equal((await call(base,{...payload,photos:[photo]})).status,503);env.SOURCE_PHOTOS_ENABLED='true';
 assert.equal((await call(base,payload)).status,400);
 assert.equal((await call(base,{...payload,photos:[photo,{...photo,image_base64:'AAAA'}]})).status,400);
 assert.equal(db.prepare('SELECT count(*) AS n FROM sourcing_requests').get().n,0);
 const res=await call(base,{...payload,photos:[photo,photo]});assert.equal(res.status,201);const created=await res.json();assert.equal(created.photo_count,2);
 assert.equal(db.prepare('SELECT count(*) AS n FROM sourcing_photos WHERE request_id=?').get(created.id).n,2);
 const list=await (await call(base+'/'+created.id+'/photos')).json();assert.equal(list.data.length,2);
 assert.equal((await call(base+'/'+created.id+'/photos/'+list.data[0].id)).status,200);
 const link=await call(base,{...payload,reference_url:'https://example.test/item'});assert.equal(link.status,201);
 // Reset only the test rate-limit window to exercise a database failure.
 db.exec("DELETE FROM auth_rate_limits WHERE bucket LIKE 'sourcing:submit:%'");
 db.exec("CREATE TRIGGER reject_test_photo BEFORE INSERT ON sourcing_photos BEGIN SELECT RAISE(ABORT,'test failure'); END");
 assert.equal((await call(base,{...payload,photos:[photo]})).status,503);
 assert.equal(db.prepare('SELECT count(*) AS n FROM sourcing_requests').get().n,2);
 assert.equal(db.prepare('SELECT count(*) AS n FROM sourcing_photos').get().n,2);
 assert.equal(db.prepare("SELECT count(*) AS n FROM audit_events WHERE entity_type IN ('sourcing_requests','sourcing_photos')").get().n,4);
}finally{db.close();}});

test('internal supplier comparison protects commercial evidence and selects only eligible candidates',async()=>{const {db,env}=fixture();try{
 for(const name of ['0006_sourcing_requests.sql','0036_reseller_procurement.sql','0009_sourcing_candidates.sql'])db.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
 Object.assign(env,{AUTH_ENABLED:'true',REGISTRATION_ENABLED:'true',SOURCING_ENABLED:'true'});
 async function account(email){const r=await req(env,'register',{name:'QA',email,password:'A test password 123'});assert.equal(r.status,201);return r.headers.get('set-cookie').split(';')[0];}
 const customer=await account('candidate-customer@example.test'),admin=await account('candidate-admin@example.test');
 db.exec("UPDATE auth_credentials SET email_verified_at=CURRENT_TIMESTAMP");
 const owner=db.prepare("SELECT user_id FROM auth_credentials WHERE email='candidate-customer@example.test'").get().user_id;
 const aid=db.prepare("SELECT user_id FROM auth_credentials WHERE email='candidate-admin@example.test'").get().user_id;
 db.prepare("INSERT INTO user_roles VALUES (?,'admin')").run(aid);
 db.prepare("INSERT INTO sourcing_requests(id,requester_id,title,description,quantity,delivery_area) VALUES ('r1',?,'Part','Dimensions',5,'Tema')").run(owner);
 db.exec("INSERT INTO suppliers(id,name,country_code,verification_status) VALUES ('s1','Verified','GH','verified'),('s2','Pending','CN','pending')");
 const base='/api/admin/sourcing/r1/candidates';
 const call=(path,cookie,data,method='GET',site=origin)=>worker.default.fetch(new Request(origin+path,{method,headers:{Cookie:cookie,Origin:site,'Content-Type':'application/json'},...(data===undefined?{}:{body:JSON.stringify(data)})}),env);
 const option={supplier_id:'s1',product_name:'Model A',dispatch_country:'GH',unit_price_pesewas:12000,minimum_quantity:1,available_quantity:10,delivery_min_days:2,delivery_max_days:4,evidence:'Reviewed quotation ref 123',notes:'Internal commercial information',status:'research'};
 assert.equal((await call(base,'')).status,401);
 assert.equal((await call(base,customer)).status,403);
 assert.equal((await call('/api/account/sourcing/r1/candidates',customer)).status,403);
 assert.equal((await call(base,admin,option,'POST','https://other.test')).status,403);
 assert.equal((await call(base,admin,{...option,status:'selected'},'POST')).status,400);
 assert.equal((await call(base,admin,{...option,supplier_id:'s2',status:'selected',confirm_review:true},'POST')).status,400);
 assert.equal((await call(base,admin,{...option,available_quantity:2,status:'selected',confirm_review:true},'POST')).status,400);
 const a=await call(base,admin,option,'POST');assert.equal(a.status,201);const id=(await a.json()).id;
 assert.equal((await call(base+'/'+id,admin,{...option,status:'selected',confirm_review:true,revision:0},'PATCH')).status,200);
 assert.equal((await call(base+'/'+id,admin,{...option,status:'research',revision:0},'PATCH')).status,409);
 assert.equal((await call(base,admin,{...option,status:'selected',confirm_review:true},'POST')).status,409);
 const list=await (await call(base,admin)).json();assert.equal(list.data.length,1);assert.equal(list.data[0].status,'selected');
 const own=await (await call('/api/account/sourcing/r1',customer)).json();assert.equal(own.data.notes,undefined);assert.equal(own.data.evidence,undefined);
 db.exec("UPDATE suppliers SET verification_status='suspended' WHERE id='s1'");
 assert.equal(db.prepare('SELECT status FROM sourcing_candidates WHERE id=?').get(id).status,'shortlisted');
 db.exec("UPDATE sourcing_requests SET status='closed' WHERE id='r1'");
 assert.equal((await call(base,admin,option,'POST')).status,409);
 assert.equal(db.prepare("SELECT count(*) AS n FROM audit_events WHERE entity_type='sourcing_candidates'").get().n,3);
 assert.equal(db.prepare('SELECT count(*) AS n FROM orders').get().n,0);
}finally{db.close();}});

test('TrueCost computes authoritative totals, checks access and invalidates changed cost basis',async()=>{const {db,env}=fixture();try{
 for(const name of ['0006_sourcing_requests.sql','0036_reseller_procurement.sql','0009_sourcing_candidates.sql','0010_truecost.sql'])db.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));
 Object.assign(env,{AUTH_ENABLED:'true',REGISTRATION_ENABLED:'true',SOURCING_ENABLED:'true'});
 async function account(email){const r=await req(env,'register',{name:'QA',email,password:'A test password 123'});assert.equal(r.status,201);return r.headers.get('set-cookie').split(';')[0];}
 const customer=await account('cost-customer@example.test'),admin=await account('cost-admin@example.test');
 db.exec("UPDATE auth_credentials SET email_verified_at=CURRENT_TIMESTAMP");
 const owner=db.prepare("SELECT user_id FROM auth_credentials WHERE email='cost-customer@example.test'").get().user_id;
 const aid=db.prepare("SELECT user_id FROM auth_credentials WHERE email='cost-admin@example.test'").get().user_id;
 db.prepare("INSERT INTO user_roles VALUES (?,'admin')").run(aid);
 db.prepare("INSERT INTO sourcing_requests(id,requester_id,title,description,quantity,delivery_area,budget_pesewas) VALUES ('r1',?,'Part','Dimensions',5,'Tema',100000)").run(owner);
 db.exec("INSERT INTO suppliers(id,name,country_code,verification_status) VALUES ('s1','Verified','GH','verified')");
 db.prepare("INSERT INTO sourcing_candidates(id,request_id,supplier_id,product_name,dispatch_country,unit_price_pesewas,minimum_quantity,actor_id) VALUES ('c1','r1','s1','Model','GH',10000,1,?)").run(aid);
 const base='/api/admin/sourcing/r1/candidates/c1/truecost';
 const call=(cookie,data,site=origin,path=base)=>worker.default.fetch(new Request(origin+path,{method:data===undefined?'GET':'POST',headers:{Cookie:cookie,Origin:site,'Content-Type':'application/json'},...(data===undefined?{}:{body:JSON.stringify(data)})}),env);
 const inputs={freight:5000,insurance:1000,duty:2000,import_taxes:3000,handling:1000,local_delivery:2000,other_cost:1000,service_fee:2000,customer_tax:3000,markup_bps:1000,basis:'Documented test charges'};
 const payload={inputs,candidate_revision:0,request_revision:0,revision:null,totals:{selling_pesewas:1}};
 assert.equal((await call('')).status,401);
 assert.equal((await call(customer)).status,403);
 assert.equal((await call(admin,payload,'https://other.test')).status,403);
 assert.equal((await call(admin,{...payload,inputs:{...inputs,freight:-1}})).status,400);
 assert.equal((await call(admin,{...payload,inputs:{...inputs,basis:''}})).status,400);
 assert.equal((await call(admin)).status,200);
 const created=await call(admin,payload);assert.equal(created.status,201);const result=await created.json();
 assert.deepEqual(result.totals,{goods_pesewas:50000,landed_pesewas:65000,profit_pesewas:6500,service_fee_pesewas:2000,before_tax_pesewas:73500,customer_tax_pesewas:3000,selling_pesewas:76500,landed_unit_pesewas:13000,selling_unit_pesewas:15300});
 assert.equal((await call(admin,payload)).status,409);
 db.exec("UPDATE sourcing_candidates SET unit_price_pesewas=11000,revision=1 WHERE id='c1'");
 const stale=await (await call(admin)).json();assert.equal(stale.estimate.stale,true);
 assert.equal((await call(admin,{...payload,revision:0})).status,409);
 const updated=await call(admin,{...payload,candidate_revision:1,revision:0});assert.equal(updated.status,200);
 assert.equal((await (await call(admin)).json()).estimate.stale,false);
 db.exec("UPDATE sourcing_requests SET status='closed',revision=1 WHERE id='r1'");
 assert.equal((await call(admin,{...payload,candidate_revision:1,request_revision:1,revision:1})).status,409);
 assert.equal(db.prepare("SELECT count(*) AS n FROM audit_events WHERE entity_type='sourcing_cost_estimates'").get().n,2);
 assert.equal(db.prepare('SELECT count(*) AS n FROM orders').get().n,0);
}finally{db.close();}});

test('product imports are private, deduplicated, reviewed and transferred only as drafts',async()=>{const {db,env}=fixture();try{
 
 Object.assign(env,{AUTH_ENABLED:'true',REGISTRATION_ENABLED:'true'});
 async function account(email){const r=await req(env,'register',{name:'QA',email,password:'A test password 123'});assert.equal(r.status,201);return r.headers.get('set-cookie').split(';')[0];}
 const customer=await account('import-customer@example.test'),admin=await account('import-admin@example.test');
 db.exec("UPDATE auth_credentials SET email_verified_at=CURRENT_TIMESTAMP");
 const aid=db.prepare("SELECT user_id FROM auth_credentials WHERE email='import-admin@example.test'").get().user_id;
 db.prepare("INSERT INTO user_roles VALUES (?,'admin')").run(aid);
 db.exec("INSERT INTO categories(id,slug,name,active) VALUES ('cat','gadgets','Gadgets',1); INSERT INTO suppliers(id,name,country_code,verification_status) VALUES ('s1','Test supplier','CN','pending')");
 const base='/api/admin/product-imports';
 const call=(path,cookie,data,method='GET',site=origin)=>worker.default.fetch(new Request(origin+path,{method,headers:{Cookie:cookie,Origin:site,'Content-Type':'application/json'},...(data===undefined?{}:{body:JSON.stringify(data)})}),env);
 const payload={provider:'other',external_id:'test-123',source_url:'https://www.cjdropshipping.com/product/test',title:'Test product',description:'Test description',source_currency:'USD',source_price_minor:850};
 assert.equal((await call(base,'')).status,401);
 assert.equal((await call(base,customer)).status,403);
 assert.equal((await call(base,admin,payload,'POST','https://other.test')).status,403);
 assert.equal((await call(base,admin,{...payload,provider:'cj',source_url:'https://cjdropshipping.com.evil.test/item'},'POST')).status,400);
 assert.equal((await call(base,admin,{...payload,source_price_minor:8.5},'POST')).status,400);
 const created=await call(base,admin,payload,'POST');assert.equal(created.status,201);const id=(await created.json()).id;
 assert.equal((await call(base,admin,payload,'POST')).status,409);
 assert.equal((await call(base+'/'+id+'/transfer',admin,{revision:0},'POST')).status,400);
 assert.equal((await call(base+'/'+id,admin,{...payload,status:'reviewed',revision:0},'PATCH')).status,400);
 const reviewed={...payload,status:'reviewed',category_id:'cat',supplier_id:'s1',review_notes:'Test review',confirm_review:true,revision:0};
 assert.equal((await call(base+'/'+id,admin,reviewed,'PATCH')).status,200);
 assert.equal((await call(base+'/'+id,admin,reviewed,'PATCH')).status,409);
 const transfer=await call(base+'/'+id+'/transfer',admin,{revision:1},'POST');assert.equal(transfer.status,201);const productId=(await transfer.json()).product_id;
 assert.equal(db.prepare('SELECT status FROM products WHERE id=?').get(productId).status,'draft');
 assert.equal((await call(base+'/'+id+'/transfer',admin,{revision:2},'POST')).status,409);
 assert.equal(db.prepare('SELECT count(*) AS n FROM products').get().n,1);
 assert.equal(db.prepare('SELECT count(*) AS n FROM supplier_offers').get().n,0);
 assert.equal((await (await call('/api/products','')).json()).data.length,0);
 assert.equal((await (await call(base+'?q=test-123',admin)).json()).data[0].status,'catalogue_draft');
 assert.equal(db.prepare("SELECT count(*) AS n FROM audit_events WHERE entity_type='product_imports'").get().n,3);
}finally{db.close();}});

test('CJ connection restricts access and caches encrypted credentials without exposing tokens',async()=>{const {db,env}=fixture();try{
 db.exec(readFileSync(new URL('../migrations/0012_cj_connection.sql',import.meta.url),'utf8'));
 const {cjConnection}= (await import('../.test-build/worker/cj-connection.js')).default;
 Object.assign(env,{AUTH_ENABLED:'true',REGISTRATION_ENABLED:'true'});
 async function account(email){const r=await req(env,'register',{name:'QA',email,password:'A test password 123'});assert.equal(r.status,201);return r.headers.get('set-cookie').split(';')[0];}
 const customer=await account('cj-customer@example.test'),admin=await account('cj-admin@example.test');
 db.exec("UPDATE auth_credentials SET email_verified_at=CURRENT_TIMESTAMP");
 const aid=db.prepare("SELECT user_id FROM auth_credentials WHERE email='cj-admin@example.test'").get().user_id;
 db.prepare("INSERT INTO user_roles VALUES (?,'admin')").run(aid);
 const path='/api/admin/cj-connection';
 const call=(cookie,method='GET')=>worker.default.fetch(new Request(origin+path,{method,headers:{Cookie:cookie,Origin:origin}}),env);
 assert.equal((await call('')).status,401);
 assert.equal((await call(customer)).status,403);
 assert.equal((await (await call(admin)).json()).connection,'disabled');
 Object.assign(env,{CJ_ENABLED:'true',CJ_API_KEY:'mock-api-key',CJ_TOKEN_ENCRYPTION_KEY:'ab'.repeat(32)});
 assert.equal((await (await call(admin)).json()).connection,'test_required');
 let calls=[];
 const expiry=new Date(Date.now()+86400000).toISOString();
 const mock=async(url,init)=>{assert.equal(init.redirect,'manual');calls.push(String(url));if(String(url).endsWith('/getAccessToken')){assert.equal(JSON.parse(init.body).apiKey,'mock-api-key');return Response.json({code:200,result:true,data:{accessToken:'mock-access-secret',refreshToken:'mock-refresh-secret',accessTokenExpiryDate:expiry,refreshTokenExpiryDate:expiry}});}assert.ok(String(url).endsWith('/setting/get'));assert.equal(init.headers['CJ-Access-Token'],'mock-access-secret');return Response.json({code:200,result:true,data:{root:'GENERAL',isSandbox:false}});};
 const testRequest=()=>new Request(origin+path,{method:'POST',headers:{Origin:origin}});
 assert.equal((await cjConnection(new Request(origin+path,{method:'POST',headers:{Origin:'https://other.test'}}),env.DB,env,aid,mock)).status,403);
 const result=await cjConnection(testRequest(),env.DB,env,aid,mock);assert.equal(result.status,200);const response=await result.text();assert.equal(JSON.parse(response).connection,'connected');assert.ok(!response.includes('mock-access-secret')&&!response.includes('mock-refresh-secret')&&!response.includes('mock-api-key'));
 const cache=db.prepare('SELECT * FROM cj_connection').get();assert.ok(cache.encrypted_tokens);assert.ok(!cache.encrypted_tokens.includes('mock-access-secret'));assert.equal(calls.length,2);
 assert.equal((await cjConnection(testRequest(),env.DB,env,aid,mock)).status,429);
 db.exec('UPDATE cj_connection SET retry_after=0');
 const again=await cjConnection(testRequest(),env.DB,env,aid,mock);assert.equal(again.status,200);assert.equal(calls.length,3);
 assert.equal((await (await call(admin)).json()).connection,'connected');
 env.CJ_API_KEY='rotated-mock-key';assert.equal((await (await call(admin)).json()).connection,'test_required');
 db.exec('UPDATE cj_connection SET retry_after=0');
 let redirectCalls=0;
 const redirectMock=async(url,init)=>{redirectCalls++;assert.equal(init.redirect,'manual');return new Response(null,{status:307,headers:{Location:'https://other.test/credentials'}});};
 const redirected=await cjConnection(testRequest(),env.DB,env,aid,redirectMock);assert.equal(redirected.status,502);assert.match((await redirected.json()).error,/redirect; credentials were not forwarded/);assert.equal(redirectCalls,1);
}finally{db.close();}});

test('CJ product normalization preserves ranges and authenticated transport reuses tokens',async()=>{const {db,env}=fixture();try{
 db.exec(readFileSync(new URL('../migrations/0012_cj_connection.sql',import.meta.url),'utf8'));
 const {normalizeCJ,normalizeCJPage}=(await import('../.test-build/worker/cj-products.js')).default;
 const {cjProductCall}=(await import('../.test-build/worker/cj-connection.js')).default;
 const item={id:'123',nameEn:'Test item',sku:'CJ123',bigImage:'https://cf.cjdropshipping.com/test.jpg',sellPrice:'2.50-4.00'};
 const normalized=normalizeCJ(item);assert.equal(normalized.source_price_minor,null);assert.equal(normalized.source_price_display,'2.50-4.00');assert.equal(normalizeCJ({...item,sellPrice:'2.50'}).source_price_minor,250);
 assert.equal(normalizeCJ({...item,bigImage:'https://evil.test/test.jpg'}).source_image_url,null);
 assert.equal(normalizeCJPage({content:[{productList:[item]}],totalPages:2,totalRecords:21},1).has_more,true);
 assert.equal(normalizeCJ({pid:'123',productNameEn:'Test',sellPrice:2.5},true).source_price_minor,250);
 Object.assign(env,{CJ_ENABLED:'true',CJ_API_KEY:'test-key',CJ_TOKEN_ENCRYPTION_KEY:'cd'.repeat(32)});
 const calls=[];const expiry=new Date(Date.now()+86400000).toISOString();
 const mock=async(url,init)=>{calls.push(String(url));assert.equal(init.redirect,'manual');if(String(url).endsWith('/getAccessToken'))return Response.json({code:200,result:true,data:{accessToken:'access',refreshToken:'refresh',accessTokenExpiryDate:expiry,refreshTokenExpiryDate:expiry}});assert.equal(init.headers['CJ-Access-Token'],'access');return Response.json({code:200,result:true,data:{content:[{productList:[item]}]}});};
 await cjProductCall(env.DB,env,'/product/listV2',new URLSearchParams({keyWord:'test & item',page:'1',size:'20'}),mock);assert.equal(calls.length,2);assert.match(calls[1],/keyWord=test\+%26\+item/);
 db.exec('UPDATE cj_connection SET retry_after=0');
 await cjProductCall(env.DB,env,'/product/listV2',new URLSearchParams({keyWord:'test'}),mock);assert.equal(calls.length,3);
 const cache=db.prepare('SELECT encrypted_tokens FROM cj_connection').get();assert.ok(cache.encrypted_tokens&&!cache.encrypted_tokens.includes('refresh'));
}finally{db.close();}});

test('CJ enrichment preserves variant identity and maps only supported variants to inactive catalogue drafts',async()=>{const {db,env}=fixture();try{

 const {normalizeCJDetails}=(await import('../.test-build/worker/cj-details.js')).default;
 const raw={pid:'P1',productNameEn:'Test product',productSku:'SKU1',description:'<p>Useful item</p><script>bad()</script>',productImageSet:['https://cf.cjdropshipping.com/test.jpg','https://evil.test/test.jpg'],productWeight:100,productUnit:'pcs',categoryName:'Test category',variants:[{vid:'V1',pid:'P1',variantSku:'SKU-V1',variantKey:'Red-L',variantSellPrice:2.345,variantWeight:123.5,variantLength:20,variantWidth:30,variantHeight:40},{vid:'V2',pid:'P1',variantKey:'Set',combineNum:2}]};
 const snap=normalizeCJDetails(raw);assert.equal(snap.description,'Useful item');assert.equal(snap.images.length,1);assert.equal(snap.variants[0].price_usd,'2.345');assert.equal(snap.variants[0].weight_g,123.5);assert.equal(snap.variants[1].combined,true);
 assert.throws(()=>normalizeCJDetails({...raw,variants:[raw.variants[0],raw.variants[0]]}),/duplicate/);
 Object.assign(env,{AUTH_ENABLED:'true',REGISTRATION_ENABLED:'true'});
 const a=await req(env,'register',{name:'QA',email:'enrich-admin@example.test',password:'A test password 123'});assert.equal(a.status,201);const cookie=a.headers.get('set-cookie').split(';')[0];
 db.exec("UPDATE auth_credentials SET email_verified_at=CURRENT_TIMESTAMP");
 const aid=db.prepare("SELECT user_id FROM auth_credentials WHERE email='enrich-admin@example.test'").get().user_id;
 db.prepare("INSERT INTO user_roles VALUES (?,'admin')").run(aid);
 db.exec("INSERT INTO categories(id,slug,name,active) VALUES ('cat','test','Test',1);INSERT INTO suppliers(id,name,country_code,verification_status) VALUES ('s1','CJ','CN','pending')");
 db.prepare("INSERT INTO product_imports(id,provider,external_id,source_url,title,description,source_currency,category_id,supplier_id,status,actor_id) VALUES ('i1','cj','P1','https://www.cjdropshipping.com/product/P1.html','Reviewed title','Reviewed description','USD','cat','s1','reviewed',?)").run(aid);
 const base='/api/admin/product-imports/i1';
 const call=(path,method='GET',payload)=>worker.default.fetch(new Request(origin+path,{method,headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json'},...(payload===undefined?{}:{body:JSON.stringify(payload)})}),env);
 assert.equal((await call(base+'/transfer','POST',{revision:0})).status,400);
 db.prepare('INSERT INTO cj_import_details(import_id,snapshot_json,actor_id) VALUES (?,?,?)').run('i1',JSON.stringify(snap),aid);
 assert.equal((await (await call(base+'/cj-details')).json()).data.variants.length,2);
 const transferred=await call(base+'/transfer','POST',{revision:0});assert.equal(transferred.status,201);const product=(await transferred.json()).product_id;
 assert.equal(db.prepare('SELECT description FROM products WHERE id=?').get(product).description,'Reviewed description');
 assert.equal(db.prepare('SELECT count(*) AS n FROM product_variants WHERE product_id=? AND active=0').get(product).n,1);
 assert.equal(db.prepare('SELECT external_variant_id FROM import_variant_mappings WHERE import_id=?').get('i1').external_variant_id,'V1');
 assert.equal(db.prepare('SELECT count(*) AS n FROM product_images WHERE product_id=?').get(product).n,1);
 assert.equal(db.prepare('SELECT count(*) AS n FROM supplier_offers').get().n,0);
 assert.equal((await call(base+'/cj-details','POST',{revision:1})).status,409);
 const pub=base+'/publication', publicPath='/api/products/import-'+product;
 const approve={action:'publish',confirm:true,dispatch_country:'CN',fx_revision:0,snapshot_revision:0};
 assert.equal((await call(pub,'POST',approve)).status,409);
 db.exec("UPDATE suppliers SET verification_status='verified' WHERE id='s1'");
 db.prepare("INSERT INTO catalogue_fx(id,rate_decimal,basis,effective_date,actor_id) VALUES (1,'12.50','test','2026-01-01',?)").run(aid);
 db.prepare("INSERT INTO cj_variant_pricing(import_id,external_variant_id,snapshot_revision,fx_revision,usd_price,fx_rate,inputs_json,totals_json,actor_id) VALUES ('i1','V1',0,0,'2.345','12.50','{}',?,?)").run(JSON.stringify({selling_pesewas:5000}),aid);
 assert.equal((await (await call(pub)).json()).ready,true);
 const prepared=(await (await call('/api/admin/product-imports')).json()).data.find(x=>x.id==='i1');assert.equal(prepared.variant_count,1);assert.equal(prepared.image_count,1);assert.equal(prepared.priced_count,1);assert.equal(prepared.supplier_verification_status,'verified');
 assert.equal((await call(pub,'POST',approve)).status,200);
 const visible=await call(publicPath);assert.equal(visible.status,200);const payload=(await visible.json()).data;assert.equal(payload.offers[0].price_pesewas,5000);assert.equal(payload.offers[0].stock_status,'unknown');assert.equal(payload.images.length,1);
 db.exec("UPDATE catalogue_fx SET revision=revision+1");
 const stale=(await (await call('/api/admin/product-imports')).json()).data.find(x=>x.id==='i1');assert.equal(stale.priced_count,0);assert.equal(stale.publication_approved,0);
 assert.equal((await call(publicPath)).status,404);
 assert.equal((await call(pub,'POST',{action:'unpublish'})).status,200);
 assert.equal((await call(publicPath)).status,404);
}finally{db.close();}});

test('verified customer saves, reloads and edits a private shipping address',async()=>{const {db,env}=fixture();env.AUTH_ENABLED='true';env.REGISTRATION_ENABLED='true';try{
 const registration=await req(env,'register',{name:'Address Test',email:'address@example.test',password:'A test password 123'});assert.equal(registration.status,201);const cookie=registration.headers.get('set-cookie').split(';')[0];
 const call=(data)=>worker.default.fetch(new Request(origin+'/api/account/addresses',{method:data===undefined?'GET':'POST',headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json'},...(data===undefined?{}:{body:JSON.stringify(data)})}),env);
 assert.equal((await call()).status,403);db.exec('UPDATE auth_credentials SET email_verified_at=CURRENT_TIMESTAMP');
 const data={action:'save',id:null,revision:null,label:'Home',recipient:'Address Test',phone:'233 24 123 4567',region:'Greater Accra',locality:'Tema',address:'Community 25',digital_address:' '};
 const saved=await call(data);assert.equal(saved.status,200);const {id}=await saved.json();assert.ok(id);
 const list=await (await call()).json();assert.equal(list.data.length,1);assert.equal(list.data[0].id,id);assert.equal(list.data[0].phone,'+233241234567');assert.equal(list.data[0].digital_address,'');
 const updated=await call({...data,id,revision:list.data[0].revision,label:'Work'});assert.equal(updated.status,200);assert.equal((await (await call()).json()).data[0].label,'Work');
 assert.equal((await call({...data,id,revision:1})).status,409);
 }finally{db.close();}});
