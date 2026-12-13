-- Simulation only. Never authorizes a supplier purchase or shipment.
CREATE TABLE together_test_procurement (
 campaign_id TEXT PRIMARY KEY REFERENCES together_payment_batches(campaign_id),
 quantity INTEGER NOT NULL CHECK(quantity>0),
 status TEXT NOT NULL DEFAULT 'prepared' CHECK(status IN ('prepared','ordered_test','in_transit_test','received_test','cancelled')),
 revision INTEGER NOT NULL DEFAULT 1,
 actor_id TEXT NOT NULL REFERENCES user_profiles(id),
 customer_update TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE together_test_distribution (
 campaign_id TEXT NOT NULL REFERENCES together_test_procurement(campaign_id),
 user_id TEXT NOT NULL,
 quantity INTEGER NOT NULL CHECK(quantity>0),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','ready_test','delivered_test')),
 revision INTEGER NOT NULL DEFAULT 1,
 actor_id TEXT NOT NULL REFERENCES user_profiles(id),
 PRIMARY KEY(campaign_id,user_id),
 FOREIGN KEY(campaign_id,user_id) REFERENCES together_allocations(campaign_id,user_id)
);
CREATE TRIGGER together_procurement_insert BEFORE INSERT ON together_test_procurement
WHEN NEW.status<>'prepared' OR NEW.revision<>1 OR NOT EXISTS(SELECT 1 FROM together_verified_admins WHERE id=NEW.actor_id)
OR NOT EXISTS(SELECT 1 FROM together_payment_summary p WHERE p.campaign_id=NEW.campaign_id AND p.deadline<=unixepoch() AND p.round_status='qualified' AND p.simulated_paid_units>=p.final_moq AND NEW.quantity=p.simulated_paid_units)
BEGIN SELECT RAISE(ABORT,'Closed test payment round must meet MOQ'); END;
CREATE TRIGGER together_distribution_insert BEFORE INSERT ON together_test_distribution
WHEN NEW.status<>'pending' OR NEW.revision<>1 OR NOT EXISTS(SELECT 1 FROM together_verified_admins WHERE id=NEW.actor_id)
OR NOT EXISTS(SELECT 1 FROM together_allocations a JOIN user_profiles u ON u.id=a.user_id JOIN auth_credentials x ON x.user_id=u.id WHERE a.campaign_id=NEW.campaign_id AND a.user_id=NEW.user_id AND a.quantity=NEW.quantity AND a.status='simulated_paid' AND u.status='active' AND x.email_verified_at IS NOT NULL AND EXISTS(SELECT 1 FROM user_roles WHERE user_id=u.id AND role_id='customer'))
BEGIN SELECT RAISE(ABORT,'Invalid test allocation'); END;
CREATE TRIGGER together_procurement_allocate AFTER INSERT ON together_test_procurement BEGIN
 INSERT INTO together_test_distribution(campaign_id,user_id,quantity,actor_id)
 SELECT a.campaign_id,a.user_id,a.quantity,NEW.actor_id FROM together_allocations a JOIN user_profiles u ON u.id=a.user_id JOIN auth_credentials x ON x.user_id=u.id WHERE a.campaign_id=NEW.campaign_id AND a.status='simulated_paid' AND u.status='active' AND x.email_verified_at IS NOT NULL AND EXISTS(SELECT 1 FROM user_roles WHERE user_id=u.id AND role_id='customer');
 INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) VALUES(lower(hex(randomblob(16))),NEW.actor_id,'prepare_test_procurement','together_test_procurement',NEW.campaign_id);
END;
CREATE TRIGGER together_procurement_update BEFORE UPDATE ON together_test_procurement
WHEN NEW.campaign_id<>OLD.campaign_id OR NEW.quantity<>OLD.quantity OR NEW.created_at<>OLD.created_at OR NEW.revision<>OLD.revision+1 OR length(trim(NEW.customer_update)) NOT BETWEEN 1 AND 1000 OR NOT EXISTS(SELECT 1 FROM together_verified_admins WHERE id=NEW.actor_id)
OR NOT ((OLD.status='prepared' AND NEW.status IN ('ordered_test','cancelled')) OR (OLD.status='ordered_test' AND NEW.status IN ('in_transit_test','cancelled')) OR (OLD.status='in_transit_test' AND NEW.status IN ('received_test','cancelled')))
OR (NEW.status<>'cancelled' AND NOT EXISTS(SELECT 1 FROM together_payment_summary p WHERE p.campaign_id=OLD.campaign_id AND p.round_status='qualified' AND p.simulated_paid_units=OLD.quantity AND p.simulated_paid_units>=p.final_moq))
BEGIN SELECT RAISE(ABORT,'Invalid simulated procurement transition'); END;
CREATE TRIGGER together_distribution_update BEFORE UPDATE ON together_test_distribution
WHEN NEW.campaign_id<>OLD.campaign_id OR NEW.user_id<>OLD.user_id OR NEW.quantity<>OLD.quantity OR NEW.revision<>OLD.revision+1 OR NOT EXISTS(SELECT 1 FROM together_verified_admins WHERE id=NEW.actor_id)
OR NOT ((OLD.status='pending' AND NEW.status='ready_test') OR (OLD.status='ready_test' AND NEW.status='delivered_test'))
OR NOT EXISTS(SELECT 1 FROM together_test_procurement p JOIN together_payment_summary s ON s.campaign_id=p.campaign_id WHERE p.campaign_id=OLD.campaign_id AND p.status='received_test' AND s.round_status='qualified' AND s.simulated_paid_units=p.quantity)
BEGIN SELECT RAISE(ABORT,'Distribution requires received test procurement'); END;
CREATE TRIGGER together_procurement_audit AFTER UPDATE ON together_test_procurement BEGIN
 INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,metadata_json) VALUES(lower(hex(randomblob(16))),NEW.actor_id,NEW.status,'together_test_procurement',NEW.campaign_id,json_object('update',NEW.customer_update)); END;
CREATE TRIGGER together_distribution_audit AFTER UPDATE ON together_test_distribution BEGIN
 INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,metadata_json) VALUES(lower(hex(randomblob(16))),NEW.actor_id,NEW.status,'together_test_distribution',NEW.campaign_id,json_object('participant',NEW.user_id,'quantity',NEW.quantity)); END;
CREATE TRIGGER together_procurement_no_delete BEFORE DELETE ON together_test_procurement BEGIN SELECT RAISE(ABORT,'History retained'); END;
CREATE TRIGGER together_distribution_no_delete BEFORE DELETE ON together_test_distribution BEGIN SELECT RAISE(ABORT,'History retained'); END;
