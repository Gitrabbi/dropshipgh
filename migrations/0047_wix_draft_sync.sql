CREATE TABLE wix_draft_sync (
 site_id TEXT NOT NULL, product_id TEXT NOT NULL REFERENCES products(id),
 wix_product_id TEXT, state TEXT NOT NULL CHECK(state IN ('pending','created','review_required')),
 snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)), actor_id TEXT NOT NULL REFERENCES user_profiles(id),
 detail TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(site_id,product_id), UNIQUE(site_id,wix_product_id)
);