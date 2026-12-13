# DropshipGH launch readiness
Status: development/test pilot only. The four-stage roadmap is not authorization to accept live funds.
## Release procedure
1. Require green Foundation CI (build, regression tests, clean migration replay). Use Node 22 and npm ci when lockfile is present.
2. Before remote migration, export/back up D1 and confirm restore procedure. Compare remote migration history (wrangler d1 migrations list dropshipgh-db --remote) with actual schema, especially any manually applied SQL. Do not blindly replay manually applied migrations.
3. Cloudflare build: npm run build. Deployment, after history is reconciled: npx wrangler d1 migrations apply dropshipgh-db --remote && npx wrangler deploy. Do not assume a Worker rollback reverses SQL migrations.
4. Confirm /api/health and authenticated Administration > Launch readiness. Verify the actual deployed revision, not only GitHub merge status. Inspect Worker logs. Resolve missing schema and payment exceptions.
5. Verify mobile and desktop journeys with isolated test accounts: registration, verification, password recovery, addresses, domestic checkout, Paystack test success/failure, repeat callbacks, expired holds, seller authorization, fulfilment, sourcing quotes, group MOQ failures and test distribution, private inventory and resale plans.
6. Keep ADMIN_SETUP_ENABLED disabled after provisioning. Rotate setup secrets; use least privilege. Never share API secrets or use live Paystack keys in test configuration.
## Hard blockers to paid launch
- Physical inventory reservation, deduction and release across all eligible sellers; concurrent and late payment recovery.
- Real payment ledger, refund and chargeback handling, verified provider reconciliation and settlement controls. Test orders and simulated payouts must never become live financial records.
- Commercial procurement payments, actual supplier purchase authorization and fulfilment for GH Reseller and GH Together. Keep these features explicitly non-binding until separately validated.
- Production policy approval (commission, taxes, shipping, refunds, privacy, consumer support and supplier agreements), backup restore drill and incident response.
- Independent end-to-end acceptance and security review of deployed service. Automated diagnostics are not security certification.
## Operational response
If a test payment is verified but has no order, inspect payment reference and immutable test_payment_reviews reason; do not bypass guards or create a second charge. Disable test payment initialization via PAYSTACK_ENABLED if necessary; reconcile existing transactions before restoring service. Live activation requires a separate reviewed implementation and explicit business approval.
