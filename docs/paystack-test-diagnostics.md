# Paystack test checkout: runtime troubleshooting

DropshipGH supports Paystack test payments only. Do not enable live keys or use real payment instruments.

## Runtime configuration

In Cloudflare, select the deployed `dropshipgh` Worker serving `dropshipgh.com`, then Settings → Variables and Secrets. These are runtime bindings, not merely GitHub Actions secrets or Workers Builds variables.

- `PAYSTACK_ENABLED`: Text value `true` (an explicit JSON boolean true also works). False, missing, and malformed values block test payment.
- `PAYSTACK_SECRET_KEY`: Secret containing the Paystack test secret key. Do not put it in Git, client code, screenshots, logs or chat. Never use a live or public key.

Deploy the new Worker version and verify that it receives production traffic. `keep_vars: true` in Wrangler preserves dashboard variables on a normal deploy; it does not create missing bindings or copy build-time values into the runtime.

## Diagnose without charging

1. Sign in as a verified administrator; open Admin → Payments → Test payment diagnostics.
2. Refresh runtime configuration. The result identifies the flag and key format independently without displaying either raw value.
3. When the runtime is ready, select Verify Paystack connection (read-only). The Worker calls the authenticated Paystack transaction totals GET endpoint. It returns only a classification, never totals, transaction details, credentials, or upstream error text.
4. If authorization is rejected, verify the test key and applicable access restrictions in Paystack; if network/provider errors occur, retry or investigate connectivity. Do not replace the test key with a live one.
5. Refresh the customer's checkout review. For an eligible direct cart with a supported positive total, Place order & pay should enable once the runtime flag and key format are accepted. Mixed Wix checkout remains review-only, independently of Paystack.
6. A successful read-only check verifies authorization for that endpoint, not complete payment/order reconciliation. Use a dedicated test customer and official Paystack test instruments for any later end-to-end payment acceptance test.

The diagnostic does not initialize or verify transactions, alter quotes, reserve stock, create orders, or collect funds. The only write is the existing rate-limit mechanism for explicit provider checks. Configuration checks also remain available in Admin → Launch readiness.
