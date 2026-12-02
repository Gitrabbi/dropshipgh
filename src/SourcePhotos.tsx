import {useEffect,useRef,useState} from 'react';
const MAX_BYTES=250*1024;
export async function compress(file:File):Promise<Blob>{
 if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>20*1024*1024||!file.size)throw Error('Choose JPEG, PNG or WebP, up to 20 MB before compression.');
 const url=URL.createObjectURL(file);
 try{
 const image=new Image();image.src=url;await image.decode();
 if(!image.naturalWidth||!image.naturalHeight||image.naturalWidth*image.naturalHeight>50000000)throw Error('Image dimensions are too large. Choose a smaller image.');
 const canvas=document.createElement('canvas');const ctx=canvas.getContext('2d');if(!ctx)throw Error('Image compression is unavailable in this browser.');
 for(const edge of [1600,1280,1024,800,640,480]){
 const scale=Math.min(1,edge/Math.max(image.naturalWidth,image.naturalHeight));
 canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
 ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
 for(const quality of [.85,.7,.55,.4]){
 const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
 if(blob&&blob.type==='image/jpeg'&&blob.size<=MAX_BYTES)return blob;
 }
 }
 throw Error('Could not compress photo below 250 KB. Choose a smaller image.');
 }finally{URL.revokeObjectURL(url);}
}
type Photo={id:string;media_type:string;size_bytes:number};
export function SourcePhotos({base,id,allowUpload}:{base:string;id:string;allowUpload:boolean}){
 const url=base+'/'+encodeURIComponent(id)+'/photos';
 const [photos,setPhotos]=useState<Photo[]>([]),[open,setOpen]=useState(false),[busy,setBusy]=useState(false),[ready,setReady]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[file,setFile]=useState<File|null>(null),[reload,setReload]=useState(0);
 const picker=useRef<HTMLInputElement>(null);
 useEffect(()=>{if(!open)return;const c=new AbortController();setReady(false);setError('');fetch(url,{signal:c.signal,cache:'no-store'}).then(async r=>{const d=await r.json();if(!r.ok)throw Error(d.error||'Could not load photos');if(!c.signal.aborted){setPhotos(d.data);setReady(true);}}).catch(e=>{if(!c.signal.aborted)setError(e instanceof Error?e.message:'Could not load photos');});return()=>c.abort();},[url,open,reload]);
 async function upload(){if(!file||busy)return;setBusy(true);setNotice('');try{setNotice('Compressing photo…');const compressed=await compress(file);setNotice('Uploading compressed photo…');const r=await fetch(url,{method:'POST',headers:{'Content-Type':compressed.type},body:compressed,cache:'no-store'});const d=await r.json();if(!r.ok)throw Error(d.error||'Upload failed');setFile(null);if(picker.current)picker.current.value='';setNotice('Photo attached ('+Math.ceil(compressed.size/1024)+' KB).');setReload(n=>n+1);}catch(e){setNotice(e instanceof Error?e.message:'Upload failed');}finally{setBusy(false);}}
 return <section className="source-photos"><button type="button" className="secondary" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>{open?'Hide reference photos':'View / add reference photos'}</button>{open&&<><p className="muted">Private reference photos · visible only to the requester and authorized administrators.</p>{error?<p role="alert">{error} <button type="button" className="secondary" onClick={()=>setReload(n=>n+1)}>Retry</button></p>:!ready?<p role="status">Loading photos…</p>:<><p>{photos.length} of 3 photos</p><div className="source-photo-grid">{photos.map(p=><a key={p.id} href={url+'/'+encodeURIComponent(p.id)} target="_blank" rel="noopener noreferrer"><img loading="lazy" src={url+'/'+encodeURIComponent(p.id)} alt="Product reference photo"/><small>{Math.ceil(p.size_bytes/1024)} KB · Open full size</small></a>)}</div>{allowUpload&&photos.length<3&&<><label>Choose product photo<input ref={picker} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={e=>setFile(e.target.files?.[0]||null)}/></label><p className="muted">Photos are resized and converted to JPEG, up to 250 KB each (original up to 20 MB). Avoid sensitive personal images; fine details may be reduced.</p><button type="button" className="primary" disabled={!file||busy} onClick={()=>void upload()}>{busy?'Processing…':'Attach photo'}</button></>}</>}{notice&&<p role="status">{notice}</p>}</>}</section>;
}
