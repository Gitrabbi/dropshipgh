import {getSourcing,regionLabels,speedLabels,deliveryLabel} from './sourcing';
export function SourcingInfo({id,expanded=false}:{id:string;expanded?:boolean}){
 const p=getSourcing(id);
 return <div className={'sourcing-info '+(expanded?'sourcing-expanded':'')}><div className="sourcing-tags"><span className={'source-tag '+p.region}>{regionLabels[p.region]} · Demo</span><span className="source-tag unconfirmed">Stock unverified</span></div><p><strong>Delivery:</strong> {deliveryLabel(p)}</p>{expanded&&<><p><strong>Dispatch country (example):</strong> {p.dispatchCountry||'Not confirmed'}</p><p><strong>Delivery class:</strong> {speedLabels[p.speed]}</p><p><strong>Supplier:</strong> Not onboarded or verified</p><p className="muted">Illustrative dispatch and delivery information, not a statement of manufacturing origin, actual stock, or a delivery commitment. Final delivery and landed costs require a verified supplier quotation.</p></>}</div>;
}
