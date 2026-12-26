ALTER TABLE wix_inbound_products ADD COLUMN sync_attempt_at TEXT;
ALTER TABLE wix_inbound_products ADD COLUMN sync_status TEXT NOT NULL DEFAULT 'pending';
CREATE INDEX wix_inbound_monitor_idx ON wix_inbound_products(site_id,published,sync_attempt_at);
