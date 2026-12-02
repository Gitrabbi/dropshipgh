-- Internal estimate snapshots; never a customer quotation or a tax assessment.
CREATE TABLE sourcing_cost_estimates (
 candidate_id TEXT PRIMARY KEY NOT NULL REFERENCES sourcing_candidates(id),
 candidate_revision INTEGER NOT NULL,
 request_revision INTEGER NOT NULL,
 quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 100000),
 unit_price_pesewas INTEGER NOT NULL CHECK(unit_price_pesewas>=0),
 inputs_json TEXT NOT NULL CHECK(json_valid(inputs_json)),
 totals_json TEXT NOT NULL CHECK(json_valid(totals_json)),
 revision INTEGER NOT NULL DEFAULT 0,
 actor_id TEXT NOT NULL REFERENCES user_profiles(id),
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TRIGGER truecost_audit_create AFTER INSERT ON sourcing_cost_estimates
 BEGIN INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) VALUES(lower(hex(randomblob(16))),NEW.actor_id,'create','sourcing_cost_estimates',NEW.candidate_id); END;
CREATE TRIGGER truecost_audit_update AFTER UPDATE ON sourcing_cost_estimates
 BEGIN INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) VALUES(lower(hex(randomblob(16))),NEW.actor_id,'update','sourcing_cost_estimates',NEW.candidate_id); END;
