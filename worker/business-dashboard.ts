import {type AuthDB} from './auth';
const json=(d:unknown,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export async function businessDashboard(req:Request,db:AuthDB,actor:string){
 if(req.method!=='GET')return json({error:'Method not allowed'},405);
 // Independent sections fail independently; unavailable is never represented as zero.
 const queries={
 sourcing:"SELECT request_kind,status,count(*) AS count FROM sourcing_requests WHERE requester_id=? GROUP BY request_kind,status",
 procurement:"SELECT p.effective_status AS status,count(*) AS count,COALESCE(sum(q.total_pesewas),0) AS proposed_pesewas FROM reseller_procurement_current p JOIN reseller_quotations q ON q.id=p.quote_id JOIN sourcing_requests r ON r.id=q.request_id WHERE r.requester_id=? GROUP BY p.effective_status",
 groups:"SELECT count(*) AS campaigns,COALESCE(sum(j.quantity),0) AS interest_units,COALESCE(sum(f.quantity),0) AS confirmed_units,COALESCE(sum(CASE WHEN a.status='simulated_paid' THEN a.amount_pesewas ELSE 0 END),0) AS simulated_paid_pesewas,COALESCE(sum(CASE WHEN d.status='delivered_test' THEN d.quantity ELSE 0 END),0) AS delivered_test_units FROM together_commitments j LEFT JOIN together_confirmations f ON f.campaign_id=j.campaign_id AND f.user_id=j.user_id LEFT JOIN together_allocations a ON a.campaign_id=j.campaign_id AND a.user_id=j.user_id LEFT JOIN together_test_distribution d ON d.campaign_id=j.campaign_id AND d.user_id=j.user_id WHERE j.user_id=? AND j.quantity>0",
 inventory:"SELECT inventory_status AS status,count(*) AS lots,COALESCE(sum(quantity),0) AS units,COALESCE(sum(acquisition_pesewas),0) AS acquisition_pesewas FROM business_test_inventory_register WHERE user_id=? GROUP BY inventory_status",
 resale:"SELECT effective_status AS status,count(*) AS plans,COALESCE(sum(quantity),0) AS units,COALESCE(sum(revenue_pesewas),0) AS projected_revenue_pesewas,COALESCE(sum(acquisition_pesewas),0) AS acquisition_pesewas,COALESCE(sum(commission_pesewas),0) AS commission_pesewas,COALESCE(sum(other_cost_pesewas),0) AS other_cost_pesewas,COALESCE(sum(projected_profit_pesewas),0) AS projected_profit_pesewas FROM business_test_resale_summary WHERE user_id=? GROUP BY effective_status",
 vendors:"SELECT v.id,v.store_name FROM marketplace_vendors v WHERE EXISTS(SELECT 1 FROM marketplace_vendor_eligible_members m WHERE m.vendor_id=v.id AND m.user_id=?) ORDER BY v.store_name",
 earnings:"SELECT e.reconciliation_state AS status,count(*) AS records,COALESCE(sum(e.gross_pesewas),0) AS gross_pesewas,COALESCE(sum(e.commission_pesewas),0) AS commission_pesewas,COALESCE(sum(e.net_pesewas),0) AS net_pesewas FROM marketplace_test_settlement_reconciliation e WHERE EXISTS(SELECT 1 FROM marketplace_vendor_eligible_members m WHERE m.supplier_id=e.supplier_id AND m.user_id=?) GROUP BY e.reconciliation_state"
 };
 const sections=Object.fromEntries(await Promise.all(Object.entries(queries).map(async ([key,sql])=>{try{const result=await db.prepare(sql).bind(actor).all();return [key,{available:true,data:result.results}];}catch{console.warn('BUSINESS_DASHBOARD_SECTION_UNAVAILABLE',key);return [key,{available:false,data:[]}];}})));
 return json({sections,generated_at:new Date().toISOString(),currency:'GHS',mode:'test_and_simulation',live_financial_totals:false});
}
