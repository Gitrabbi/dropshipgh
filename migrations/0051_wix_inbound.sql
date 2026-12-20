CREATE TABLE wix_inbound_products (
 site_id TEXT NOT NULL, wix_product_id TEXT NOT NULL, snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)),
 actor_id TEXT NOT NULL REFERENCES user_profiles(id), checked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(site_id,wix_product_id)
);
