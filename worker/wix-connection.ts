import {rate,type AuthDB} from './auth';
export interface WixConfig {WIX_ENABLED?:string;WIX_API_KEY?:string;WIX_SITE_ID?:string}
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export function wixStatus(c:WixConfig){
 const enabled=c.WIX_ENABLED?.trim().toLowerCase()==='true';
 const keyPresent=!!c.WIX_API_KEY?.trim();
 const siteValid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(c.WIX_SITE_ID?.trim()||'');
 return {enabled,key_present:keyPresent,site_id_valid:siteValid,configured:enabled&&keyPresent&&siteValid,catalogue_version:'V3'};
}
export async function wixConnection(req:Request,db:AuthDB,c:WixConfig,actor:string){
 const status=wixStatus(c);
 if(req.method==='GET')return json(status);
 if(req.method!=='POST')return json({error:'Method not allowed'},405);
 if(req.headers.get('Origin')!==new URL(req.url).origin)return json({error:'Origin not allowed'},403);
 if(!status.configured)return json({...status,connected:false,message:'Check WIX_ENABLED, WIX_API_KEY and WIX_SITE_ID in Worker runtime settings.'},409);
 if(!await rate(db,'wix:connection:'+actor,5))return json({error:'Too many connection tests. Retry later.'},429);
 try{
 const response=await fetch('https://www.wixapis.com/stores/v3/products/query',{method:'POST',headers:{Authorization:c.WIX_API_KEY!.trim(),'wix-site-id':c.WIX_SITE_ID!.trim(),'Content-Type':'application/json'},body:JSON.stringify({query:{cursorPaging:{limit:1}},fields:[]}),redirect:'error',signal:AbortSignal.timeout(12000)});
 if(!response.ok)return json({...status,connected:false,http_status:response.status,message:response.status===401?'Wix rejected the API credential.':response.status===403?'Check API key permissions for Stores V3 and site access.':response.status===429?'Wix rate limit reached.':'Wix API returned an error.'},502);
 const d=await response.json() as {products?:unknown[];pagingMetadata?:{hasNext?:boolean}};
 if(!Array.isArray(d.products))return json({...status,connected:false,message:'Unexpected Wix catalogue response.'},502);
 return json({...status,connected:true,sample_count:d.products.length,has_more:d.pagingMetadata?.hasNext===true,message:'Wix Stores V3 read access verified. No product or payment changes made.'});
 }catch{return json({...status,connected:false,message:'Wix could not be reached or returned an invalid response.'},502);}
}
