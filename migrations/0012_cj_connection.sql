-- Encrypted token cache only. API key stays in Worker secrets.
CREATE TABLE cj_connection (
 id INTEGER PRIMARY KEY CHECK(id=1),
 encrypted_tokens TEXT,
 key_fingerprint TEXT,
 access_expires_at INTEGER,
 refresh_expires_at INTEGER,
 checked_at INTEGER,
 sandbox INTEGER CHECK(sandbox IS NULL OR sandbox IN (0,1)),
 lease_id TEXT,
 lease_until INTEGER NOT NULL DEFAULT 0,
 retry_after INTEGER NOT NULL DEFAULT 0,
 last_error TEXT
);
INSERT INTO cj_connection(id) VALUES(1);
