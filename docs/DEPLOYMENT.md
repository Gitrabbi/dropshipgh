# Foundation deployment
1. Use Node.js 22; run npm install, npm run build, npm run dev.
2. Merge the foundation PR only after CI passes.
3. Cloudflare dashboard > Workers & Pages > create application > connect GitHub; authorize Gitrabbi/dropshipgh.
4. Select main, build command npm run build, deploy command npx wrangler deploy. Worker name dropshipgh. No database or secrets required yet.
5. Verify the workers.dev preview. After the zone is Active, add dropshipgh.com and www.dropshipgh.com as custom domains in Worker Settings > Domains & Routes. Review conflicting DNS records before changes.
6. Keep preview noindex until public launch. Do not enable live payments.
## Status
Foundation source prepared; CI, Cloudflare deployment, DNS activation and browser acceptance still require verification.
