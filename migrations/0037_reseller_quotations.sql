-- Non-binding procurement quotations; no payment, inventory reservation or supplier order.
CREATE TABLE reseller_quotations (
 id TEXT PRIMARY KEY NOT NULL,
 request_id TEXT NOT NULL REFERENCES sourcing_requests(id),
 candidate_id TEXT NOT NULL REFERENCES sourcing_candidates(id),
 candidate_revision INTEGER NOT NULL,
 request_revision INTEGER NOT NULL,
 estimate_revision INTEGER NOT NULL,
 quantity INTEGER NOT NULL CHECK(typeof(quantity)='integer' AND quantity BETWEEN 2 AND 100000),
 product_name TEXT NOT NULL,
 dispatch_country TEXT NOT NULL,
 delivery_min_days INTEGER NOT NULL,
 delivery_max_days INTEGER NOT NULL CHECK(delivery_max_days>=delivery_min_days),
 total_pesewas INTEGER NOT NULL CHECK(typeof(total_pesewas)='integer' AND total_pesewas BETWEEN 1 AND 100000000000),
 customer_tax_pesewas INTEGER NOT NULL CHECK(customer_tax_pesewas BETWEEN 0 AND total_pesewas),
 customer_note TEXT NOT NULL CHECK(length(customer_note) BETWEEN 1 AND 2000),
 issued_by TEXT NOT NULL REFERENCES user_profiles(id),
 expires_at INTEGER NOT NULL,
 status TEXT NOT NULL DEFAULT 'issued' CHECK(status IN ('issued','accepted','declined','withdrawn')),
 revision INTEGER NOT NULL DEFAULT 1,
 decision_by TEXT REFERENCES user_profiles(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX reseller_one_open_quote ON reseller_quotations(request_id) WHERE status IN ('issued','accepted');
CREATE INDEX reseller_quotes_request ON reseller_quotations(request_id,created_at);
CREATE TRIGGER reseller_quote_issue_guard BEFORE INSERT ON reseller_quotations
WHEN NEW.status<>'issued' OR NEW.revision<>1 OR NEW.decision_by IS NOT NULL OR NEW.expires_at<=unixepoch() OR NEW.expires_at>unixepoch()+2592000
OR NOT EXISTS(
 SELECT 1 FROM sourcing_requests r JOIN sourcing_candidates c ON c.request_id=r.id
 JOIN sourcing_cost_estimates e ON e.candidate_id=c.id JOIN suppliers s ON s.id=c.supplier_id
 JOIN user_roles u ON u.user_id=NEW.issued_by AND u.role_id='admin'
 JOIN user_profiles p ON p.id=u.user_id JOIN auth_credentials a ON a.user_id=p.id
 WHERE r.id=NEW.request_id AND r.request_kind='bulk_reseller' AND r.status='sourcing'
 AND c.id=NEW.candidate_id AND c.status='selected' AND s.verification_status='verified'
 AND length(trim(c.evidence))>0 AND c.minimum_quantity<=r.quantity AND c.available_quantity>=r.quantity
 AND c.delivery_min_days IS NOT NULL AND c.delivery_max_days IS NOT NULL
 AND (r.source_preference='either' OR r.source_preference=CASE WHEN c.dispatch_country='GH' THEN 'local' ELSE 'international' END)
 AND e.candidate_revision=c.revision AND e.request_revision=r.revision AND e.quantity=r.quantity AND e.unit_price_pesewas=c.unit_price_pesewas
 AND NEW.candidate_revision=c.revision AND NEW.request_revision=r.revision AND NEW.estimate_revision=e.revision
 AND NEW.quantity=r.quantity AND NEW.product_name=c.product_name AND NEW.dispatch_country=c.dispatch_country
 AND NEW.delivery_min_days=c.delivery_min_days AND NEW.delivery_max_days=c.delivery_max_days
 AND NEW.total_pesewas=json_extract(e.totals_json,'$.selling_pesewas')
 AND NEW.customer_tax_pesewas=json_extract(e.totals_json,'$.customer_tax_pesewas')
 AND p.status='active' AND a.email_verified_at IS NOT NULL
)
BEGIN SELECT RAISE(ABORT,'Quote basis is stale or supplier not eligible'); END;
CREATE VIEW reseller_quote_current AS
SELECT q.*, CASE WHEN q.status='issued' AND q.expires_at<=unixepoch() THEN 'expired'
 WHEN q.status='issued' AND NOT EXISTS(
 SELECT 1 FROM sourcing_requests r JOIN sourcing_candidates c ON c.request_id=r.id JOIN sourcing_cost_estimates e ON e.candidate_id=c.id JOIN suppliers s ON s.id=c.supplier_id
 WHERE r.id=q.request_id AND r.status='sourcing' AND r.revision=q.request_revision AND c.id=q.candidate_id AND c.revision=q.candidate_revision AND c.status='selected'
 AND s.verification_status='verified' AND c.minimum_quantity<=q.quantity AND c.available_quantity>=q.quantity
 AND e.revision=q.estimate_revision AND e.candidate_revision=c.revision AND e.request_revision=r.revision
 ) THEN 'stale' ELSE q.status END AS effective_status FROM reseller_quotations q;
CREATE TRIGGER reseller_quote_decision_guard BEFORE UPDATE ON reseller_quotations
WHEN NEW.id<>OLD.id OR NEW.request_id<>OLD.request_id OR NEW.candidate_id<>OLD.candidate_id
 OR NEW.candidate_revision<>OLD.candidate_revision OR NEW.request_revision<>OLD.request_revision OR NEW.estimate_revision<>OLD.estimate_revision
 OR NEW.quantity<>OLD.quantity OR NEW.product_name<>OLD.product_name OR NEW.dispatch_country<>OLD.dispatch_country
 OR NEW.delivery_min_days<>OLD.delivery_min_days OR NEW.delivery_max_days<>OLD.delivery_max_days
 OR NEW.total_pesewas<>OLD.total_pesewas OR NEW.customer_tax_pesewas<>OLD.customer_tax_pesewas OR NEW.customer_note<>OLD.customer_note
 OR NEW.issued_by<>OLD.issued_by OR NEW.expires_at<>OLD.expires_at OR NEW.created_at<>OLD.created_at OR NEW.revision<>OLD.revision+1
 OR NOT (
 (OLD.status='issued' AND NEW.status IN ('accepted','declined') AND EXISTS(
 SELECT 1 FROM sourcing_requests r JOIN user_profiles p ON p.id=r.requester_id JOIN auth_credentials a ON a.user_id=p.id
 WHERE r.id=OLD.request_id AND r.requester_id=NEW.decision_by AND p.status='active' AND a.email_verified_at IS NOT NULL
 ) AND (NEW.status='declined' OR EXISTS(SELECT 1 FROM reseller_quote_current q WHERE q.id=OLD.id AND q.effective_status='issued')))
 OR (OLD.status IN ('issued','accepted') AND NEW.status='withdrawn' AND EXISTS(
 SELECT 1 FROM user_roles u JOIN user_profiles p ON p.id=u.user_id JOIN auth_credentials a ON a.user_id=p.id WHERE u.user_id=NEW.decision_by AND u.role_id='admin' AND p.status='active' AND a.email_verified_at IS NOT NULL))
 )
BEGIN SELECT RAISE(ABORT,'Invalid quote decision'); END;
CREATE TRIGGER reseller_quote_audit_issue AFTER INSERT ON reseller_quotations BEGIN
 INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,metadata_json) VALUES(lower(hex(randomblob(16))),NEW.issued_by,'issue','reseller_quotations',NEW.id,json_object('total_pesewas',NEW.total_pesewas,'quantity',NEW.quantity)); END;
CREATE TRIGGER reseller_quote_audit_decision AFTER UPDATE ON reseller_quotations BEGIN
 INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,metadata_json) VALUES(lower(hex(randomblob(16))),NEW.decision_by,NEW.status,'reseller_quotations',NEW.id,json_object('revision',NEW.revision)); END;
CREATE TRIGGER reseller_quote_no_delete BEFORE DELETE ON reseller_quotations BEGIN SELECT RAISE(ABORT,'Quotation history retained'); END;
