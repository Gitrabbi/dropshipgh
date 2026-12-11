CREATE TABLE test_orders (
 id TEXT PRIMARY KEY NOT NULL,
 payment_reference TEXT NOT NULL UNIQUE REFERENCES payment_transactions(reference),
 checkout_id TEXT NOT NULL UNIQUE REFERENCES checkout_preparations(id),
 customer_id TEXT NOT NULL REFERENCES user_profiles(id),
 amount_pesewas INTEGER NOT NULL CHECK(amount_pesewas>0),
 snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)),
 status TEXT NOT NULL DEFAULT 'confirmed' CHECK(status='confirmed'),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX test_orders_customer ON test_orders(customer_id,created_at);
CREATE TABLE standard_checkout_quotes (
 quote_id TEXT PRIMARY KEY REFERENCES payment_quotes(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
