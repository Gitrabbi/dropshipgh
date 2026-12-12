# GH Vendors foundation
Migration 0028 adds opt-in merchant identity linked to the existing supplier registry and scoped account membership. Existing suppliers, CJ imports, offers, cart and sourcing are unchanged. No existing supplier is automatically a merchant. Ghana domicile is required for this pilot; approval also requires supplier verification. Eligibility is evaluated against current vendor, membership, supplier and user status. The view is not an authorization system by itself: future endpoints must validate authenticated verified sessions, enforce scoped permissions, use revision checks and audit mutations. No portal or new API is enabled by this migration.

## Next stages
1. Vendor application and administrator approval, with private verification evidence and audited owner assignment. Do not grant global admin privileges.
2. Seller-owned draft offers against shared product variants; moderation and verified stock before publication. Enforce local dispatch and prevent sellers changing another supplier's offers. Distinguish procurement suppliers from merchant offers and preserve existing DropshipGH listings.
3. Retail effective availability and sourcing fallback; recheck stock on server; preserve international quotation flow.
4. Multi-vendor checkout: immutable seller/price snapshots, atomic inventory reservations, seller-specific shipments, cancellation/refund allocation and idempotent payment verification.
5. Commission and settlement ledger, reconciliation and payout eligibility after fulfilment/refund holds; validate payment provider and legal requirements before live money movement.
6. GH Reseller bulk requests and GH Together MOQ campaigns reuse procurement candidates, quotations and supplier registry, but keep campaign reservations and retail orders separate.

Run schema tests in CI before merging; apply migration 0028 to staging before production. No live payment or vendor sales are introduced.
