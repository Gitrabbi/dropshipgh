# Private sourcing reference photos

Before merging, create a private R2 bucket named dropshipgh-source-photos in the same Cloudflare account. Keep public access, r2.dev and custom public domains disabled. Wrangler declares SOURCE_PHOTOS; deploy migration 0007 with the existing command. Set SOURCE_PHOTOS_ENABLED=true in runtime only after successful deployment. AUTH_ENABLED and SOURCING_ENABLED must remain true for the pilot.

Submit a request as usual, then open View / add reference photos on the saved request. JPEG, PNG and WebP only; 5 MiB each, three per request. Administrators can view but not upload to other customers' requests. The Worker checks ownership before metadata or object reads. Closed requests cannot accept new uploads. No public URLs or automatic external URL retrieval.

Tests mock R2; actual device uploads and bucket deployment require operator testing. File signatures are basic checks, not full image decoding or malware scanning. Metadata may remain; do not upload sensitive personal images. No delete UI or automated retention policy yet; implement privacy retention and orphan reconciliation before public launch. R2 usage may incur charges. Public registration and payments remain disabled.
