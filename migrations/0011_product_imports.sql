-- Private staging register. No provider credentials, fabricated products or active offers.
CREATE TABLE product_imports (
 id TEXT PRIMARY KEY NOT NULL,
 provider TEXT NOT NULL CHECK(provider IN ('cj','aliexpress','other')),
 external_id TEXT NOT NULL CHECK(length(external_id) BETWEEN 1 AND 160),
 source_url TEXT NOT NULL CHECK(length(source_url) BETWEEN 1 AND 2048),
 title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
 description TEXT NOT NULL DEFAULT '' CHECK(length(description)<=4000),
 source_currency TEXT NOT NULL CHECK(source_currency IN ('USD','GHS','EUR','GBP','CNY')),
 source_price_minor INTEGER CHECK(source_price_minor IS NULL OR (typeof(source_price_minor)='integer' AND source_price_minor BETWEEN 0 AND 100000000000)),
 category_id TEXT REFERENCES categories(id),
 supplier_id TEXT REFERENCES suppliers(id),
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','reviewed','rejected','catalogue_draft')),
 review_notes TEXT NOT NULL DEFAULT '' CHECK(length(review_notes)<=2000),
 product_id TEXT UNIQUE REFERENCES products(id),
 origin TEXT NOT NULL DEFAULT 'manual' CHECK(origin IN ('manual','api')),
 revision INTEGER NOT NULL DEFAULT 0,
 actor_id TEXT NOT NULL REFERENCES user_profiles(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(provider,external_id),
 CHECK((status='catalogue_draft' AND product_id IS NOT NULL) OR (status<>'catalogue_draft' AND product_id IS NULL))
);
CREATE INDEX idx_import_status ON product_imports(status,updated_at DESC,id);
CREATE TRIGGER import_audit_insert AFTER INSERT ON product_imports
 BEGIN INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) VALUES(lower(hex(randomblob(16))),NEW.actor_id,'create','product_imports',NEW.id); END;
CREATE TRIGGER import_audit_update AFTER UPDATE OF revision ON product_imports WHEN NEW.revision>OLD.revision
 BEGIN INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,metadata_json) VALUES(lower(hex(randomblob(16))),NEW.actor_id,'update','product_imports',NEW.id,json_object('from',OLD.status,'to',NEW.status)); END;
