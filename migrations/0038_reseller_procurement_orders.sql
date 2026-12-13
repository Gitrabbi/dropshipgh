-- Preparation only: no funds, purchase orders, supplier dispatch or stock commitments.
CREATE TABLE reseller_procurement_cases (
 id TEXT PRIMARY KEY NOT NULL,
 quote_id TEXT NOT NULL UNIQUE REFERENCES reseller_quotations(id),
 status TEXT NOT NULL DEFAULT 'review_pending' CHECK(status IN ('review_pending','supplier_reconfirmed','payment_preparation','cancelled')),
 revision INTEGER NOT NULL DEFAULT 1,
 actor_id TEXT NOT NULL REFERENCES user_profiles(id),
 customer_update TEXT NOT NULL DEFAULT '' CHECK(length(customer_update)<=1000),
 review_evidence TEXT NOT NULL DEFAULT '' CHECK(length(review_evidence)<=2000),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE VIEW reseller_procurement_ready AS
SELECT q.id AS quote_id FROM reseller_quotations q
JOIN sourcing_requests r ON r.id=q.request_id JOIN sourcing_candidates c ON c.id=q.candidate_id AND c.request_id=r.id
JOIN sourcing_cost_estimates e ON e.candidate_id=c.id JOIN suppliers s ON s.id=c.supplier_id
WHERE q.status='accepted' AND q.expires_at>unixepoch() AND r.status='sourcing' AND r.revision=q.request_revision
AND c.status='selected' AND c.revision=q.candidate_revision AND s.verification_status='verified'
AND c.minimum_quantity<=q.quantity AND c.available_quantity>=q.quantity
AND e.revision=q.estimate_revision AND e.candidate_revision=c.revision AND e.request_revision=r.revision;
CREATE TRIGGER reseller_case_insert_guard BEFORE INSERT ON reseller_procurement_cases
WHEN NEW.status<>'review_pending' OR NEW.revision<>1 OR NOT EXISTS(
 SELECT 1 FROM reseller_procurement_ready v JOIN reseller_quotations q ON q.id=v.quote_id
 JOIN sourcing_requests r ON r.id=q.request_id JOIN user_profiles u ON u.id=r.requester_id
 JOIN auth_credentials a ON a.user_id=u.id WHERE v.quote_id=NEW.quote_id AND u.id=NEW.actor_id AND u.status='active' AND a.email_verified_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'Accepted current quote and verified owner required'); END;
CREATE TRIGGER reseller_case_update_guard BEFORE UPDATE ON reseller_procurement_cases
WHEN NEW.id<>OLD.id OR NEW.quote_id<>OLD.quote_id OR NEW.created_at<>OLD.created_at OR NEW.revision<>OLD.revision+1
OR NOT EXISTS(SELECT 1 FROM user_profiles u JOIN auth_credentials a ON a.user_id=u.id WHERE u.id=NEW.actor_id AND u.status='active' AND a.email_verified_at IS NOT NULL)
OR NOT (
 (NEW.status='cancelled' AND OLD.status<>'cancelled' AND EXISTS(SELECT 1 FROM reseller_quotations q JOIN sourcing_requests r ON r.id=q.request_id WHERE q.id=OLD.quote_id AND (r.requester_id=NEW.actor_id OR EXISTS(SELECT 1 FROM user_roles WHERE user_id=NEW.actor_id AND role_id='admin'))))
 OR (((OLD.status='review_pending' AND NEW.status='supplier_reconfirmed') OR (OLD.status='supplier_reconfirmed' AND NEW.status='payment_preparation')) AND EXISTS(SELECT 1 FROM user_roles WHERE user_id=NEW.actor_id AND role_id='admin') AND EXISTS(SELECT 1 FROM reseller_procurement_ready WHERE quote_id=OLD.quote_id) AND length(trim(NEW.review_evidence))>0 AND length(trim(NEW.customer_update))>0)
)
BEGIN SELECT RAISE(ABORT,'Invalid procurement transition'); END;
CREATE TRIGGER reseller_case_audit_create AFTER INSERT ON reseller_procurement_cases BEGIN
 INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) VALUES(lower(hex(randomblob(16))),NEW.actor_id,'create','reseller_procurement_cases',NEW.id); END;
CREATE TRIGGER reseller_case_audit_update AFTER UPDATE ON reseller_procurement_cases BEGIN
 INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,metadata_json) VALUES(lower(hex(randomblob(16))),NEW.actor_id,NEW.status,'reseller_procurement_cases',NEW.id,json_object('revision',NEW.revision,'evidence',NEW.review_evidence,'customer_update',NEW.customer_update)); END;
CREATE TRIGGER reseller_case_no_delete BEFORE DELETE ON reseller_procurement_cases BEGIN SELECT RAISE(ABORT,'Procurement history retained'); END;
CREATE VIEW reseller_procurement_current AS SELECT p.*,CASE WHEN p.status<>'cancelled' AND v.quote_id IS NULL THEN 'review_required' ELSE p.status END AS effective_status FROM reseller_procurement_cases p LEFT JOIN reseller_procurement_ready v ON v.quote_id=p.quote_id;
