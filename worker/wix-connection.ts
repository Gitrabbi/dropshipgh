import {rate,type AuthDB} from './auth';
export interface WixConfig {WIX_DEMO_CHECKOUT_ENABLED?:string;WIX_DEMO_CHECKOUT_HOST?:string;WIX_ENABLED?:string;WIX_API_KEY?:string;WIX_SITE_ID?:string}
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export function wixStatus(c:WixConfig){
 const enabled=c.WIX_ENABLED?.trim().toLowerCase()==='true';
 const keyPresent=!!c.WIX_API_KEY?.trim();
 const keyHeaderValid=keyPresent&&/^[\x21-\x7e]+$/.test(c.WIX_API_KEY!.trim());
 const siteValid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(c.WIX_SITE_ID?.trim()||'');
 return {enabled,key_present:keyPresent,key_header_valid:keyHeaderValid,site_id_valid:siteValid,configured:enabled&&keyHeaderValid&&siteValid,catalogue_version:'V3'};
}
export async function wixConnection(req:Request,db:AuthDB,c:WixConfig,actor:string){
 const status=wixStatus(c);
 if(req.method==='GET')return json(status);
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Origin not allowed'},403);
 if(!status.configured)return json({...status,connected:false,message:'Check WIX_ENABLED, WIX_API_KEY and WIX_SITE_ID in Worker runtime settings.'},409);
 if(!await rate(db,'wix:connection:'+actor,5))return json({error:'Too many connection tests. Retry later.'},429);
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),15000);
 let response:Response;
 try{
 response=await fetch('https://www.wixapis.com/stores/v3/products/query',{method:'POST',headers:{Authorization:c.WIX_API_KEY!.trim(),'wix-site-id':c.WIX_SITE_ID!.trim(),'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({query:{cursorPaging:{limit:1}}}),redirect:'manual',signal:controller.signal});
 }catch{
 return json({...status,connected:false,stage:'transport',message:controller.signal.aborted?'Wix request timed out. Retry once.':'Worker could not establish an HTTPS connection to Wix. Check Worker logs and outbound connectivity.'},502);
 }finally{clearTimeout(timer);}
 const diagnostic={...status,http_status:response.status};
 if(response.status>=300&&response.status<400)return json({...diagnostic,connected:false,stage:'redirect',message:'Wix returned an unexpected redirect. Credentials were not forwarded.'},502);
 if(!response.ok)return json({...diagnostic,connected:false,stage:'http',message:response.status===401?'Wix rejected the API credential.':response.status===403?'Check API key permissions for Stores V3 and site access.':response.status===429?'Wix rate limit reached.':'Wix API returned HTTP '+response.status+'.'},502);
 let d:{products?:unknown[];pagingMetadata?:{hasNext?:boolean}};
 try{d=await response.json();}catch{return json({...diagnostic,connected:false,stage:'decode',message:'Wix returned a successful HTTP status but the response could not be decoded as JSON.'},502);}
 if(!d||typeof d!=='object'||!Array.isArray(d.products))return json({...diagnostic,connected:false,stage:'schema',message:'Wix returned JSON without the expected products array.'},502);
 return json({...diagnostic,connected:true,stage:'verified',sample_count:d.products.length,has_more:d.pagingMetadata?.hasNext===true,message:'Wix Stores V3 read access verified. No product or payment changes made.'});
}
