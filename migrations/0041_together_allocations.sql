-- Simulation only. No payment provider integration or real financial obligation.
CREATE TABLE together_payment_batches (
 campaign_id TEXT PRIMARY KEY REFERENCES together_rounds(campaign_id),
 deadline INTEGER NOT NULL,
 actor_id TEXT NOT NULL REFERENCES user_profiles(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE together_allocations (
 campaign_id TEXT NOT NULL REFERENCES together_payment_batches(campaign_id),
 user_id TEXT NOT NULL REFERENCES user_profiles(id),
 quantity INTEGER NOT NULL CHECK(typeof(quantity)='integer' AND quantity>0),
 unit_pesewas INTEGER NOT NULL CHECK(unit_pesewas>0),
 amount_pesewas INTEGER NOT NULL CHECK(amount_pesewas=quantity*unit_pesewas),
 status TEXT NOT NULL DEFAULT 'awaiting_test_payment' CHECK(status IN ('awaiting_test_payment','simulated_paid','declined')),
 revision INTEGER NOT NULL DEFAULT 1,
 actor_id TEXT REFERENCES user_profiles(id),
 PRIMARY KEY(campaign_id,user_id)
);
CREATE TRIGGER together_batch_guard BEFORE INSERT ON together_payment_batches
WHEN NEW.deadline<=unixepoch() OR NEW.deadline>unixepoch()+2592000 OR NOT EXISTS(SELECT 1 FROM together_verified_admins WHERE id=NEW.actor_id)
OR NOT EXISTS(SELECT 1 FROM together_round_summary WHERE campaign_id=NEW.campaign_id AND effective_status='qualified' AND confirmed_units BETWEEN final_moq AND supplier_capacity)
BEGIN SELECT RAISE(ABORT,'Qualified group with current MOQ required'); END;
CREATE TRIGGER together_allocation_guard BEFORE INSERT ON together_allocations
WHEN NEW.status<>'awaiting_test_payment' OR NEW.revision<>1 OR NOT EXISTS(
 SELECT 1 FROM together_confirmations j JOIN together_round_summary r ON r.campaign_id=j.campaign_id
 JOIN user_profiles u ON u.id=j.user_id JOIN auth_credentials a ON a.user_id=u.id
 WHERE j.campaign_id=NEW.campaign_id AND j.user_id=NEW.user_id AND j.quantity=NEW.quantity
 AND r.effective_status='qualified' AND r.final_unit_pesewas=NEW.unit_pesewas
 AND u.status='active' AND a.email_verified_at IS NOT NULL AND EXISTS(SELECT 1 FROM user_roles WHERE user_id=u.id AND role_id='customer'))
BEGIN SELECT RAISE(ABORT,'Invalid allocation'); END;
CREATE TRIGGER together_batch_allocate AFTER INSERT ON together_payment_batches BEGIN
 INSERT INTO together_allocations(campaign_id,user_id,quantity,unit_pesewas,amount_pesewas)
 SELECT j.campaign_id,j.user_id,j.quantity,r.final_unit_pesewas,j.quantity*r.final_unit_pesewas
 FROM together_confirmations j JOIN together_rounds r ON r.campaign_id=j.campaign_id JOIN user_profiles u ON u.id=j.user_id JOIN auth_credentials a ON a.user_id=u.id
 WHERE j.campaign_id=NEW.campaign_id AND j.quantity>0 AND u.status='active' AND a.email_verified_at IS NOT NULL AND EXISTS(SELECT 1 FROM user_roles WHERE user_id=u.id AND role_id='customer');
 INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) VALUES(lower(hex(randomblob(16))),NEW.actor_id,'prepare_test_allocations','together_payment_batches',NEW.campaign_id);
END;
CREATE TRIGGER together_allocation_update BEFORE UPDATE ON together_allocations
WHEN NEW.campaign_id<>OLD.campaign_id OR NEW.user_id<>OLD.user_id OR NEW.quantity<>OLD.quantity OR NEW.unit_pesewas<>OLD.unit_pesewas OR NEW.amount_pesewas<>OLD.amount_pesewas OR NEW.revision<>OLD.revision+1 OR OLD.status<>'awaiting_test_payment'
OR NOT EXISTS(SELECT 1 FROM together_payment_batches b JOIN together_round_summary r ON r.campaign_id=b.campaign_id WHERE b.campaign_id=OLD.campaign_id AND b.deadline>unixepoch() AND r.effective_status='qualified')
OR NOT ((NEW.status='simulated_paid' AND EXISTS(SELECT 1 FROM together_verified_admins WHERE id=NEW.actor_id)) OR (NEW.status='declined' AND NEW.actor_id=OLD.user_id AND EXISTS(SELECT 1 FROM user_profiles u JOIN auth_credentials a ON a.user_id=u.id WHERE u.id=NEW.actor_id AND u.status='active' AND a.email_verified_at IS NOT NULL)))
BEGIN SELECT RAISE(ABORT,'Invalid simulated payment transition'); END;
CREATE TRIGGER together_allocation_audit AFTER UPDATE ON together_allocations BEGIN
 INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,metadata_json) VALUES(lower(hex(randomblob(16))),NEW.actor_id,NEW.status,'together_allocations',NEW.campaign_id,json_object('participant',NEW.user_id,'amount_pesewas',NEW.amount_pesewas)); END;
CREATE VIEW together_payment_summary AS
SELECT b.*,r.final_moq,r.effective_status AS round_status,
 COALESCE((SELECT sum(quantity) FROM together_allocations WHERE campaign_id=b.campaign_id),0) AS allocated_units,
 COALESCE((SELECT sum(amount_pesewas) FROM together_allocations WHERE campaign_id=b.campaign_id),0) AS allocated_pesewas,
 COALESCE((SELECT sum(j.quantity) FROM together_allocations j JOIN user_profiles u ON u.id=j.user_id JOIN auth_credentials a ON a.user_id=u.id WHERE j.campaign_id=b.campaign_id AND j.status='simulated_paid' AND u.status='active' AND a.email_verified_at IS NOT NULL AND EXISTS(SELECT 1 FROM user_roles WHERE user_id=u.id AND role_id='customer')),0) AS simulated_paid_units,
 COALESCE((SELECT sum(amount_pesewas) FROM together_allocations WHERE campaign_id=b.campaign_id AND status='simulated_paid'),0) AS simulated_paid_pesewas
FROM together_payment_batches b JOIN together_round_summary r ON r.campaign_id=b.campaign_id;
CREATE TRIGGER together_batch_no_update BEFORE UPDATE ON together_payment_batches BEGIN SELECT RAISE(ABORT,'Batch immutable'); END;
CREATE TRIGGER together_batch_no_delete BEFORE DELETE ON together_payment_batches BEGIN SELECT RAISE(ABORT,'Batch retained'); END;
CREATE TRIGGER together_allocation_no_delete BEFORE DELETE ON together_allocations BEGIN SELECT RAISE(ABORT,'Allocation retained'); END;
