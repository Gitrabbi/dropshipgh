import {useEffect,useRef,useState} from 'react';
type Field='name'|'email'|'secret'|'password'|'repeat'|'owner';
type Errors=Partial<Record<Field,string>>;
type State='checking'|'ready'|'closed'|'unavailable'|'submitting'|'success'|'uncertain';
export function AdminSetupPage(){
 const [state,setState]=useState<State>('checking'),[name,setName]=useState(''),[email,setEmail]=useState(''),[secret,setSecret]=useState(''),[password,setPassword]=useState(''),[repeat,setRepeat]=useState(''),[owner,setOwner]=useState(false),[message,setMessage]=useState(''),[errors,setErrors]=useState<Errors>({}),[requestId,setRequestId]=useState(''),[retry,setRetry]=useState(0);
 const submitting=useRef(false),feedback=useRef<HTMLDivElement>(null),form=useRef<HTMLFormElement>(null);
 useEffect(()=>{const c=new AbortController();setState('checking');setMessage('');fetch('/api/admin-setup',{signal:c.signal,cache:'no-store',redirect:'error'}).then(async r=>{const d=await r.json();if(c.signal.aborted)return;if(r.ok&&d.available===true)setState('ready');else if(r.status===410){setState('closed');setMessage('Setup is permanently closed. Check the administrator record in D1 before activating login.');}else{setState('unavailable');setMessage('Setup is unavailable (HTTP '+r.status+'). Check the runtime configuration or Worker logs.');}}).catch(()=>{if(!c.signal.aborted){setState('unavailable');setMessage('Could not reach the setup service. Check your connection and retry.');}});return()=>c.abort();},[retry]);
 function clear(field:Field){setErrors(e=>({...e,[field]:undefined}));}
 function focusFeedback(){requestAnimationFrame(()=>feedback.current?.focus());}
 async function submit(){
 if(submitting.current)return;
 const e:Errors={};if(!name.trim()||name.trim().length>100)e.name='Enter a name of 1–100 characters.';
 if(email.trim().length>254||!/^\S+@[^\s@]+\.[^\s@]+$/.test(email.trim())||email.trim().split('@').length!==2)e.email='Enter the exact owner email configured in Cloudflare.';
 if(!/^[a-fA-F0-9]{64}$/.test(secret.trim()))e.secret='Enter all 64 hexadecimal characters from your setup secret.';
 if(password.length<16||password.length>128)e.password='Use a unique password of 16–128 characters.';
 if(!repeat||password!==repeat)e.repeat='Repeat the exact same password.';
 if(!owner)e.owner='Confirm that you control the configured owner email.';
 setErrors(e);setRequestId('');
 if(Object.keys(e).length){setMessage('Correct the highlighted fields. No request has been sent.');const first=Object.keys(e)[0];form.current?.querySelector<HTMLElement>('[name="'+first+'"]')?.focus();return;}
 submitting.current=true;setState('submitting');setMessage('Submitting to the secure administrator API…');focusFeedback();
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),45000);
 try{
 const response=await fetch('/api/admin-setup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:name.trim(),email:email.trim(),secret:secret.trim(),password,confirm_owner:owner}),cache:'no-store',redirect:'error',signal:controller.signal});
 const d=await response.json();const ref=typeof d.request_id==='string'&&/^[a-f0-9-]{36}$/.test(d.request_id)?d.request_id:'';setRequestId(ref);
 if(response.status===201&&d.ok===true&&d.available===false){setState('success');setMessage('Administrator created. No confirmation email is sent.');setSecret('');setPassword('');setRepeat('');}
 else if(response.status===410){setState('closed');setMessage('Setup is already closed. Check whether your administrator exists in D1.');}
 else if(response.status===404){setState('unavailable');setMessage('Setup is no longer available (HTTP 404). Check the runtime configuration.');}
 else if(response.status>=500||response.ok){setState('uncertain');setMessage('The server did not confirm administrator creation (HTTP '+response.status+'). Check database status before retrying.');}
 else{setState('ready');setMessage((typeof d.error==='string'?d.error:'Setup failed')+' (HTTP '+response.status+').');}
 }catch{setState('uncertain');setMessage('The submission result could not be confirmed. Check the setup status before retrying; the request may have reached the server.');}
 finally{clearTimeout(timeout);submitting.current=false;focusFeedback();}
 }
 const field=(key:Exclude<Field,'owner'>,label:string,value:string,setValue:(v:string)=>void,type:string,autoComplete:string,hint?:string)=><label htmlFor={'setup-'+key}>{label}<input id={'setup-'+key} name={key} type={type} autoComplete={autoComplete} value={value} aria-invalid={!!errors[key]} aria-describedby={'setup-'+key+'-hint'} required onChange={e=>{setValue(e.target.value);clear(key);}}/><small id={'setup-'+key+'-hint'} className={errors[key]?'setup-field-error':'muted'}>{errors[key]||hint||''}</small></label>;
 return <main className="section account-page setup-page"><a className="brand" href="/">DropShip<span>GH</span></a><h1>Administrator setup</h1><p className="catalogue-notice">One-time platform owner setup. No confirmation email is sent. This is not public registration.</p><p className="muted">Setup interface V3</p>
 {state==='checking'?<p role="status">Checking setup availability…</p>:state==='success'?<section className="account-form setup-form"><h2>Administrator created</h2><p>Your account has been saved to the database. No confirmation email is required.</p><p>Disable ADMIN_SETUP_ENABLED and remove ADMIN_SETUP_SECRET and ADMIN_SETUP_EMAIL in Cloudflare. Activate private login only after security checks; keep public registration disabled.</p><a className="secondary" href="/account">Go to account</a></section>:state==='ready'||state==='submitting'?<form ref={form} className="account-form setup-form" noValidate onSubmit={e=>{e.preventDefault();void submit();}}><fieldset disabled={state==='submitting'} className="setup-fields">
 {field('name','Administrator name',name,setName,'text','name')}
 {field('email','Configured owner email',email,setEmail,'email','email')}
 {field('secret','One-time setup secret',secret,setSecret,'password','off','64 hexadecimal characters. Never share this secret.')}
 {field('password','New unique password',password,setPassword,'password','new-password','16–128 characters.')}
 {field('repeat','Repeat password',repeat,setRepeat,'password','new-password')}
 <label className="setup-owner"><input name="owner" type="checkbox" checked={owner} aria-invalid={!!errors.owner} onChange={e=>{setOwner(e.target.checked);clear('owner');}}/><span>I am the authorized owner and independently confirm ownership of the configured email.</span></label>{errors.owner&&<small className="setup-field-error">{errors.owner}</small>}
 <button type="submit" className="primary" disabled={state==='submitting'}>{state==='submitting'?'Creating administrator…':'Create administrator'}</button></fieldset></form>:<section className="account-form setup-form"><button className="secondary" onClick={()=>setRetry(n=>n+1)}>Check setup status again</button></section>}
 <div ref={feedback} tabIndex={-1} className="setup-feedback" role={state==='submitting'||state==='success'?'status':'alert'} aria-live="polite">{message&&<p>{message}</p>}{requestId&&<p className="muted">Request reference: {requestId}</p>}</div><p><a className="detail-back" href="/account">Return to account</a></p></main>;
}
