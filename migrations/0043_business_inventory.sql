-- Simulation inventory is never a catalogue offer or real stock.
CREATE TABLE business_test_inventory (
 campaign_id TEXT NOT NULL,
 user_id TEXT NOT NULL,
 quantity INTEGER NOT NULL CHECK(typeof(quantity)='integer' AND quantity>0),
 unit_pesewas INTEGER NOT NULL CHECK(unit_pesewas>0),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(campaign_id,user_id),
 FOREIGN KEY(campaign_id,user_id) REFERENCES together_test_distribution(campaign_id,user_id)
);
CREATE TRIGGER business_test_inventory_guard BEFORE INSERT ON business_test_inventory
WHEN NOT EXISTS(SELECT 1 FROM together_test_distribution d JOIN together_allocations a USING(campaign_id,user_id)
 JOIN together_test_procurement p ON p.campaign_id=d.campaign_id
 JOIN together_payment_summary s ON s.campaign_id=d.campaign_id
 JOIN user_profiles u ON u.id=d.user_id JOIN auth_credentials x ON x.user_id=u.id
 WHERE d.campaign_id=NEW.campaign_id AND d.user_id=NEW.user_id AND d.status='delivered_test'
 AND p.status='received_test' AND s.round_status='qualified' AND p.quantity=s.simulated_paid_units
 AND a.status='simulated_paid' AND d.quantity=NEW.quantity AND a.quantity=NEW.quantity AND a.unit_pesewas=NEW.unit_pesewas
 AND u.status='active' AND x.email_verified_at IS NOT NULL AND EXISTS(SELECT 1 FROM user_roles WHERE user_id=u.id AND role_id='customer'))
BEGIN SELECT RAISE(ABORT,'Eligible simulated delivery required'); END;
CREATE TRIGGER business_test_inventory_audit AFTER INSERT ON business_test_inventory BEGIN
 INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,metadata_json) VALUES(lower(hex(randomblob(16))),NEW.user_id,'import_test_inventory','business_test_inventory',NEW.campaign_id,json_object('quantity',NEW.quantity,'unit_pesewas',NEW.unit_pesewas)); END;
CREATE TRIGGER business_test_inventory_no_update BEFORE UPDATE ON business_test_inventory BEGIN SELECT RAISE(ABORT,'Acquisition snapshot immutable'); END;
CREATE TRIGGER business_test_inventory_no_delete BEFORE DELETE ON business_test_inventory BEGIN SELECT RAISE(ABORT,'Acquisition history retained'); END;
CREATE VIEW business_test_inventory_sources AS
SELECT d.campaign_id,d.user_id,c.title,d.quantity,a.unit_pesewas,a.amount_pesewas,
 CASE WHEN i.campaign_id IS NOT NULL THEN 'imported' ELSE 'eligible' END AS import_status
FROM together_test_distribution d JOIN together_allocations a USING(campaign_id,user_id)
JOIN together_campaigns c ON c.id=d.campaign_id JOIN together_test_procurement p ON p.campaign_id=d.campaign_id
JOIN together_payment_summary s ON s.campaign_id=d.campaign_id
LEFT JOIN business_test_inventory i USING(campaign_id,user_id)
WHERE d.status='delivered_test' AND a.status='simulated_paid' AND p.status='received_test'
AND s.round_status='qualified' AND p.quantity=s.simulated_paid_units AND d.quantity=a.quantity;
CREATE VIEW business_test_inventory_register AS
SELECT i.*,c.title,i.quantity*i.unit_pesewas AS acquisition_pesewas,
 CASE WHEN EXISTS(SELECT 1 FROM business_test_inventory_sources s WHERE s.campaign_id=i.campaign_id AND s.user_id=i.user_id) THEN 'simulation_only' ELSE 'review_required' END AS inventory_status
FROM business_test_inventory i JOIN together_campaigns c ON c.id=i.campaign_id;
