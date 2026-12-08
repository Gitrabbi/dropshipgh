CREATE TABLE payment_quotes (
 id TEXT PRIMARY KEY,
 checkout_id TEXT NOT NULL UNIQUE REFERENCES checkout_preparations(id),
 customer_id TEXT NOT NULL REFERENCES user_profiles(id),
 amount_pesewas INTEGER NOT NULL CHECK(amount_pesewas BETWEEN 1 AND 100000000000),
 review_note TEXT NOT NULL,
 approved_by TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 expires_at INTEGER NOT NULL
);
CREATE TABLE payment_transactions (
 reference TEXT PRIMARY KEY,
 quote_id TEXT NOT NULL UNIQUE REFERENCES payment_quotes(id),
 amount_pesewas INTEGER NOT NULL CHECK(amount_pesewas>0),
 currency TEXT NOT NULL DEFAULT 'GHS' CHECK(currency='GHS'),
 mode TEXT NOT NULL CHECK(mode='test'),
 status TEXT NOT NULL CHECK(status IN('initializing','pending','paid','review_required')),
 authorization_url TEXT,
 provider_id TEXT UNIQUE,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 verified_at TEXT
);
