# Product Import Centre — foundation

Deploy migration 0011 using the existing D1 migration command. No additional billing, provider keys or runtime configuration for this phase. Sign in as a verified administrator and open Product Import Centre.

Manually record genuine product information: provider, exact external product ID, HTTPS source reference, title, description, source currency and optional supplier unit price in original currency. For Other, namespace the ID by supplier. The register enforces unique provider/external ID and immutable identity. URLs are references only; no outbound fetch, scraping or provider authorization is implemented. CJ and AliExpress references must use their respective .com domains. Source currency is one of USD/GHS/EUR/GBP/CNY; all use integer minor units. No conversion or selling price is implied.

Assign existing category and supplier records, enter review notes and confirm review. Create catalogue draft transfers the product name and description atomically, links the staging record to the new product, and prevents repeat transfer. It does not create variants, images, prices, stock or offers. Catalogue draft status is not publication approval. The existing public catalogue eligibility checks continue to apply. Drafts and source prices are admin-only. No provider credentials or sample product rows are seeded.

Provider interface in worker/import-providers.ts defines a normalized product contract for upcoming adapters. Connection status is deliberately not connected until real authentication is implemented. No API-origin record is accepted through the manual endpoint. Future phases must implement authorized product retrieval, variant/image mappings, price/FX/TrueCost calculation, stock sync, Ghana shipping verification and explicit publication gate. Manual catalogue workflows remain unchanged. The transfer is intentionally one-way; subsequent edits are made in Products, not the staging register.

Acceptance: add a genuine manual draft, attempt duplicate, assign category and supplier, review, transfer, inspect Products and confirm no public listing. Check mobile and unauthorized access after deployment.
