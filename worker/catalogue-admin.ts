import type {AuthDB,AuthStatement} from './auth';
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const field=(v:unknown,max:number)=>typeof v==='string'&&v.trim().length<=max?v.trim():null;
const slugOk=(v:string|null):v is string=>!!v&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v);
async function payload(request:Request){if(!request.headers.get('Content-Type')?.startsWith('application/json'))return null;const reader=request.body?.getReader();if(!reader)return null;let n=0,s='';const decoder=new TextDecoder();try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>16384){await reader.cancel();return null;}s+=decoder.decode(value,{stream:true});}const d=JSON.parse(s+decoder.decode());return d&&typeof d==='object'&&!Array.isArray(d)?d:null;}catch{return null;}}
export async function manageCatalogue(request:Request,db:AuthDB,path:string,actor:string):Promise<Response>{
 const match=path.match(/^\/api\/admin\/(products|categories|variants|specifications)(?:\/([a-zA-Z0-9_-]{1,100}))?$/);
 if(!match)return json({error:'Not found'},404);
 const [,kind,id]=match;
 if(request.method==='GET'){
 if(!id)return json({error:'Not found'},404);
 if(kind==='products'){const product=await db.prepare('SELECT * FROM products WHERE id=?').bind(id).first();if(!product)return json({error:'Not found'},404);const variants=await db.prepare('SELECT * FROM product_variants WHERE product_id=? ORDER BY sku LIMIT 200').bind(id).all();const specs=await db.prepare('SELECT name,value FROM product_specifications WHERE product_id=? ORDER BY name LIMIT 200').bind(id).all();return json({data:product,variants:variants.results,specifications:specs.results});}
 if(kind==='categories'){const data=await db.prepare('SELECT * FROM categories WHERE id=?').bind(id).first();return data?json({data}):json({error:'Not found'},404);}
 return json({error:'Not found'},404);
 }
 if(request.method!=='POST'&&request.method!=='PATCH')return json({error:'Method not allowed'},405);
 if(request.headers.get('Origin')!==new URL(request.url).origin)return json({error:'Request origin not allowed'},403);
 const d=await payload(request);if(!d)return json({error:'Invalid request'},400);
 const create=request.method==='POST',key=id||crypto.randomUUID();
 if(kind!=='specifications'&&create===!!id)return json({error:'Invalid resource path'},400);
 let stmt:AuthStatement,entity=kind,action=create?'create':'update',auditKey=key;
 if(kind==='categories'){
 const name=field(d.name,120),slug=field(d.slug,120),description=field(d.description??'',2000),parent=d.parent_id===null||d.parent_id===''||d.parent_id===undefined?null:field(d.parent_id,100);
 if(!name||!slugOk(slug)||description===null||typeof d.active!=='boolean'||(d.parent_id&& !parent))return json({error:'Invalid category fields'},400);
 if(!create&&!await db.prepare('SELECT id FROM categories WHERE id=?').bind(key).first())return json({error:'Not found'},404);
 if(parent){const p=await db.prepare('WITH RECURSIVE ancestors(id,parent_id) AS (SELECT id,parent_id FROM categories WHERE id=? UNION SELECT c.id,c.parent_id FROM categories c JOIN ancestors a ON c.id=a.parent_id) SELECT id FROM ancestors').bind(parent).all<{id:string}>();if(!p.results.length||p.results.some(x=>x.id===key))return json({error:'Invalid parent or category cycle'},400);}
 stmt=create?db.prepare('INSERT INTO categories(id,name,slug,description,parent_id,active) VALUES (?,?,?,?,?,?)').bind(key,name,slug,description,parent,+d.active):db.prepare('UPDATE categories SET name=?,slug=?,description=?,parent_id=?,active=? WHERE id=?').bind(name,slug,description,parent,+d.active,key);
 }else if(kind==='products'){
 const name=field(d.name,120),slug=field(d.slug,120),description=field(d.description??'',5000),category=field(d.category_id,100),status=d.status;
 if(!name||!slugOk(slug)||description===null||!category||!['draft','active','archived'].includes(status))return json({error:'Invalid product fields'},400);
 if(!await db.prepare('SELECT id FROM categories WHERE id=?').bind(category).first())return json({error:'Category not found'},400);
 if(!create&&!await db.prepare('SELECT id FROM products WHERE id=?').bind(key).first())return json({error:'Not found'},404);
 stmt=create?db.prepare('INSERT INTO products(id,category_id,slug,name,description,status) VALUES (?,?,?,?,?,?)').bind(key,category,slug,name,description,status):db.prepare('UPDATE products SET category_id=?,slug=?,name=?,description=?,status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(category,slug,name,description,status,key);
 }else if(kind==='variants'){
 const product=field(d.product_id,100),sku=field(d.sku,100),label=field(d.label,120),options=d.options??{};
 if(!product||!sku||!label||typeof d.active!=='boolean'||!options||typeof options!=='object'||Array.isArray(options)||JSON.stringify(options).length>4000||Object.values(options).some(v=>typeof v!=='string'))return json({error:'Invalid variant fields'},400);
 if(!await db.prepare('SELECT id FROM products WHERE id=?').bind(product).first())return json({error:'Product not found'},400);
 if(!create&&!await db.prepare('SELECT id FROM product_variants WHERE id=? AND product_id=?').bind(key,product).first())return json({error:'Not found'},404);
 stmt=create?db.prepare('INSERT INTO product_variants(id,product_id,sku,label,options_json,active) VALUES (?,?,?,?,?,?)').bind(key,product,sku,label,JSON.stringify(options),+d.active):db.prepare('UPDATE product_variants SET sku=?,label=?,options_json=?,active=? WHERE id=? AND product_id=?').bind(sku,label,JSON.stringify(options),+d.active,key,product);
 }else{
 const name=field(d.name,100),value=field(d.value,500);
 if(!id||!name||!value||request.method!=='POST')return json({error:'Invalid specification'},400);
 if(!await db.prepare('SELECT id FROM products WHERE id=?').bind(id).first())return json({error:'Product not found'},404);
 stmt=db.prepare('INSERT INTO product_specifications(product_id,name,value) VALUES (?,?,?) ON CONFLICT(product_id,name) DO UPDATE SET value=excluded.value').bind(id,name,value);auditKey=id;action='upsert';
 }
 try{await db.batch([stmt,db.prepare('INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) VALUES (?,?,?,?,?)').bind(crypto.randomUUID(),actor,action,entity,auditKey)]);}catch{return json({error:'Unable to save record; check unique slug or SKU and related records'},409);}
 return json({id:auditKey,ok:true},create?201:200);
}
