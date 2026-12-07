import type {AuthDB} from './auth';
export type CJConfig={CJ_API_KEY?:string;CJ_TOKEN_ENCRYPTION_KEY?:string;CJ_ENABLED?:string};
type Cache={encrypted_tokens:string|null;key_fingerprint:string|null;access_expires_at:number|null;refresh_expires_at:number|null;checked_at:number|null;sandbox:number|null;lease_id:string|null;lease_until:number;retry_after:number;last_error:string|null};
type Tokens={access:string;refresh:string;accessExpiry:number;refreshExpiry:number};
const base='https://developers.cjdropshipping.com/api2.0/v1';
const now=()=>Math.floor(Date.now()/1000);
const encoder=new TextEncoder(),decoder=new TextDecoder();
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const hex=(b:Uint8Array)=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
const bytes=(s:string)=>Uint8Array.from(s.match(/../g)||[],v=>parseInt(v,16));
const b64=(b:Uint8Array)=>btoa(String.fromCharCode(...b));
const unb64=(s:string)=>Uint8Array.from(atob(s),v=>v.charCodeAt(0));
const valid=(c:CJConfig)=>c.CJ_ENABLED==='true'&&typeof c.CJ_API_KEY==='string'&&c.CJ_API_KEY.trim().length>0&&c.CJ_API_KEY.trim().length<=200&&/^[a-fA-F0-9]{64}$/.test(c.CJ_TOKEN_ENCRYPTION_KEY||'');
async function fingerprint(c:CJConfig){return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(c.CJ_API_KEY!.trim()+'\n'+c.CJ_TOKEN_ENCRYPTION_KEY!.toLowerCase()))));}
async function encryptionKey(c:CJConfig){return crypto.subtle.importKey('raw',bytes(c.CJ_TOKEN_ENCRYPTION_KEY!),{name:'AES-GCM'},false,['encrypt','decrypt']);}
async function seal(c:CJConfig,t:Tokens){const iv=crypto.getRandomValues(new Uint8Array(12));const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv},await encryptionKey(c),encoder.encode(JSON.stringify(t)));return b64(iv)+'.'+b64(new Uint8Array(encrypted));}
async function unseal(c:CJConfig,s:string):Promise<Tokens>{const [iv,data]=s.split('.');return JSON.parse(decoder.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(iv)},await encryptionKey(c),unb64(data))));}
class CJError extends Error{constructor(public code:number,public status:number,public stage:string='connection',public detail:string='request rejected',public requestId:string='',public retrySeconds:number=0){super('CJ request failed');}}
async function cjCall(path:'/authentication/getAccessToken'|'/authentication/refreshAccessToken'|'/setting/get'|'/product/listV2'|'/product/query'|'/product/stock/getInventoryByPid'|'/logistic/freightCalculate',payload?:Record<string,unknown>,token?:string,fetcher:typeof fetch=(input,init)=>globalThis.fetch(input,init),query?:URLSearchParams){
 const stage=path.endsWith('getAccessToken')?'API key authentication':path.endsWith('refreshAccessToken')?'Token renewal':path.startsWith('/product/')?'Product retrieval':path.startsWith('/logistic/')?'Shipping quotation':'Account settings verification';
 let r:Response;try{r=await fetcher(base+path+(query?'?'+query.toString():''),{method:payload?'POST':'GET',headers:{'Accept':'application/json',...(payload?{'Content-Type':'application/json'}:{}),...(token?{'CJ-Access-Token':token}:{})},...(payload?{body:JSON.stringify(payload)}:{}),redirect:'manual',signal:AbortSignal.timeout(20000)});}catch(e){throw new CJError(0,502,stage,e instanceof Error&&['TimeoutError','AbortError'].includes(e.name)?'network timeout':'network request failed');}
 // Never forward API credentials or tokens to a redirect destination.
 if(r.status>=300&&r.status<400)throw new CJError(0,r.status,stage,'CJ returned a redirect; credentials were not forwarded');
 const retryHeader=r.headers.get('Retry-After');const retrySeconds=retryHeader?Math.max(0,Math.min(86400,/^\d+$/.test(retryHeader)?Number(retryHeader):Math.ceil((Date.parse(retryHeader)-Date.now())/1000)||0)):0;
 let data:any;try{data=await r.json();}catch{throw new CJError(0,r.status,stage,'non-JSON upstream response','',retrySeconds);}
 if(!r.ok||(data?.result!==true&&!(path==='/product/stock/getInventoryByPid'&&data?.success===true))||![0,200].includes(data.code)||!data.data)throw new CJError(Number.isSafeInteger(Number(data?.code))?Number(data.code):0,r.status,stage,'CJ rejected the request',typeof data?.requestId==='string'&&/^[a-fA-F0-9-]{36}$/.test(data.requestId)?data.requestId:'',retrySeconds);
 return data.data;
}
function tokens(d:any):Tokens{
 const accessExpiry=Math.floor(Date.parse(d?.accessTokenExpiryDate)/1000),refreshExpiry=Math.floor(Date.parse(d?.refreshTokenExpiryDate)/1000);
 if(typeof d?.accessToken!=='string'||!d.accessToken.length||d.accessToken.length>4096||typeof d?.refreshToken!=='string'||!d.refreshToken.length||d.refreshToken.length>4096||!Number.isSafeInteger(accessExpiry)||!Number.isSafeInteger(refreshExpiry)||accessExpiry<=now()||refreshExpiry<=now())throw new CJError(0,502,'Token validation','missing token or invalid expiry timestamp');
 return {access:d.accessToken,refresh:d.refreshToken,accessExpiry,refreshExpiry};
}
async function row(db:AuthDB){const r=await db.prepare('SELECT * FROM cj_connection WHERE id=1').first<Cache>();if(!r)throw Error('CJ cache migration missing');return r;}
export async function cjStatus(db:AuthDB,c:CJConfig){
 if(c.CJ_ENABLED!=='true')return {connection:'disabled'};
 if(!valid(c))return {connection:'configuration_required'};
 const r=await row(db),matches=r.key_fingerprint===await fingerprint(c);
 return {connection:matches&&r.checked_at&&r.access_expires_at&&r.access_expires_at>now()&&!r.last_error?'connected':matches&&r.last_error?'test_failed':'test_required',checked_at:matches?r.checked_at:null,access_expires_at:matches?r.access_expires_at:null,refresh_expires_at:matches?r.refresh_expires_at:null,sandbox:matches&&r.sandbox!==null?!!r.sandbox:null,last_error:matches?r.last_error:null};
}
export function safeError(e:unknown){
 if(!(e instanceof CJError))return 'Connection test failed during local processing. Check Worker logs and configuration.';
 let hint=e.detail;
 if(e.status===429||e.code===1600200)hint=e.code===0&&e.detail.startsWith('Another')?e.detail:'CJ rate limit reached. Retry after '+Math.max(1,e.retrySeconds||60)+' seconds.';
 else if(e.code===16900500)hint='CJ API points exhausted. Check your CJ account.';
 else if(e.code===1600014)hint='CJ API access disabled or unauthorized. Check CJ account authorization.';
 else if([1600001,1600004,1600005,1600006,1600008,1601000].includes(e.code))hint='CJ rejected authentication. Check activated API key and account authorization.';
 return e.stage+': '+hint+' (HTTP '+e.status+(e.code?', CJ code '+e.code:'')+').'+(e.requestId?' CJ request ID: '+e.requestId:'');
}
export function cjFailure(e:unknown){const limited=e instanceof CJError&&(e.status===429||e.code===1600200);return {status:limited?429:502,headers:limited?{'Retry-After':String(Math.max(1,e.retrySeconds||60))}:{} as Record<string,string>};}
const sleep=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
async function acquireProductLease(db:AuthDB,lease:string){
 const deadline=Date.now()+8000;
 while(true){const time=now();const acquired=await db.prepare("UPDATE cj_connection SET lease_id=?,lease_until=? WHERE id=1 AND lease_until<=? AND retry_after<=? RETURNING id").bind(lease,time+180,time,time).first();if(acquired)return;
 const state=await row(db);const wait=Math.max(1,state.retry_after-time);
 if(Date.now()+wait*1000>deadline)throw new CJError(0,429,'Product retrieval','Another CJ request is running or cooling down. Retry after '+wait+' seconds.','',wait);
 await sleep(Math.min(1000,Math.max(250,wait*1000)));
 }
}
export async function cjConnection(req:Request,db:AuthDB,c:CJConfig,actor:string,fetcher:typeof fetch=(input,init)=>globalThis.fetch(input,init)):Promise<Response>{
 if(req.method==='GET')return json(await cjStatus(db,c));
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Request origin not allowed'},403);
 if(!valid(c))return json({error:'Enable CJ and configure both Worker secrets first'},503);
 const time=now(),lease=crypto.randomUUID(),fp=await fingerprint(c);
 const acquired=await db.prepare("UPDATE cj_connection SET lease_id=?,lease_until=?,retry_after=? WHERE id=1 AND lease_until<=? AND retry_after<=? RETURNING id").bind(lease,time+180,time+15,time,time).first();
 if(!acquired)return json({error:'Connection test already running or cooling down. Retry shortly.'},429);
 try{
 const r=await row(db);let t:Tokens|null=null;
 let lastCall=0;
 const paced:typeof fetch=async(input,init)=>{const remaining=1100-(Date.now()-lastCall);if(remaining>0)await new Promise<void>(resolve=>setTimeout(resolve,remaining));lastCall=Date.now();return fetcher(input,init);};
 if(r.key_fingerprint===fp&&r.encrypted_tokens){try{t=await unseal(c,r.encrypted_tokens);}catch{t=null;}}
 async function issue(){return tokens(await cjCall('/authentication/getAccessToken',{apiKey:c.CJ_API_KEY!.trim()},undefined,paced));}
 async function renew(old:Tokens|null){if(old&&old.refreshExpiry>now()+60){try{return tokens(await cjCall('/authentication/refreshAccessToken',{refreshToken:old.refresh},undefined,paced));}catch(e){if(!(e instanceof CJError)||e.code!==1600003)throw e;}}return issue();}
 if(!t||t.accessExpiry<=now()+60)t=await renew(t);
 async function persist(value:Tokens){const changed=await db.prepare('UPDATE cj_connection SET encrypted_tokens=?,key_fingerprint=?,access_expires_at=?,refresh_expires_at=? WHERE id=1 AND lease_id=? RETURNING id').bind(await seal(c,value),fp,value.accessExpiry,value.refreshExpiry,lease).first();if(!changed)throw Error('CJ lease lost');}
 await persist(t);
 let settings:any;try{settings=await cjCall('/setting/get',undefined,t.access,paced);}catch(e){if(!(e instanceof CJError)||e.code!==1600001)throw e;t=await renew(t);await persist(t);settings=await cjCall('/setting/get',undefined,t.access,paced);}
 if(settings?.root==='NO_PERMISSION')throw new CJError(1600014,403,'Account settings verification','account has no permission');
 if(!settings||!['GENERAL','VIP','ADMIN'].includes(settings.root))throw new CJError(0,502,'Account settings verification','unexpected account permission response');
 const sandbox=settings.isSandbox===true||settings.isSandbox===1?1:settings.isSandbox===false||settings.isSandbox===0?0:null;
 await db.batch([db.prepare('UPDATE cj_connection SET checked_at=?,sandbox=?,last_error=NULL,lease_id=NULL,lease_until=0 WHERE id=1 AND lease_id=?').bind(now(),sandbox,lease),db.prepare("INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) VALUES (?,?,'connection_test','integration','cj')").bind(crypto.randomUUID(),actor)]);
 return json(await cjStatus(db,c));
 }catch(e){const message=safeError(e);console.warn('CJ_CONNECTION_FAILURE',message);await db.prepare('UPDATE cj_connection SET last_error=?,encrypted_tokens=CASE WHEN key_fingerprint=? THEN encrypted_tokens ELSE NULL END,access_expires_at=CASE WHEN key_fingerprint=? THEN access_expires_at ELSE NULL END,refresh_expires_at=CASE WHEN key_fingerprint=? THEN refresh_expires_at ELSE NULL END,key_fingerprint=?,checked_at=NULL,sandbox=NULL,lease_id=NULL,lease_until=0,retry_after=? WHERE id=1 AND lease_id=?').bind(message,fp,fp,fp,fp,now()+Math.max(60,e instanceof CJError?e.retrySeconds:0),lease).run();return json({error:message},cjFailure(e).status);}
}

 // Shared product transport: serialized against connection tests, renew before use,
 // and retry authentication once. Never return or expose tokens to the caller.
 export async function cjProductCall(db:AuthDB,c:CJConfig,path:'/product/listV2'|'/product/query'|'/product/stock/getInventoryByPid'|'/logistic/freightCalculate',query:URLSearchParams,fetcher:typeof fetch=(input,init)=>globalThis.fetch(input,init),payload?:Record<string,unknown>){
 if(!valid(c))throw new CJError(0,503,'Product retrieval','CJ configuration required');
 const lease=crypto.randomUUID(),fp=await fingerprint(c);
 await acquireProductLease(db,lease);
 let cooldown=2;
 try{
 const r=await row(db);
 let t:Tokens|null=null;
 if(r.key_fingerprint===fp&&r.encrypted_tokens){try{t=await unseal(c,r.encrypted_tokens);}catch{t=null;}}
 let last=0;
 const paced:typeof fetch=async(input,init)=>{const delay=1100-(Date.now()-last);if(delay>0)await new Promise<void>(resolve=>setTimeout(resolve,delay));last=Date.now();return fetcher(input,init);};
 async function renew(old:Tokens|null){if(old&&old.refreshExpiry>now()+60){try{return tokens(await cjCall('/authentication/refreshAccessToken',{refreshToken:old.refresh},undefined,paced));}catch(e){if(!(e instanceof CJError)||e.code!==1600003)throw e;}}return tokens(await cjCall('/authentication/getAccessToken',{apiKey:c.CJ_API_KEY!.trim()},undefined,paced));}
 async function persist(value:Tokens){const changed=await db.prepare('UPDATE cj_connection SET encrypted_tokens=?,key_fingerprint=?,access_expires_at=?,refresh_expires_at=?,checked_at=CASE WHEN key_fingerprint=? THEN checked_at ELSE NULL END,sandbox=CASE WHEN key_fingerprint=? THEN sandbox ELSE NULL END WHERE id=1 AND lease_id=? RETURNING id').bind(await seal(c,value),fp,value.accessExpiry,value.refreshExpiry,fp,fp,lease).first();if(!changed)throw Error('CJ lease lost');}
 if(!t||t.accessExpiry<=now()+60){t=await renew(t);await persist(t);}
 try{return await cjCall(path,payload,t.access,paced,path==='/logistic/freightCalculate'?undefined:query);}catch(e){if(!(e instanceof CJError))throw e;if(e.status===429||e.code===1600200){if(e.retrySeconds>3)throw e;await sleep(Math.max(2500,e.retrySeconds*1000));return await cjCall(path,payload,t.access,paced,path==='/logistic/freightCalculate'?undefined:query);}if(e.code!==1600001)throw e;t=await renew(t);await persist(t);return await cjCall(path,payload,t.access,paced,path==='/logistic/freightCalculate'?undefined:query);}
 }catch(e){cooldown=e instanceof CJError&&(e.status===429||e.code===1600200||e.code===16900500)?Math.max(60,e.retrySeconds):5;throw e;}
 finally{await db.prepare('UPDATE cj_connection SET lease_id=NULL,lease_until=0,retry_after=? WHERE id=1 AND lease_id=?').bind(now()+cooldown,lease).run();}
 }
