# P2.7 storefront acceptance

Automated: npm test (catalogue integrity, search, combined filters, sorting, budget validation, variants, sourcing), npm run build. CI must pass before merge.

Manual browser acceptance (not yet executed):
- [ ] Cloudflare production deployment succeeds after PR 8 recovery; check active commit.
- [ ] Home, six service anchors, mobile navigation and category cards.
- [ ] Search, category, price, region and delivery filters together; empty results, invalid budget, reset.
- [ ] All 12 direct product URLs, refresh, unknown product, variants and illustration gallery.
- [ ] Add two variants independently; change quantity, verify line totals and subtotal, remove items, 99-unit limit.
- [ ] Refresh and reopen browser; wishlist toggles and counters; separate tabs; blocked storage warning.
- [ ] Sourcing information agrees across catalogue, product page, cart and wishlist.
- [ ] Checkout remains disabled and all prices/stock/delivery are clearly illustrative.
- [ ] Mobile widths 360/390 and desktop; keyboard navigation and visible focus; no horizontal overflow or console errors.
- [ ] Record browser, date, deployment commit, result and any defects.

Dependency lockfile and production browser acceptance remain outstanding. P3 can begin after acceptance; no commercial launch implied.
