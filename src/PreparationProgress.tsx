export type PreparationRow={provider:string;status:string;product_id:string|null;detail_revision?:number|null;variant_count?:number;image_count?:number;priced_count?:number;category_id:string|null;supplier_id:string|null;category_active?:number|null;supplier_verification_status?:string|null;publication_approved?:number;catalogue_status?:string|null;description:string};
export type PreparationStep='details'|'pricing'|'review'|'transfer'|'publication';
export function preparation(row:PreparationRow){
 const cj=row.provider==='cj',transferred=!!row.product_id,rejected=row.status==='rejected';
 const enriched=!cj||((row.detail_revision??null)!==null&&(row.variant_count??0)>0&&(row.image_count??0)>0);
 const priced=!cj||((row.variant_count??0)>0&&row.priced_count===row.variant_count);
 const reviewed=transferred||row.status==='reviewed';
 const published=cj&&transferred&&row.publication_approved===1&&row.catalogue_status==='active'&&row.supplier_verification_status==='verified'&&row.category_active===1&&priced;
 const stages=[{label:'Imported',done:true},{label:'Enriched',done:enriched},{label:'Priced',done:priced},{label:'Reviewed',done:reviewed},{label:'Catalogue draft',done:transferred},{label:'Publication approved',done:published}];
 const blockers:string[]=[];
 if(rejected)blockers.push('Draft is rejected. Change review status to draft before preparing it.');
 if(cj&&!enriched)blockers.push('Retrieve supplier details with supported variants and at least one image.');
 if(cj&&!priced)blockers.push('Save current GHS estimates for all supported variants ('+(row.priced_count??0)+'/'+(row.variant_count??0)+').');
 if(!row.category_id||row.category_active!==1)blockers.push('Assign an active catalogue category.');
 if(!row.supplier_id)blockers.push('Assign a registered supplier.');
 else if(row.supplier_verification_status!=='verified')blockers.push('Verify the assigned supplier in Suppliers before publishing.');
 if(!row.description.trim())blockers.push('Add a reviewed product description.');
 if(!reviewed)blockers.push('Complete and save explicit product review.');
 const next:PreparationStep= rejected?'review':!enriched&&!transferred?'details':!priced?'pricing':!reviewed?'review':!transferred?'transfer':'publication';
 return {stages,blockers,next,published,enriched,priced,reviewed,transferred,rejected};
}
export function PreparationProgress({row,onStep}:{row:PreparationRow;onStep:(step:PreparationStep)=>void}){
 const p=preparation(row);
 const names:Record<PreparationStep,string>={details:'Retrieve product details',pricing:'Set variant prices',review:'Review product',transfer:'Create catalogue draft',publication:p.published?'Manage publication':'Review and publish'};
 return <section className="prep-progress"><ol className="prep-stages">{p.stages.map(s=><li key={s.label} className={s.done?'complete':'pending'}>{s.done?'✓':'○'} {s.label}</li>)}</ol><p className="prep-next"><strong>Next: {names[p.next]}</strong></p>{p.blockers.length>0&&<details><summary>{p.blockers.length} outstanding requirement(s)</summary><ul>{p.blockers.map(x=><li key={x}>{x}</li>)}</ul></details>}<button type="button" className="primary" onClick={()=>onStep(p.next)}>{names[p.next]}</button></section>;
}
