ALTER TABLE wix_inbound_products ADD COLUMN published INTEGER NOT NULL DEFAULT 0 CHECK(published IN (0,1));
ALTER TABLE wix_inbound_products ADD COLUMN delivery_evidence TEXT NOT NULL DEFAULT '';
ALTER TABLE wix_inbound_products ADD COLUMN approved_at TEXT;
