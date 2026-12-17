CREATE TABLE wix_stock_activations (
 site_id TEXT NOT NULL, product_id TEXT NOT NULL, wix_product_id TEXT NOT NULL,
 actor_id TEXT NOT NULL REFERENCES user_profiles(id),
 state TEXT NOT NULL CHECK(state IN ('pending','verified','review_required')),
 allocation_json TEXT NOT NULL CHECK(json_valid(allocation_json)),
 detail TEXT NOT NULL DEFAULT '', checked_at TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(site_id,product_id),
 FOREIGN KEY(site_id,product_id) REFERENCES wix_draft_sync(site_id,product_id)
);
