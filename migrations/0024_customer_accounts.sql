CREATE TABLE customer_addresses (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
 label TEXT NOT NULL,
 recipient TEXT NOT NULL,
 phone TEXT NOT NULL,
 region TEXT NOT NULL,
 locality TEXT NOT NULL,
 address TEXT NOT NULL,
 digital_address TEXT NOT NULL DEFAULT '',
 revision INTEGER NOT NULL DEFAULT 1,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX customer_addresses_owner ON customer_addresses(user_id,id);
CREATE TABLE customer_preferences (
 user_id TEXT PRIMARY KEY REFERENCES user_profiles(id) ON DELETE CASCADE,
 default_address_id TEXT REFERENCES customer_addresses(id) ON DELETE SET NULL,
 delivery_method TEXT NOT NULL DEFAULT 'delivery' CHECK(delivery_method IN ('delivery','pickup')),
 revision INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE customer_wishlist (
 user_id TEXT NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
 product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(user_id,product_id)
);
CREATE TABLE customer_email_verifications (
 token_hash TEXT PRIMARY KEY,
 user_id TEXT NOT NULL UNIQUE REFERENCES user_profiles(id) ON DELETE CASCADE,
 email TEXT NOT NULL,
 expires_at INTEGER NOT NULL
);
