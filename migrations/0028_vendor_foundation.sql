-- Additive foundation only: no automatic vendor approval, offer publication or payments.
CREATE TABLE marketplace_vendors (
 id TEXT PRIMARY KEY NOT NULL,
 supplier_id TEXT NOT NULL UNIQUE REFERENCES suppliers(id),
 store_name TEXT NOT NULL CHECK(length(trim(store_name)) BETWEEN 1 AND 120),
 slug TEXT NOT NULL UNIQUE CHECK(length(slug) BETWEEN 1 AND 100 AND slug=lower(slug) AND slug NOT GLOB '*[^a-z0-9-]*'),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','suspended')),
 reviewed_by TEXT REFERENCES user_profiles(id),
 reviewed_at TEXT,
 revision INTEGER NOT NULL DEFAULT 1 CHECK(typeof(revision)='integer' AND revision>=1),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK(status='pending' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
);
CREATE TABLE marketplace_vendor_members (
 vendor_id TEXT NOT NULL REFERENCES marketplace_vendors(id),
 user_id TEXT NOT NULL REFERENCES user_profiles(id),
 membership_role TEXT NOT NULL CHECK(membership_role IN ('owner','manager')),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','active','revoked')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(vendor_id,user_id)
);
CREATE UNIQUE INDEX marketplace_vendor_one_owner ON marketplace_vendor_members(vendor_id) WHERE membership_role='owner' AND status<>'revoked';
CREATE INDEX marketplace_vendor_user ON marketplace_vendor_members(user_id,status);
-- Ghana-based merchants only for this pilot. Supplier identity remains immutable.
CREATE TRIGGER marketplace_vendor_local_insert BEFORE INSERT ON marketplace_vendors
WHEN NOT EXISTS(SELECT 1 FROM suppliers WHERE id=NEW.supplier_id AND country_code='GH')
BEGIN SELECT RAISE(ABORT,'Vendor requires a Ghana supplier'); END;
CREATE TRIGGER marketplace_vendor_supplier_immutable BEFORE UPDATE OF supplier_id ON marketplace_vendors
WHEN NEW.supplier_id<>OLD.supplier_id
BEGIN SELECT RAISE(ABORT,'Vendor supplier identity is immutable'); END;
CREATE TRIGGER marketplace_vendor_approval_insert BEFORE INSERT ON marketplace_vendors
WHEN NEW.status='approved'
BEGIN SELECT RAISE(ABORT,'Vendor must first be registered and reviewed'); END;
CREATE TRIGGER marketplace_vendor_approval_update BEFORE UPDATE OF status ON marketplace_vendors
WHEN NEW.status='approved' AND NOT EXISTS(SELECT 1 FROM suppliers WHERE id=NEW.supplier_id AND country_code='GH' AND verification_status='verified')
BEGIN SELECT RAISE(ABORT,'Vendor requires verified Ghana supplier'); END;
-- Future APIs must use this live eligibility view, never membership alone.
CREATE VIEW marketplace_vendor_eligible_members AS
SELECT v.id AS vendor_id,v.supplier_id,m.user_id,m.membership_role
FROM marketplace_vendors v JOIN marketplace_vendor_members m ON m.vendor_id=v.id
JOIN suppliers s ON s.id=v.supplier_id JOIN user_profiles u ON u.id=m.user_id
WHERE v.status='approved' AND m.status='active' AND s.verification_status='verified'
AND s.country_code='GH' AND u.status='active';
