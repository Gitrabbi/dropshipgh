-- Simulation only. No payout instructions, bank accounts or real money.
CREATE TABLE marketplace_test_commission_policy (
 revision INTEGER PRIMARY KEY,
 rate_bps INTEGER NOT NULL CHECK(typeof(rate_bps)='integer' AND rate_bps BETWEEN 0 AND 10000),
 hold_days INTEGER NOT NULL CHECK(typeof(hold_days)='integer' AND hold_days BETWEEN 0 AND 90),
 actor_id TEXT REFERENCES user_profiles(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- Illustrative policy, not commercial terms.
INSERT INTO marketplace_test_commission_policy(revision,rate_bps,hold_days) VALUES(1,1000,7);
CREATE TRIGGER marketplace_test_policy_guard BEFORE INSERT ON marketplace_test_commission_policy
WHEN NEW.revision<>(SELECT COALESCE(MAX(revision),0)+1 FROM marketplace_test_commission_policy)
 OR NOT EXISTS(SELECT 1 FROM user_roles r JOIN user_profiles u ON u.id=r.user_id JOIN auth_credentials a ON a.user_id=u.id WHERE r.role_id='admin' AND u.id=NEW.actor_id AND u.status='active' AND a.email_verified_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'Invalid policy revision or administrator'); END;
CREATE TRIGGER marketplace_test_policy_audit AFTER INSERT ON marketplace_test_commission_policy
BEGIN INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,metadata_json) VALUES(lower(hex(randomblob(16))),NEW.actor_id,'test_policy','marketplace_test_commission_policy',CAST(NEW.revision AS TEXT),json_object('rate_bps',NEW.rate_bps,'hold_days',NEW.hold_days)); END;
CREATE TRIGGER marketplace_test_policy_no_update BEFORE UPDATE ON marketplace_test_commission_policy BEGIN SELECT RAISE(ABORT,'Policy is append only'); END;
CREATE TRIGGER marketplace_test_policy_no_delete BEFORE DELETE ON marketplace_test_commission_policy BEGIN SELECT RAISE(ABORT,'Policy is append only'); END;
CREATE TABLE marketplace_test_earnings (
 test_order_id TEXT NOT NULL,
 supplier_id TEXT NOT NULL,
 source_region TEXT NOT NULL,
 policy_revision INTEGER NOT NULL REFERENCES marketplace_test_commission_policy(revision),
 gross_pesewas INTEGER NOT NULL CHECK(gross_pesewas>=0),
 commission_pesewas INTEGER NOT NULL CHECK(commission_pesewas BETWEEN 0 AND gross_pesewas),
 net_pesewas INTEGER NOT NULL CHECK(net_pesewas=gross_pesewas-commission_pesewas),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(test_order_id,supplier_id,source_region),
 FOREIGN KEY(test_order_id,supplier_id,source_region) REFERENCES marketplace_test_seller_orders(test_order_id,supplier_id,source_region)
);
-- Only local approved marketplace vendors with verified test payments; exclude delivery and other charges.
CREATE TRIGGER marketplace_test_earnings_create AFTER INSERT ON marketplace_test_seller_orders
WHEN NEW.source_region='local' AND EXISTS(
 SELECT 1 FROM marketplace_vendors v JOIN suppliers s ON s.id=v.supplier_id
 JOIN test_orders t ON t.id=NEW.test_order_id JOIN payment_transactions p ON p.reference=t.payment_reference
 WHERE v.supplier_id=NEW.supplier_id AND v.status='approved' AND s.verification_status='verified' AND s.country_code='GH'
 AND p.mode='test' AND p.status='paid' AND p.verified_at IS NOT NULL AND p.provider_id IS NOT NULL
 AND p.amount_pesewas=t.amount_pesewas AND t.amount_pesewas>=NEW.subtotal_pesewas
)
BEGIN
 INSERT INTO marketplace_test_earnings(test_order_id,supplier_id,source_region,policy_revision,gross_pesewas,commission_pesewas,net_pesewas)
 SELECT NEW.test_order_id,NEW.supplier_id,NEW.source_region,p.revision,NEW.subtotal_pesewas,
 (NEW.subtotal_pesewas*p.rate_bps+5000)/10000,
 NEW.subtotal_pesewas-(NEW.subtotal_pesewas*p.rate_bps+5000)/10000
 FROM marketplace_test_commission_policy p ORDER BY p.revision DESC LIMIT 1;
END;
CREATE TRIGGER marketplace_test_earnings_no_update BEFORE UPDATE ON marketplace_test_earnings BEGIN SELECT RAISE(ABORT,'Earnings snapshot immutable'); END;
CREATE TRIGGER marketplace_test_earnings_no_delete BEFORE DELETE ON marketplace_test_earnings BEGIN SELECT RAISE(ABORT,'Earnings snapshot immutable'); END;
CREATE VIEW marketplace_test_earnings_status AS
SELECT e.*,p.rate_bps,p.hold_days,f.fulfilment_state,
 CASE WHEN f.fulfilment_state='cancelled' THEN 'cancelled'
 WHEN v.status<>'approved' OR s.verification_status<>'verified' OR s.country_code<>'GH' THEN 'restricted'
 WHEN f.fulfilment_state='delivered' AND datetime(f.fulfilment_updated_at,'+'||p.hold_days||' days')<=CURRENT_TIMESTAMP THEN 'eligible_for_review'
 WHEN f.fulfilment_state='delivered' THEN 'hold'
 ELSE 'pending' END AS settlement_state
FROM marketplace_test_earnings e JOIN marketplace_test_commission_policy p ON p.revision=e.policy_revision
JOIN marketplace_test_fulfilment_current f USING(test_order_id,supplier_id,source_region)
JOIN marketplace_vendors v ON v.supplier_id=e.supplier_id JOIN suppliers s ON s.id=e.supplier_id;
-- Existing test orders deliberately not backfilled: no historical commission terms were recorded.
