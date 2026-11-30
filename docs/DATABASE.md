# P3.1 — D1 database foundation

Migration `migrations/0001_foundation.sql` creates 12 tables. Only role definitions are seeded; no demo products or credentials. Order status is deliberately limited to draft/cancelled. Pricing is GHS integer pesewas. Supplier offers belong to variants and can support multiple suppliers per product. Dispatch country is distinct from manufacturing origin. API authorization, identity provider integration, verification of suppliers and server-side price validation are future requirements; schema alone does not provide them.

## Provisioning (account owner)
1. Cloudflare dashboard > Storage & databases > D1 > Create database, name `dropshipgh-db`. Keep its database ID for the next PR. Do not create duplicate databases if one already exists.
2. The next PR will add the `DB` binding to wrangler.jsonc using the real ID. This PR intentionally leaves the deployed static Worker unchanged so builds do not fail on a placeholder.
3. Once configured, from the repo with Wrangler authenticated to the correct account run `npx wrangler d1 migrations apply dropshipgh-db --local` first, then `npx wrangler d1 migrations apply dropshipgh-db --remote` after checking target and approval. Do not run remote migrations against an unrelated database.
4. Verify migration status and tables with Wrangler and the D1 dashboard. No live data or payment processing until later launch gates.

## Testing
`npm test` runs storefront and SQLite schema tests; Node 22.13+ required for node:sqlite without a flag. SQLite testing does not substitute for actual D1 migration acceptance. Remote provisioning and application remain outstanding.
