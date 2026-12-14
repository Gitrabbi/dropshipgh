import type {AuthDB} from './auth';
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function retailOrders(req:Request,db:AuthDB,actor:string,admin:boolean){
 if(req.method!=='GET')return json({error:'Method not allowed'},405);
 const url=new URL(req.url),id=url.searchParams.get('id'),reference=url.searchParams.get('reference'),offset=url.searchParams.get('offset')||'0';
 if((id!==null&&!/^[1-9][0-9]{0,14}$/.test(id))||(reference!==null&&!/^[a-zA-Z0-9-]{1,100}$/.test(reference))||!/^\d{1,6}$/.test(offset))return json({error:'Invalid order filter'},400);
 const conditions:string[]=[],args:(string|number)[]=[];
 if(!admin){conditions.push('customer_id=?');args.push(actor);}
 if(id){conditions.push('id=?');args.push(Number(id));}
 if(reference){conditions.push('reference=?');args.push(reference);}
 const sql='SELECT id,checkout_id,created_at,quote_id,amount_pesewas,reference,payment_status,order_status,can_pay,snapshot_json'+(admin?',customer_id':'')+' FROM retail_order_register'+(conditions.length?' WHERE '+conditions.join(' AND '):'')+' ORDER BY id DESC LIMIT 26 OFFSET ?';
 const result=await db.prepare(sql).bind(...args,Number(offset)).all();
 const data=result.results.slice(0,25).map(row=>{const {snapshot_json,...rest}=row;const s=JSON.parse(String(snapshot_json));return {...rest,items:s.items,address:s.address,delivery:s.delivery,subtotal_pesewas:s.subtotal_pesewas,local_delivery_pesewas:s.local_delivery_pesewas};});
 return json({data,has_more:result.results.length>25,mode:'test'});
}
