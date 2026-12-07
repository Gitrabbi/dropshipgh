CREATE TABLE checkout_preparations (
 id TEXT PRIMARY KEY,
 customer_id TEXT NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
 request_key TEXT NOT NULL,
 snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)),
 subtotal_pesewas INTEGER NOT NULL CHECK(subtotal_pesewas>=0),
 local_delivery_pesewas INTEGER NOT NULL CHECK(local_delivery_pesewas>=0),
 estimated_total_pesewas INTEGER NOT NULL CHECK(estimated_total_pesewas>=subtotal_pesewas),
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN('draft','cancelled')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 expires_at INTEGER NOT NULL,
 UNIQUE(customer_id,request_key)
);
CREATE INDEX checkout_preparations_owner ON checkout_preparations(customer_id,created_at);
