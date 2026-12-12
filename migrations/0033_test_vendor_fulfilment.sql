-- Append-only test simulation; does not authorize shipping or affect physical inventory.
CREATE TABLE marketplace_test_fulfilment_events (
 id TEXT PRIMARY KEY NOT NULL,
 test_order_id TEXT NOT NULL,
 supplier_id TEXT NOT NULL,
 source_region TEXT NOT NULL,
 actor_id TEXT NOT NULL REFERENCES user_profiles(id),
 revision INTEGER NOT NULL CHECK(typeof(revision)='integer' AND revision>=1),
 state TEXT NOT NULL CHECK(state IN ('accepted','processing','ready_for_dispatch','shipped','delivered','cancelled')),
 note TEXT NOT NULL DEFAULT '' CHECK(length(note)<=500),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(test_order_id,supplier_id,source_region) REFERENCES marketplace_test_seller_orders(test_order_id,supplier_id,source_region),
 UNIQUE(test_order_id,supplier_id,source_region,revision)
);
CREATE VIEW marketplace_test_fulfilment_current AS
SELECT o.test_order_id,o.supplier_id,o.source_region,
 COALESCE(e.state,'review_required') AS fulfilment_state,
 COALESCE(e.revision,0) AS fulfilment_revision,e.created_at AS fulfilment_updated_at
FROM marketplace_test_seller_orders o LEFT JOIN marketplace_test_fulfilment_events e
 ON e.test_order_id=o.test_order_id AND e.supplier_id=o.supplier_id AND e.source_region=o.source_region
 AND e.revision=(SELECT MAX(x.revision) FROM marketplace_test_fulfilment_events x
 WHERE x.test_order_id=o.test_order_id AND x.supplier_id=o.supplier_id AND x.source_region=o.source_region);
CREATE TRIGGER marketplace_test_fulfilment_guard BEFORE INSERT ON marketplace_test_fulfilment_events
WHEN NOT EXISTS(
 SELECT 1 FROM marketplace_test_fulfilment_current f
 JOIN marketplace_vendor_eligible_members m ON m.supplier_id=f.supplier_id
 JOIN auth_credentials a ON a.user_id=m.user_id
 JOIN test_orders t ON t.id=f.test_order_id
 JOIN payment_transactions p ON p.reference=t.payment_reference
 WHERE f.test_order_id=NEW.test_order_id AND f.supplier_id=NEW.supplier_id AND f.source_region=NEW.source_region
 AND m.user_id=NEW.actor_id AND a.email_verified_at IS NOT NULL
 AND p.mode='test' AND p.status='paid' AND p.verified_at IS NOT NULL AND p.provider_id IS NOT NULL
 AND NEW.revision=f.fulfilment_revision+1
 AND ((f.fulfilment_state='review_required' AND NEW.state IN ('accepted','cancelled'))
 OR (f.fulfilment_state='accepted' AND NEW.state IN ('processing','cancelled'))
 OR (f.fulfilment_state='processing' AND NEW.state IN ('ready_for_dispatch','cancelled'))
 OR (f.fulfilment_state='ready_for_dispatch' AND NEW.state IN ('shipped','cancelled'))
 OR (f.fulfilment_state='shipped' AND NEW.state='delivered'))
 AND (NEW.state<>'cancelled' OR length(trim(NEW.note))>0)
)
BEGIN SELECT RAISE(ABORT,'Invalid or unauthorized fulfilment transition'); END;
CREATE TRIGGER marketplace_test_fulfilment_audit AFTER INSERT ON marketplace_test_fulfilment_events
BEGIN
 INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,metadata_json)
 VALUES(lower(hex(randomblob(16))),NEW.actor_id,NEW.state,'marketplace_test_fulfilment_events',NEW.id,
 json_object('test_order_id',NEW.test_order_id,'supplier_id',NEW.supplier_id,'source_region',NEW.source_region,'revision',NEW.revision));
END;
CREATE TRIGGER marketplace_test_fulfilment_no_update BEFORE UPDATE ON marketplace_test_fulfilment_events
BEGIN SELECT RAISE(ABORT,'Fulfilment history is append only'); END;
CREATE TRIGGER marketplace_test_fulfilment_no_delete BEFORE DELETE ON marketplace_test_fulfilment_events
BEGIN SELECT RAISE(ABORT,'Fulfilment history is append only'); END;
