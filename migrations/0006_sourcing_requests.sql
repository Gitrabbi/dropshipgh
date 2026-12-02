-- Private sourcing requests. No financial commitment or order is created.
CREATE TABLE sourcing_requests (
 id TEXT PRIMARY KEY NOT NULL,
 requester_id TEXT NOT NULL REFERENCES user_profiles(id),
 title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 120),
 description TEXT NOT NULL CHECK(length(description) BETWEEN 1 AND 3000),
 reference_url TEXT CHECK(reference_url IS NULL OR length(reference_url)<=2048),
 quantity INTEGER NOT NULL CHECK(typeof(quantity)='integer' AND quantity BETWEEN 1 AND 100000),
 budget_pesewas INTEGER CHECK(budget_pesewas IS NULL OR (typeof(budget_pesewas)='integer' AND budget_pesewas BETWEEN 0 AND 100000000000)),
 delivery_area TEXT NOT NULL CHECK(length(delivery_area) BETWEEN 1 AND 120),
 source_preference TEXT NOT NULL DEFAULT 'either' CHECK(source_preference IN ('local','international','either')),
 status TEXT NOT NULL DEFAULT 'submitted' CHECK(status IN ('submitted','reviewing','needs_information','sourcing','closed','cancelled')),
 customer_message TEXT NOT NULL DEFAULT '' CHECK(length(customer_message)<=2000),
 last_actor_id TEXT REFERENCES user_profiles(id),
 revision INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_sourcing_requester ON sourcing_requests(requester_id,created_at DESC,id);
CREATE INDEX idx_sourcing_status ON sourcing_requests(status,created_at DESC,id);
CREATE TRIGGER sourcing_audit_create AFTER INSERT ON sourcing_requests
 BEGIN INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) VALUES(lower(hex(randomblob(16))),NEW.requester_id,'submit','sourcing_requests',NEW.id); END;
CREATE TRIGGER sourcing_audit_update AFTER UPDATE OF revision ON sourcing_requests WHEN NEW.revision>OLD.revision
 BEGIN INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,metadata_json) VALUES(lower(hex(randomblob(16))),NEW.last_actor_id,'status_change','sourcing_requests',NEW.id,json_object('from',OLD.status,'to',NEW.status)); END;
