CREATE TABLE cj_monitor_settings (
 id INTEGER PRIMARY KEY CHECK(id=1),
 enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN(0,1)),
 interval_hours INTEGER NOT NULL DEFAULT 24 CHECK(interval_hours IN(6,12,24,48)),
 actor_id TEXT,
 revision INTEGER NOT NULL DEFAULT 1,
 lease_id TEXT,
 lease_until INTEGER NOT NULL DEFAULT 0,
 cooldown_until INTEGER NOT NULL DEFAULT 0,
 last_run_at TEXT
);
INSERT INTO cj_monitor_settings(id) VALUES(1);
CREATE TABLE cj_monitor_attempts (
 import_id TEXT PRIMARY KEY REFERENCES product_imports(id) ON DELETE CASCADE,
 attempted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 status TEXT NOT NULL CHECK(status IN('success','failed','throttled')),
 message TEXT NOT NULL,
 retry_at INTEGER NOT NULL DEFAULT 0
);
