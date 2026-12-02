// Provider adapters must normalize data before writing to the private staging register.
export const providers=[{id:'cj',name:'CJdropshipping',connection:'not_connected'},{id:'aliexpress',name:'AliExpress',connection:'not_connected'},{id:'other',name:'Other supplier',connection:'manual_only'}] as const;
export type Provider=typeof providers[number]['id'];
export type ImportProduct={provider:Provider;external_id:string;source_url:string;title:string;description:string;source_currency:string;source_price_minor:number|null};
export interface ImportAdapter {provider:Provider;getProduct(externalId:string):Promise<ImportProduct>;search(query:string,page:number):Promise<{products:ImportProduct[];hasMore:boolean}>}
export function normalizeImport(raw:Record<string,unknown>):ImportProduct|null{
 const str=(v:unknown,max:number)=>typeof v==='string'&&v.trim().length<=max?v.trim():null;
 const provider=raw.provider,external_id=str(raw.external_id,160),title=str(raw.title,160),description=str(raw.description??'',4000),currency=raw.source_currency,price=raw.source_price_minor??null;
 if(typeof provider!=='string'||!providers.some(p=>p.id===provider)||!external_id||!title||description===null||typeof currency!=='string'||!['USD','GHS','EUR','GBP','CNY'].includes(currency)||!(price===null||(typeof price==='number'&&Number.isSafeInteger(price)&&price>=0&&price<=100000000000)))return null;
 if(typeof raw.source_url!=='string'||raw.source_url.length>2048)return null;
 try{const u=new URL(raw.source_url.trim());if(u.protocol!=='https:'||u.username||u.password||u.href.length>2048)return null;
 const host=u.hostname.toLowerCase();const domain=(d:string)=>host===d||host.endsWith('.'+d);
 if(provider==='cj'&&!domain('cjdropshipping.com'))return null;
 if(provider==='aliexpress'&&!domain('aliexpress.com'))return null;
 // URLs are stored as references only, never fetched by this foundation.
 return {provider:provider as Provider,external_id,title,description,source_url:u.href,source_currency:currency,source_price_minor:price as number|null};
 }catch{return null;}
}
