-- Internal supplier research, independent of public catalogue offers.
CREATE TABLE sourcing_candidates (
 id TEXT PRIMARY KEY NOT NULL,
 request_id TEXT NOT NULL REFERENCES sourcing_requests(id),
 supplier_id TEXT NOT NULL REFERENCES suppliers(id),
 product_name TEXT NOT NULL CHECK(length(product_name) BETWEEN 1 AND 120),
 reference_url TEXT CHECK(reference_url IS NULL OR length(reference_url)<=2048),
 dispatch_country TEXT NOT NULL CHECK(length(dispatch_country)=2),
 unit_price_pesewas INTEGER NOT NULL CHECK(typeof(unit_price_pesewas)='integer' AND unit_price_pesewas BETWEEN 0 AND 100000000000),
 minimum_quantity INTEGER NOT NULL CHECK(typeof(minimum_quantity)='integer' AND minimum_quantity BETWEEN 1 AND 100000),
 available_quantity INTEGER CHECK(available_quantity IS NULL OR (typeof(available_quantity)='integer' AND available_quantity BETWEEN 0 AND 100000000)),
 delivery_min_days INTEGER,
 delivery_max_days INTEGER,
 notes TEXT NOT NULL DEFAULT '' CHECK(length(notes)<=2000),
 evidence TEXT NOT NULL DEFAULT '' CHECK(length(evidence)<=2000),
 status TEXT NOT NULL DEFAULT 'research' CHECK(status IN ('research','shortlisted','rejected','selected')),
 actor_id TEXT NOT NULL REFERENCES user_profiles(id),
 revision INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK((delivery_min_days IS NULL AND delivery_max_days IS NULL) OR (typeof(delivery_min_days)='integer' AND typeof(delivery_max_days)='integer' AND delivery_min_days BETWEEN 0 AND 3650 AND delivery_max_days BETWEEN delivery_min_days AND 3650))
);
CREATE INDEX idx_candidates_request ON sourcing_candidates(request_id,status,created_at);
CREATE UNIQUE INDEX idx_candidate_selected ON sourcing_candidates(request_id) WHERE status='selected';
CREATE TRIGGER candidate_audit_create AFTER INSERT ON sourcing_candidates
 BEGIN INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) VALUES(lower(hex(randomblob(16))),NEW.actor_id,'create','sourcing_candidates',NEW.id); END;
CREATE TRIGGER candidate_audit_update AFTER UPDATE OF revision ON sourcing_candidates WHEN NEW.revision>OLD.revision
 BEGIN INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,metadata_json) VALUES(lower(hex(randomblob(16))),NEW.actor_id,'update','sourcing_candidates',NEW.id,json_object('from',OLD.status,'to',NEW.status)); END;
-- A supplier losing verified status cannot retain a selected option.
CREATE TRIGGER candidate_supplier_unverify AFTER UPDATE OF verification_status,name,country_code ON suppliers
 WHEN NEW.verification_status<>'verified' OR NEW.name<>OLD.name OR NEW.country_code<>OLD.country_code
 BEGIN UPDATE sourcing_candidates SET status='shortlisted',revision=revision+1,updated_at=CURRENT_TIMESTAMP
 WHERE supplier_id=NEW.id AND status='selected'; END;
