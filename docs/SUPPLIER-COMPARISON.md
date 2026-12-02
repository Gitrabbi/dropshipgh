# Internal supplier sourcing and comparison

Deploy migration 0009 with the existing D1 deployment command. No new runtime flag, external API or billing setup. AUTH_ENABLED and SOURCING_ENABLED must be true.

Register genuine suppliers under Administration > Suppliers. Open a sourcing request, expand Supplier sourcing & comparison, then add an option from the supplier register. Record product/model, actual unit goods price in GHS, dispatch country, minimum order, confirmed available quantity, delivery range, reference link and review evidence. The goods subtotal uses requested quantity and excludes shipping, duties, taxes and service fees. Sort by price or maximum delivery days. Unknown availability or delivery must remain unconfirmed rather than estimated without evidence.

Options are private to verified administrators. Research and shortlisted records can include pending suppliers. Selection requires a verified supplier, confirmed sufficient quantity, compatible minimum order, known delivery range, evidence and explicit review. Only one selected option per request. Shortlist the old selection before selecting another. Supplier verification loss or name/country change automatically removes selection. Closed/cancelled requests are read-only. Status changes are audited; automatic deselection uses the previous candidate actor in its audit record rather than the supplier editor's identity. Limit: 100 options per request.

No scraping, automated supplier search, FX conversion, landed cost, customer quotes, checkout or orders in this phase. Prices are operator-entered and not independently validated; verification is the operator's responsibility. Test the real mobile dashboard and permissions after deployment. No fictional production supplier records should be created.
