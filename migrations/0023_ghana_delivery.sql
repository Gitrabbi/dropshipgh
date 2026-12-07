CREATE TABLE gh_delivery_options (
 id TEXT PRIMARY KEY,
 region TEXT NOT NULL,
 locality TEXT NOT NULL,
 name TEXT NOT NULL,
 method TEXT NOT NULL CHECK(method IN('delivery','pickup')),
 fee_pesewas INTEGER NOT NULL CHECK(fee_pesewas BETWEEN 0 AND 100000000000),
 min_days INTEGER NOT NULL CHECK(min_days BETWEEN 0 AND 365),
 max_days INTEGER NOT NULL CHECK(max_days BETWEEN min_days AND 365),
 pickup_address TEXT NOT NULL DEFAULT '',
 notes TEXT NOT NULL DEFAULT '',
 active INTEGER NOT NULL DEFAULT 0 CHECK(active IN(0,1)),
 revision INTEGER NOT NULL DEFAULT 1,
 actor_id TEXT NOT NULL,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK(method='delivery' OR length(trim(pickup_address))>0)
);
CREATE INDEX gh_delivery_region ON gh_delivery_options(region,active,locality);
