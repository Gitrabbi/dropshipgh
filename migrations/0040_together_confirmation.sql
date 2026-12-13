-- Non-binding second-stage confirmation. No money or stock reservations.
CREATE TABLE together_rounds (
 campaign_id TEXT PRIMARY KEY REFERENCES together_campaigns(id),
 final_unit_pesewas INTEGER NOT NULL CHECK(typeof(final_unit_pesewas)='integer' AND final_unit_pesewas BETWEEN 1 AND 100000000),
 final_moq INTEGER NOT NULL CHECK(typeof(final_moq)='integer' AND final_moq BETWEEN 2 AND 100000),
 supplier_capacity INTEGER NOT NULL CHECK(typeof(supplier_capacity)='integer' AND supplier_capacity BETWEEN final_moq AND 100000),
 deadline INTEGER NOT NULL,
 terms TEXT NOT NULL CHECK(length(trim(terms)) BETWEEN 1 AND 2000),
 evidence TEXT NOT NULL CHECK(length(trim(evidence)) BETWEEN 1 AND 2000),
 status TEXT NOT NULL DEFAULT 'confirming' CHECK(status IN ('confirming','qualified','failed','cancelled')),
 revision INTEGER NOT NULL DEFAULT 1,
 actor_id TEXT NOT NULL REFERENCES user_profiles(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE together_confirmations (
 campaign_id TEXT NOT NULL REFERENCES together_rounds(campaign_id),
 user_id TEXT NOT NULL REFERENCES user_profiles(id),
 quantity INTEGER NOT NULL CHECK(typeof(quantity)='integer' AND quantity BETWEEN 0 AND 100000),
 revision INTEGER NOT NULL DEFAULT 1,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(campaign_id,user_id)
);
CREATE VIEW together_round_summary AS
SELECT r.*,c.title,c.moq AS initial_moq,c.capacity,c.supplier_id,
 COALESCE((SELECT sum(j.quantity) FROM together_confirmations j JOIN user_profiles u ON u.id=j.user_id JOIN auth_credentials a ON a.user_id=u.id WHERE j.campaign_id=r.campaign_id AND u.status='active' AND a.email_verified_at IS NOT NULL AND EXISTS(SELECT 1 FROM user_roles WHERE user_id=u.id AND role_id='customer')),0) AS confirmed_units,
 (SELECT count(*) FROM together_confirmations j JOIN user_profiles u ON u.id=j.user_id JOIN auth_credentials a ON a.user_id=u.id WHERE j.campaign_id=r.campaign_id AND j.quantity>0 AND u.status='active' AND a.email_verified_at IS NOT NULL AND EXISTS(SELECT 1 FROM user_roles WHERE user_id=u.id AND role_id='customer')) AS confirmed_participants,
 CASE WHEN r.status IN ('confirming','qualified') AND s.verification_status<>'verified' THEN 'review_required'
 WHEN r.status='confirming' AND r.deadline<=unixepoch() THEN 'confirmation_closed' ELSE r.status END AS effective_status
FROM together_rounds r JOIN together_campaigns c ON c.id=r.campaign_id JOIN suppliers s ON s.id=c.supplier_id;
CREATE TRIGGER together_round_insert BEFORE INSERT ON together_rounds
WHEN NEW.status<>'confirming' OR NEW.revision<>1 OR NEW.deadline<=unixepoch() OR NEW.deadline>unixepoch()+2592000
OR NOT EXISTS(SELECT 1 FROM together_verified_admins WHERE id=NEW.actor_id)
OR NOT EXISTS(SELECT 1 FROM together_campaign_summary c JOIN suppliers s ON s.id=c.supplier_id WHERE c.id=NEW.campaign_id AND c.status='closed' AND s.verification_status='verified' AND c.joined_units>=c.moq AND NEW.final_moq>=c.moq AND NEW.final_moq<=c.joined_units AND NEW.supplier_capacity<=c.capacity AND NEW.supplier_capacity>=c.joined_units)
BEGIN SELECT RAISE(ABORT,'Close eligible campaign and reconfirm supplier capacity first'); END;
CREATE TRIGGER together_confirmation_insert BEFORE INSERT ON together_confirmations
WHEN NEW.revision<>1 OR NOT EXISTS(SELECT 1 FROM together_commitments j JOIN together_round_summary r ON r.campaign_id=j.campaign_id JOIN user_profiles u ON u.id=j.user_id JOIN auth_credentials a ON a.user_id=u.id WHERE j.campaign_id=NEW.campaign_id AND j.user_id=NEW.user_id AND j.quantity>0 AND NEW.quantity<=j.quantity AND r.effective_status='confirming' AND u.status='active' AND a.email_verified_at IS NOT NULL AND EXISTS(SELECT 1 FROM user_roles WHERE user_id=u.id AND role_id='customer'))
BEGIN SELECT RAISE(ABORT,'Confirmation not eligible'); END;
CREATE TRIGGER together_confirmation_update BEFORE UPDATE ON together_confirmations
WHEN NEW.campaign_id<>OLD.campaign_id OR NEW.user_id<>OLD.user_id OR NEW.revision<>OLD.revision+1 OR NOT EXISTS(SELECT 1 FROM together_commitments j JOIN together_round_summary r ON r.campaign_id=j.campaign_id JOIN user_profiles u ON u.id=j.user_id JOIN auth_credentials a ON a.user_id=u.id WHERE j.campaign_id=NEW.campaign_id AND j.user_id=NEW.user_id AND j.quantity>0 AND NEW.quantity<=j.quantity AND r.status='confirming' AND r.deadline>unixepoch() AND (NEW.quantity=0 OR r.effective_status='confirming') AND u.status='active' AND a.email_verified_at IS NOT NULL AND EXISTS(SELECT 1 FROM user_roles WHERE user_id=u.id AND role_id='customer'))
BEGIN SELECT RAISE(ABORT,'Confirmation closed or invalid'); END;
CREATE TRIGGER together_round_update BEFORE UPDATE ON together_rounds
WHEN NEW.campaign_id<>OLD.campaign_id OR NEW.final_unit_pesewas<>OLD.final_unit_pesewas OR NEW.final_moq<>OLD.final_moq OR NEW.supplier_capacity<>OLD.supplier_capacity OR NEW.deadline<>OLD.deadline OR NEW.terms<>OLD.terms OR NEW.evidence<>OLD.evidence OR NEW.created_at<>OLD.created_at OR NEW.revision<>OLD.revision+1 OR NOT EXISTS(SELECT 1 FROM together_verified_admins WHERE id=NEW.actor_id)
OR NOT ((OLD.status='confirming' AND NEW.status='qualified' AND OLD.deadline<=unixepoch() AND EXISTS(SELECT 1 FROM together_round_summary r WHERE r.campaign_id=OLD.campaign_id AND r.effective_status='confirmation_closed' AND r.confirmed_units BETWEEN r.final_moq AND r.supplier_capacity)) OR (OLD.status='confirming' AND NEW.status='failed' AND OLD.deadline<=unixepoch() AND EXISTS(SELECT 1 FROM together_round_summary r WHERE r.campaign_id=OLD.campaign_id AND r.confirmed_units<r.final_moq)) OR (OLD.status IN ('confirming','qualified') AND NEW.status='cancelled'))
BEGIN SELECT RAISE(ABORT,'Invalid group outcome'); END;
CREATE TRIGGER together_round_audit_insert AFTER INSERT ON together_rounds BEGIN INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,metadata_json) VALUES(lower(hex(randomblob(16))),NEW.actor_id,'open_confirmation','together_rounds',NEW.campaign_id,json_object('unit_pesewas',NEW.final_unit_pesewas,'moq',NEW.final_moq)); END;
CREATE TRIGGER together_round_audit_update AFTER UPDATE ON together_rounds BEGIN INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) VALUES(lower(hex(randomblob(16))),NEW.actor_id,NEW.status,'together_rounds',NEW.campaign_id); END;
CREATE TRIGGER together_confirmation_audit_insert AFTER INSERT ON together_confirmations BEGIN INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,metadata_json) VALUES(lower(hex(randomblob(16))),NEW.user_id,'confirm','together_rounds',NEW.campaign_id,json_object('quantity',NEW.quantity)); END;
CREATE TRIGGER together_confirmation_audit_update AFTER UPDATE ON together_confirmations BEGIN INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,metadata_json) VALUES(lower(hex(randomblob(16))),NEW.user_id,'change_confirmation','together_rounds',NEW.campaign_id,json_object('from',OLD.quantity,'to',NEW.quantity)); END;
CREATE TRIGGER together_round_no_delete BEFORE DELETE ON together_rounds BEGIN SELECT RAISE(ABORT,'Confirmation history retained'); END;
CREATE TRIGGER together_confirmation_no_delete BEFORE DELETE ON together_confirmations BEGIN SELECT RAISE(ABORT,'Confirmation history retained'); END;
