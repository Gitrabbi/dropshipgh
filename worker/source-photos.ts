import {rate,type AuthDB} from './auth';
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export const MAX_SOURCE_PHOTO_BYTES=250*1024;
const max=MAX_SOURCE_PHOTO_BYTES;
// Base64 uses the existing string-only D1 adapter. Encode in small chunks to avoid argument limits.
function encode(bytes:Uint8Array){let raw='';for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(raw);}
function decode(value:string){return Uint8Array.from(atob(value),c=>c.charCodeAt(0));}
export function detect(b:Uint8Array){if(b.length>=4&&b[0]===255&&b[1]===216&&b[2]===255&&b[b.length-2]===255&&b[b.length-1]===217)return 'image/jpeg';if(b.length>=24&&[137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v))return 'image/png';if(b.length>=16&&String.fromCharCode(...b.slice(0,4))==='RIFF'&&String.fromCharCode(...b.slice(8,12))==='WEBP')return 'image/webp';return null;}
async function read(req:Request){const reader=req.body?.getReader();if(!reader)return null;const chunks:Uint8Array[]=[];let n=0;try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>max){await reader.cancel();return null;}chunks.push(value);}const bytes=new Uint8Array(n);let i=0;for(const chunk of chunks){bytes.set(chunk,i);i+=chunk.length;}return bytes;}catch{return null;}}
export async function sourcePhotos(req:Request,db:AuthDB,path:string,actor:string,admin:boolean,enabled:boolean){
 if(!enabled)return json({error:'Reference photos are not enabled yet'},503);
 const m=path.match(/^\/api\/(account|admin)\/sourcing\/([a-zA-Z0-9_-]{1,100})\/photos(?:\/([a-zA-Z0-9_-]{1,100}))?$/);
 if(!m)return json({error:'Not found'},404);
 const [,scope,id,photo]=m,isAdmin=scope==='admin';
 if(isAdmin&&!admin)return json({error:'Forbidden'},403);
 const parent=await db.prepare('SELECT status FROM sourcing_requests WHERE id=?'+(isAdmin?'':' AND requester_id=?')).bind(...(isAdmin?[id]:[id,actor])).first<{status:string}>();
 if(!parent)return json({error:'Not found'},404);
 if(req.method==='GET'){
 if(!photo){const rows=await db.prepare('SELECT id,media_type,size_bytes,created_at FROM sourcing_photos WHERE request_id=? ORDER BY slot').bind(id).all();return json({data:rows.results});}
 const row=await db.prepare('SELECT image_base64,media_type,size_bytes FROM sourcing_photos WHERE request_id=? AND id=?').bind(id,photo).first<{image_base64:string|null;media_type:string;size_bytes:number}>();
 if(!row)return json({error:'Not found'},404);
 if(!row.image_base64)return json({error:'Legacy photo unavailable in D1 storage'},404);
 const image=decode(row.image_base64);if(image.length!==row.size_bytes||detect(image)!==row.media_type)return json({error:'Photo unavailable'},404);
 return new Response(image,{headers:{'Content-Type':row.media_type,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox",'Cross-Origin-Resource-Policy':'same-origin','Referrer-Policy':'no-referrer'}});
 }
 if(req.method!=='POST'||photo||isAdmin)return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Request origin not allowed'},403);
 if(['closed','cancelled'].includes(parent.status))return json({error:'Request is closed'},409);
 if(!await rate(db,'sourcing:photos:'+actor,12))return json({error:'Upload limit reached. Try again later.'},429);
 const type=req.headers.get('Content-Type')||'';
 if(!['image/jpeg','image/png','image/webp'].includes(type))return json({error:'Use JPEG, PNG or WebP'},415);
 if(Number(req.headers.get('Content-Length')||0)>max)return json({error:'Maximum photo size is 250 KB'},413);
 const bytes=await read(req);if(!bytes)return json({error:'Photo exceeds 250 KB or could not be read'},413);
 if(detect(bytes)!==type)return json({error:'Invalid image signature'},415);
 const rows=await db.prepare('SELECT slot FROM sourcing_photos WHERE request_id=?').bind(id).all<{slot:number}>();
 const slot=[1,2,3].find(s=>!rows.results.some(r=>r.slot===s));if(!slot)return json({error:'Maximum three photos per request'},409);
 const key=crypto.randomUUID(),objectKey='sourcing/'+id+'/'+key;
 try{
 const inserted=await db.prepare("INSERT INTO sourcing_photos(id,request_id,uploader_id,slot,object_key,media_type,size_bytes,image_base64) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM sourcing_requests WHERE id=? AND requester_id=? AND status NOT IN ('closed','cancelled')) RETURNING id").bind(key,id,actor,slot,objectKey,type,bytes.byteLength,encode(bytes),id,actor).first();
 if(!inserted)return json({error:'Request is closed'},409);
 }catch{console.warn('SOURCE_PHOTO_WRITE_FAILED');return json({error:'Photo could not be attached; refresh and retry'},409);}
 return json({id:key,media_type:type,size_bytes:bytes.byteLength},201);
}

export function validateInlinePhoto(value:unknown):{media_type:string;size_bytes:number;image_base64:string}|null{
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const p=value as Record<string,unknown>,encoded=p.image_base64,type=p.media_type;
 if(typeof encoded!=='string'||typeof type!=='string'||!encoded.length||encoded.length>4*Math.ceil(max/3)||encoded.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))return null;
 try{const bytes=decode(encoded);if(!bytes.length||bytes.length>max||detect(bytes)!==type||encode(bytes)!==encoded)return null;return {media_type:type,size_bytes:bytes.length,image_base64:encoded};}catch{return null;}
}
