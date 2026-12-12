CREATE TABLE marketplace_vendor_listings (
 id TEXT PRIMARY KEY NOT NULL,
 vendor_id TEXT NOT NULL REFERENCES marketplace_vendors(id),
 category_id TEXT NOT NULL REFERENCES categories(id),
 product_name TEXT NOT NULL CHECK(length(trim(product_name)) BETWEEN 1 AND 120),
 description TEXT NOT NULL CHECK(length(description)<=5000),
 variant_label TEXT NOT NULL CHECK(length(trim(variant_label)) BETWEEN 1 AND 120),
 seller_sku TEXT NOT NULL CHECK(length(trim(seller_sku)) BETWEEN 1 AND 100),
 image_reference TEXT NOT NULL DEFAULT '' CHECK(length(image_reference)<=2048),
 price_pesewas INTEGER NOT NULL CHECK(typeof(price_pesewas)='integer' AND price_pesewas BETWEEN 1 AND 100000000),
 stock_quantity INTEGER NOT NULL CHECK(typeof(stock_quantity)='integer' AND stock_quantity BETWEEN 0 AND 1000000),
 delivery_min_days INTEGER NOT NULL CHECK(typeof(delivery_min_days)='integer' AND delivery_min_days BETWEEN 0 AND 90),
 delivery_max_days INTEGER NOT NULL CHECK(typeof(delivery_max_days)='integer' AND delivery_max_days BETWEEN delivery_min_days AND 90),
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted','accepted','rejected')),
 revision INTEGER NOT NULL DEFAULT 1,
 actor_id TEXT NOT NULL REFERENCES user_profiles(id),
 reviewed_by TEXT REFERENCES user_profiles(id),
 review_note TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(vendor_id,seller_sku)
);
CREATE INDEX marketplace_listing_vendor ON marketplace_vendor_listings(vendor_id,updated_at);
CREATE INDEX marketplace_listing_status ON marketplace_vendor_listings(status,updated_at);
CREATE TRIGGER marketplace_listing_create_guard BEFORE INSERT ON marketplace_vendor_listings
WHEN NEW.status<>'draft' OR NOT EXISTS(SELECT 1 FROM marketplace_vendor_eligible_members WHERE vendor_id=NEW.vendor_id AND user_id=NEW.actor_id)
BEGIN SELECT RAISE(ABORT,'Vendor access required'); END;
CREATE TRIGGER marketplace_listing_update_guard BEFORE UPDATE ON marketplace_vendor_listings
WHEN NEW.vendor_id<>OLD.vendor_id OR NEW.revision<>OLD.revision+1 OR NOT (
 (OLD.status IN ('draft','rejected') AND NEW.status IN ('draft','submitted') AND EXISTS(SELECT 1 FROM marketplace_vendor_eligible_members WHERE vendor_id=NEW.vendor_id AND user_id=NEW.actor_id))
 OR (OLD.status='submitted' AND NEW.status IN ('accepted','rejected') AND NEW.reviewed_by=NEW.actor_id AND EXISTS(SELECT 1 FROM user_roles r JOIN user_profiles u ON u.id=r.user_id JOIN auth_credentials c ON c.user_id=u.id WHERE r.user_id=NEW.actor_id AND r.role_id='admin' AND u.status='active' AND c.email_verified_at IS NOT NULL))
)
BEGIN SELECT RAISE(ABORT,'Invalid listing transition'); END;
CREATE TRIGGER marketplace_listing_audit_create AFTER INSERT ON marketplace_vendor_listings BEGIN
 INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) VALUES(lower(hex(randomblob(16))),NEW.actor_id,'create','marketplace_vendor_listings',NEW.id);
END;
CREATE TRIGGER marketplace_listing_audit_update AFTER UPDATE ON marketplace_vendor_listings BEGIN
 INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,metadata_json) VALUES(lower(hex(randomblob(16))),NEW.actor_id,NEW.status,'marketplace_vendor_listings',NEW.id,json_object('revision',NEW.revision));
END;
