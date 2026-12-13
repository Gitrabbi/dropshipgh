-- Private simulation plans only. Never insert into marketplace listings, supplier offers or catalogue.
CREATE TABLE business_test_resale_plans (
 id TEXT PRIMARY KEY NOT NULL,
 campaign_id TEXT NOT NULL,
 user_id TEXT NOT NULL,
 vendor_id TEXT NOT NULL REFERENCES marketplace_vendors(id),
 title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 120),
 quantity INTEGER NOT NULL CHECK(typeof(quantity)='integer' AND quantity BETWEEN 1 AND 100000),
 unit_cost_pesewas INTEGER NOT NULL CHECK(unit_cost_pesewas>0),
 resale_unit_pesewas INTEGER NOT NULL CHECK(typeof(resale_unit_pesewas)='integer' AND resale_unit_pesewas BETWEEN 1 AND 100000000),
 commission_bps INTEGER NOT NULL CHECK(typeof(commission_bps)='integer' AND commission_bps BETWEEN 0 AND 10000),
 other_cost_pesewas INTEGER NOT NULL DEFAULT 0 CHECK(typeof(other_cost_pesewas)='integer' AND other_cost_pesewas BETWEEN 0 AND 100000000000),
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','archived')),
 revision INTEGER NOT NULL DEFAULT 1,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(campaign_id,user_id) REFERENCES business_test_inventory(campaign_id,user_id)
);
CREATE INDEX business_test_resale_owner ON business_test_resale_plans(user_id,created_at);
CREATE TRIGGER business_test_resale_insert BEFORE INSERT ON business_test_resale_plans
WHEN NEW.status<>'draft' OR NEW.revision<>1 OR NOT EXISTS(
 SELECT 1 FROM business_test_inventory_register i JOIN marketplace_vendor_eligible_members m ON m.user_id=i.user_id
 JOIN auth_credentials a ON a.user_id=i.user_id
 WHERE i.campaign_id=NEW.campaign_id AND i.user_id=NEW.user_id AND m.vendor_id=NEW.vendor_id
 AND a.email_verified_at IS NOT NULL AND i.inventory_status='simulation_only'
 AND i.unit_pesewas=NEW.unit_cost_pesewas
 AND NEW.quantity+COALESCE((SELECT sum(quantity) FROM business_test_resale_plans WHERE campaign_id=NEW.campaign_id AND user_id=NEW.user_id AND status='draft'),0)<=i.quantity
)
BEGIN SELECT RAISE(ABORT,'Eligible vendor and available simulated inventory required'); END;
CREATE TRIGGER business_test_resale_archive BEFORE UPDATE ON business_test_resale_plans
WHEN NEW.id<>OLD.id OR NEW.campaign_id<>OLD.campaign_id OR NEW.user_id<>OLD.user_id OR NEW.vendor_id<>OLD.vendor_id OR NEW.title<>OLD.title OR NEW.quantity<>OLD.quantity OR NEW.unit_cost_pesewas<>OLD.unit_cost_pesewas OR NEW.resale_unit_pesewas<>OLD.resale_unit_pesewas OR NEW.commission_bps<>OLD.commission_bps OR NEW.other_cost_pesewas<>OLD.other_cost_pesewas OR NEW.created_at<>OLD.created_at OR NEW.revision<>OLD.revision+1 OR OLD.status<>'draft' OR NEW.status<>'archived'
BEGIN SELECT RAISE(ABORT,'Only archive is allowed'); END;
CREATE TRIGGER business_test_resale_audit_insert AFTER INSERT ON business_test_resale_plans BEGIN
 INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,metadata_json) VALUES(lower(hex(randomblob(16))),NEW.user_id,'prepare_test_resale','business_test_resale_plans',NEW.id,json_object('quantity',NEW.quantity,'vendor_id',NEW.vendor_id)); END;
CREATE TRIGGER business_test_resale_audit_update AFTER UPDATE ON business_test_resale_plans BEGIN
 INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) VALUES(lower(hex(randomblob(16))),NEW.user_id,'archive','business_test_resale_plans',NEW.id); END;
CREATE TRIGGER business_test_resale_no_delete BEFORE DELETE ON business_test_resale_plans BEGIN SELECT RAISE(ABORT,'Resale plan history retained'); END;
CREATE VIEW business_test_resale_summary AS
SELECT p.*,v.store_name,p.quantity*p.unit_cost_pesewas AS acquisition_pesewas,p.quantity*p.resale_unit_pesewas AS revenue_pesewas,
 (p.quantity*p.resale_unit_pesewas*p.commission_bps+5000)/10000 AS commission_pesewas,
 p.quantity*(p.resale_unit_pesewas-p.unit_cost_pesewas)-(p.quantity*p.resale_unit_pesewas*p.commission_bps+5000)/10000-p.other_cost_pesewas AS projected_profit_pesewas,
 CASE WHEN p.status='archived' THEN 'archived' WHEN EXISTS(SELECT 1 FROM business_test_inventory_register i JOIN marketplace_vendor_eligible_members m ON m.user_id=i.user_id WHERE i.campaign_id=p.campaign_id AND i.user_id=p.user_id AND i.inventory_status='simulation_only' AND m.vendor_id=p.vendor_id) THEN 'simulation_only' ELSE 'review_required' END AS effective_status
FROM business_test_resale_plans p JOIN marketplace_vendors v ON v.id=p.vendor_id;
