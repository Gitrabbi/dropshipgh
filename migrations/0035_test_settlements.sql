-- Test only; no payment provider transfer or actual payout.
CREATE TABLE marketplace_test_settlements (
 id TEXT PRIMARY KEY,
 test_order_id TEXT NOT NULL,
 supplier_id TEXT NOT NULL,
 source_region TEXT NOT NULL,
 amount_pesewas INTEGER NOT NULL CHECK(amount_pesewas>0),
 requested_by TEXT NOT NULL REFERENCES user_profiles(id),
 status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','approved','rejected','simulated_paid')),
 revision INTEGER NOT NULL DEFAULT 1,
 reviewed_by TEXT REFERENCES user_profiles(id),
 note TEXT NOT NULL DEFAULT '',
 simulated_reference TEXT UNIQUE,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(test_order_id,supplier_id,source_region) REFERENCES marketplace_test_earnings(test_order_id,supplier_id,source_region),
 UNIQUE(test_order_id,supplier_id,source_region)
);
CREATE TRIGGER marketplace_test_settlement_request_guard BEFORE INSERT ON marketplace_test_settlements
WHEN NEW.status<>'requested' OR NEW.revision<>1 OR NEW.reviewed_by IS NOT NULL OR NEW.simulated_reference IS NOT NULL OR NOT EXISTS(
 SELECT 1 FROM marketplace_test_earnings_status e JOIN marketplace_vendor_eligible_members m ON m.supplier_id=e.supplier_id
 JOIN auth_credentials a ON a.user_id=m.user_id
 WHERE e.test_order_id=NEW.test_order_id AND e.supplier_id=NEW.supplier_id AND e.source_region=NEW.source_region
 AND e.settlement_state='eligible_for_review' AND e.net_pesewas=NEW.amount_pesewas AND m.user_id=NEW.requested_by AND a.email_verified_at IS NOT NULL
)
BEGIN SELECT RAISE(ABORT,'Settlement not eligible'); END;
CREATE TRIGGER marketplace_test_settlement_review_guard BEFORE UPDATE ON marketplace_test_settlements
WHEN NEW.id<>OLD.id OR NEW.test_order_id<>OLD.test_order_id OR NEW.supplier_id<>OLD.supplier_id OR NEW.source_region<>OLD.source_region
 OR NEW.amount_pesewas<>OLD.amount_pesewas OR NEW.requested_by<>OLD.requested_by OR NEW.created_at<>OLD.created_at
 OR NEW.revision<>OLD.revision+1 OR length(trim(NEW.note))=0 OR length(NEW.note)>500
 OR NEW.reviewed_by=NEW.requested_by OR NOT EXISTS(SELECT 1 FROM user_roles r JOIN user_profiles u ON u.id=r.user_id JOIN auth_credentials a ON a.user_id=u.id WHERE r.role_id='admin' AND u.id=NEW.reviewed_by AND u.status='active' AND a.email_verified_at IS NOT NULL)
 OR NOT ((OLD.status='requested' AND NEW.status IN ('approved','rejected')) OR (OLD.status='approved' AND NEW.status IN ('simulated_paid','rejected')))
 OR (NEW.status IN ('approved','simulated_paid') AND NOT EXISTS(SELECT 1 FROM marketplace_test_earnings_status e WHERE e.test_order_id=NEW.test_order_id AND e.supplier_id=NEW.supplier_id AND e.source_region=NEW.source_region AND e.settlement_state='eligible_for_review' AND e.net_pesewas=NEW.amount_pesewas))
 OR (NEW.status='simulated_paid' AND (NEW.simulated_reference IS NULL OR NEW.simulated_reference NOT LIKE 'SIM-%'))
 OR (NEW.status<>'simulated_paid' AND NEW.simulated_reference IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'Invalid test settlement review'); END;
CREATE TRIGGER marketplace_test_settlement_audit_insert AFTER INSERT ON marketplace_test_settlements
BEGIN INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,metadata_json) VALUES(lower(hex(randomblob(16))),NEW.requested_by,'requested','marketplace_test_settlements',NEW.id,json_object('amount_pesewas',NEW.amount_pesewas)); END;
CREATE TRIGGER marketplace_test_settlement_audit_update AFTER UPDATE ON marketplace_test_settlements
BEGIN INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,metadata_json) VALUES(lower(hex(randomblob(16))),NEW.reviewed_by,NEW.status,'marketplace_test_settlements',NEW.id,json_object('amount_pesewas',NEW.amount_pesewas,'note',NEW.note,'reference',NEW.simulated_reference,'revision',NEW.revision)); END;
CREATE TRIGGER marketplace_test_settlement_no_delete BEFORE DELETE ON marketplace_test_settlements BEGIN SELECT RAISE(ABORT,'Settlement records retained'); END;
CREATE VIEW marketplace_test_settlement_reconciliation AS
SELECT e.*,s.id AS settlement_id,s.status AS request_status,s.revision AS request_revision,s.simulated_reference,s.note,
 CASE WHEN s.status='simulated_paid' THEN 'simulated_paid' WHEN s.status='rejected' THEN 'rejected'
 WHEN e.settlement_state<>'eligible_for_review' THEN e.settlement_state
 WHEN s.status='approved' THEN 'approved' WHEN s.status='requested' THEN 'requested' ELSE e.settlement_state END AS reconciliation_state
FROM marketplace_test_earnings_status e LEFT JOIN marketplace_test_settlements s USING(test_order_id,supplier_id,source_region);
