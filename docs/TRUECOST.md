# TrueCost internal cost estimates

Deploy migration 0010 with the existing D1 migration command. No new runtime variables, external services or billing. Use Administration > Sourcing requests > Supplier sourcing & comparison > TrueCost on a saved supplier option.

Goods subtotal = requested quantity × stored supplier unit goods price. Landed cost = goods + freight + insurance + customs duty + nonrecoverable import taxes/levies + clearance/handling + local delivery + other sourcing costs. Markup = landed cost × operator-entered markup percentage, rounded to nearest pesewa. Proposed selling price = landed cost + markup + service fee + customer-facing tax. Per-unit values are indicative rounded values; total is authoritative. All amounts except supplier unit price and per-unit outputs are totals for the request quantity. Currency GHS only.

Record evidence and assumptions for every charge, including exchange rate basis for manually converted supplier prices. Zero means no charge, not unknown. Do not double-count shipping, taxes or fees already included in supplier price. Recoverable tax is not a landed cost; consult an appropriate tax professional for treatment. No statutory rates, duty classification, FX feeds or automatic tax assessments. Markup is not profit margin or net profit; the markup amount excludes the service fee.

Estimates are private to verified administrators and do not create quotes, orders or payments. Saved values are server-calculated, with integer pesewas and basis points, and audited. Any supplier-option or request revision change marks the saved estimate stale. Refresh and review before saving against the new basis. Closed/cancelled requests or rejected supplier options cannot be updated. All saved estimates are drafts, including those for unverified suppliers. The current record is updated rather than retaining a full immutable estimate history; future quotation snapshots must capture complete approved data.

Test mobile form and production D1 persistence after deployment. No fabricated live supplier data or charges are seeded.
