-- Private, bounded provider snapshots. A single JSON row permits atomic refresh
-- without destroying mappings or overwriting administrator-authored descriptions.
CREATE TABLE cj_import_details (
 import_id TEXT PRIMARY KEY NOT NULL REFERENCES product_imports(id),
 snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json) AND length(snapshot_json)<=500000),
 actor_id TEXT NOT NULL REFERENCES user_profiles(id),
 revision INTEGER NOT NULL DEFAULT 0,
 fetched_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE import_variant_mappings (
 import_id TEXT NOT NULL REFERENCES product_imports(id),
 external_variant_id TEXT NOT NULL,
 variant_id TEXT NOT NULL UNIQUE REFERENCES product_variants(id),
 PRIMARY KEY(import_id,external_variant_id)
);
CREATE TABLE product_images (
 id TEXT PRIMARY KEY NOT NULL,
 product_id TEXT NOT NULL REFERENCES products(id),
 source_url TEXT NOT NULL CHECK(length(source_url)<=2048),
 sort_order INTEGER NOT NULL CHECK(sort_order>=0),
 UNIQUE(product_id,source_url)
);
CREATE TRIGGER cj_detail_audit_create AFTER INSERT ON cj_import_details
 BEGIN INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) VALUES(lower(hex(randomblob(16))),NEW.actor_id,'enrich','product_imports',NEW.import_id); END;
CREATE TRIGGER cj_detail_audit_update AFTER UPDATE ON cj_import_details
 BEGIN INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) VALUES(lower(hex(randomblob(16))),NEW.actor_id,'refresh_details','product_imports',NEW.import_id); END;
