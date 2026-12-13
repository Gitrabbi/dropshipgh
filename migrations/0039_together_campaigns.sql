-- Interest only: no payments, reserved stock or automatic supplier order.
CREATE TABLE together_campaigns (
 id TEXT PRIMARY KEY NOT NULL,
 supplier_id TEXT NOT NULL REFERENCES suppliers(id),
 title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 120),
 description TEXT NOT NULL CHECK(length(description) BETWEEN 1 AND 2000),
 unit_pesewas INTEGER NOT NULL CHECK(typeof(unit_pesewas)='integer' AND unit_pesewas BETWEEN 1 AND 100000000),
 moq INTEGER NOT NULL CHECK(typeof(moq)='integer' AND moq BETWEEN 2 AND 100000),
 capacity INTEGER NOT NULL CHECK(typeof(capacity)='integer' AND capacity BETWEEN moq AND 100000),
 per_customer_limit INTEGER NOT NULL CHECK(typeof(per_customer_limit)='integer' AND per_customer_limit BETWEEN 1 AND capacity),
 deadline INTEGER NOT NULL,
 evidence TEXT NOT NULL CHECK(length(trim(evidence)) BETWEEN 1 AND 2000),
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','open','closed','cancelled')),
 revision INTEGER NOT NULL DEFAULT 1,
 actor_id TEXT NOT NULL REFERENCES user_profiles(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE together_commitments (
 campaign_id TEXT NOT NULL REFERENCES together_campaigns(id),
 user_id TEXT NOT NULL REFERENCES user_profiles(id),
 quantity INTEGER NOT NULL CHECK(typeof(quantity)='integer' AND quantity BETWEEN 0 AND 100000),
 revision INTEGER NOT NULL DEFAULT 1,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(campaign_id,user_id)
);
CREATE VIEW together_campaign_summary AS
SELECT c.*,COALESCE((SELECT sum(quantity) FROM together_commitments WHERE campaign_id=c.id),0) AS joined_units,
 (SELECT count(*) FROM together_commitments WHERE campaign_id=c.id AND quantity>0) AS participants,
 CASE WHEN c.status='open' AND c.deadline<=unixepoch() THEN 'expired'
 WHEN c.status='open' AND s.verification_status<>'verified' THEN 'review_required'
 ELSE c.status END AS effective_status
FROM together_campaigns c JOIN suppliers s ON s.id=c.supplier_id;
CREATE VIEW together_verified_admins AS SELECT u.id FROM user_profiles u JOIN auth_credentials a ON a.user_id=u.id JOIN user_roles r ON r.user_id=u.id WHERE u.status='active' AND a.email_verified_at IS NOT NULL AND r.role_id='admin';
CREATE TRIGGER together_campaign_insert BEFORE INSERT ON together_campaigns
WHEN NEW.status<>'draft' OR NEW.revision<>1 OR NEW.deadline<=unixepoch() OR NEW.deadline>unixepoch()+7776000 OR NOT EXISTS(SELECT 1 FROM together_verified_admins WHERE id=NEW.actor_id)
BEGIN SELECT RAISE(ABORT,'Invalid campaign creation'); END;
CREATE TRIGGER together_campaign_update BEFORE UPDATE ON together_campaigns
WHEN NEW.id<>OLD.id OR NEW.supplier_id<>OLD.supplier_id OR NEW.title<>OLD.title OR NEW.description<>OLD.description OR NEW.unit_pesewas<>OLD.unit_pesewas OR NEW.moq<>OLD.moq OR NEW.capacity<>OLD.capacity OR NEW.per_customer_limit<>OLD.per_customer_limit OR NEW.deadline<>OLD.deadline OR NEW.evidence<>OLD.evidence OR NEW.created_at<>OLD.created_at OR NEW.revision<>OLD.revision+1 OR NOT EXISTS(SELECT 1 FROM together_verified_admins WHERE id=NEW.actor_id)
OR NOT ((OLD.status='draft' AND NEW.status='open' AND NEW.deadline>unixepoch() AND EXISTS(SELECT 1 FROM suppliers WHERE id=NEW.supplier_id AND verification_status='verified')) OR (OLD.status IN ('draft','open') AND NEW.status='cancelled') OR (OLD.status='open' AND NEW.status='closed'))
BEGIN SELECT RAISE(ABORT,'Invalid campaign transition'); END;
CREATE TRIGGER together_join_insert BEFORE INSERT ON together_commitments
WHEN NEW.quantity=0 OR NEW.revision<>1 OR NOT EXISTS(SELECT 1 FROM user_profiles u JOIN auth_credentials a ON a.user_id=u.id JOIN user_roles r ON r.user_id=u.id WHERE u.id=NEW.user_id AND u.status='active' AND a.email_verified_at IS NOT NULL AND r.role_id='customer')
OR NOT EXISTS(SELECT 1 FROM together_campaign_summary c WHERE c.id=NEW.campaign_id AND c.effective_status='open' AND NEW.quantity<=c.per_customer_limit AND NEW.quantity+c.joined_units<=c.capacity)
BEGIN SELECT RAISE(ABORT,'Campaign not joinable or capacity exceeded'); END;
CREATE TRIGGER together_join_update BEFORE UPDATE ON together_commitments
WHEN NEW.campaign_id<>OLD.campaign_id OR NEW.user_id<>OLD.user_id OR NEW.revision<>OLD.revision+1
OR NOT EXISTS(SELECT 1 FROM user_profiles u JOIN auth_credentials a ON a.user_id=u.id JOIN user_roles r ON r.user_id=u.id WHERE u.id=NEW.user_id AND u.status='active' AND a.email_verified_at IS NOT NULL AND r.role_id='customer')
OR NOT EXISTS(SELECT 1 FROM together_campaign_summary c WHERE c.id=NEW.campaign_id AND c.status='open' AND c.deadline>unixepoch() AND (NEW.quantity=0 OR (c.effective_status='open' AND NEW.quantity<=c.per_customer_limit AND c.joined_units-OLD.quantity+NEW.quantity<=c.capacity)))
BEGIN SELECT RAISE(ABORT,'Campaign closed or capacity exceeded'); END;
CREATE TRIGGER together_campaign_audit_insert AFTER INSERT ON together_campaigns BEGIN INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) VALUES(lower(hex(randomblob(16))),NEW.actor_id,'create','together_campaigns',NEW.id); END;
CREATE TRIGGER together_campaign_audit_update AFTER UPDATE ON together_campaigns BEGIN INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) VALUES(lower(hex(randomblob(16))),NEW.actor_id,NEW.status,'together_campaigns',NEW.id); END;
CREATE TRIGGER together_join_audit_insert AFTER INSERT ON together_commitments BEGIN INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,metadata_json) VALUES(lower(hex(randomblob(16))),NEW.user_id,'join','together_campaigns',NEW.campaign_id,json_object('quantity',NEW.quantity)); END;
CREATE TRIGGER together_join_audit_update AFTER UPDATE ON together_commitments BEGIN INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,metadata_json) VALUES(lower(hex(randomblob(16))),NEW.user_id,'change_interest','together_campaigns',NEW.campaign_id,json_object('from',OLD.quantity,'to',NEW.quantity)); END;
CREATE TRIGGER together_campaign_no_delete BEFORE DELETE ON together_campaigns BEGIN SELECT RAISE(ABORT,'Campaign history retained'); END;
CREATE TRIGGER together_join_no_delete BEFORE DELETE ON together_commitments BEGIN SELECT RAISE(ABORT,'Set quantity to zero instead'); END;
