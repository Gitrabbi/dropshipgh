CREATE TABLE catalogue_fx (
 id INTEGER PRIMARY KEY CHECK(id=1),
 rate_decimal TEXT NOT NULL,
 basis TEXT NOT NULL,
 effective_date TEXT NOT NULL,
 revision INTEGER NOT NULL DEFAULT 0,
 actor_id TEXT NOT NULL REFERENCES user_profiles(id),
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE cj_variant_pricing (
 import_id TEXT NOT NULL REFERENCES cj_import_details(import_id),
 external_variant_id TEXT NOT NULL,
 snapshot_revision INTEGER NOT NULL,
 fx_revision INTEGER NOT NULL,
 usd_price TEXT NOT NULL,
 fx_rate TEXT NOT NULL,
 inputs_json TEXT NOT NULL CHECK(json_valid(inputs_json)),
 totals_json TEXT NOT NULL CHECK(json_valid(totals_json)),
 revision INTEGER NOT NULL DEFAULT 0,
 actor_id TEXT NOT NULL REFERENCES user_profiles(id),
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(import_id,external_variant_id)
);
CREATE TRIGGER catalogue_fx_audit_insert AFTER INSERT ON catalogue_fx BEGIN
 INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) VALUES(lower(hex(randomblob(16))),NEW.actor_id,'set_fx','catalogue_fx','1'); END;
CREATE TRIGGER catalogue_fx_audit_update AFTER UPDATE ON catalogue_fx BEGIN
 INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) VALUES(lower(hex(randomblob(16))),NEW.actor_id,'update_fx','catalogue_fx','1'); END;
CREATE TRIGGER variant_pricing_audit_insert AFTER INSERT ON cj_variant_pricing BEGIN
 INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,metadata_json) VALUES(lower(hex(randomblob(16))),NEW.actor_id,'price_variant','product_imports',NEW.import_id,json_object('vid',NEW.external_variant_id)); END;
CREATE TRIGGER variant_pricing_audit_update AFTER UPDATE ON cj_variant_pricing BEGIN
 INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,metadata_json) VALUES(lower(hex(randomblob(16))),NEW.actor_id,'reprice_variant','product_imports',NEW.import_id,json_object('vid',NEW.external_variant_id)); END;
