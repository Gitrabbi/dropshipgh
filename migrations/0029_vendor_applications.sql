CREATE TABLE marketplace_vendor_applications (
 id TEXT PRIMARY KEY NOT NULL,
 applicant_id TEXT NOT NULL UNIQUE REFERENCES user_profiles(id),
 store_name TEXT NOT NULL CHECK(length(trim(store_name)) BETWEEN 1 AND 120),
 slug TEXT NOT NULL UNIQUE CHECK(length(slug) BETWEEN 1 AND 100 AND slug=lower(slug) AND slug NOT GLOB '*[^a-z0-9-]*'),
 location TEXT NOT NULL CHECK(length(trim(location)) BETWEEN 1 AND 200),
 business_description TEXT NOT NULL CHECK(length(trim(business_description)) BETWEEN 1 AND 1000),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
 reviewed_by TEXT REFERENCES user_profiles(id),
 review_note TEXT,
 reviewed_at TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK(status='pending' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
);
CREATE INDEX marketplace_vendor_application_status ON marketplace_vendor_applications(status,created_at);
CREATE TRIGGER marketplace_application_submitted AFTER INSERT ON marketplace_vendor_applications
BEGIN
 INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) VALUES(lower(hex(randomblob(16))),NEW.applicant_id,'submit','marketplace_vendor_applications',NEW.id);
END;
CREATE TRIGGER marketplace_application_review_guard BEFORE UPDATE OF status ON marketplace_vendor_applications
WHEN OLD.status<>'pending' OR NEW.status NOT IN ('approved','rejected')
 OR NOT EXISTS(SELECT 1 FROM user_roles r JOIN user_profiles u ON u.id=r.user_id JOIN auth_credentials c ON c.user_id=u.id WHERE r.user_id=NEW.reviewed_by AND r.role_id='admin' AND u.status='active' AND c.email_verified_at IS NOT NULL)
 OR NEW.reviewed_by=NEW.applicant_id
BEGIN SELECT RAISE(ABORT,'Invalid vendor review'); END;
CREATE TRIGGER marketplace_application_approved AFTER UPDATE OF status ON marketplace_vendor_applications
WHEN NEW.status='approved'
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM user_profiles u JOIN auth_credentials c ON c.user_id=u.id WHERE u.id=NEW.applicant_id AND u.status='active' AND c.email_verified_at IS NOT NULL) THEN RAISE(ABORT,'Applicant is not eligible') END;
 INSERT INTO suppliers(id,name,country_code,verification_status) VALUES('vendor-'||NEW.id,NEW.store_name,'GH','verified');
 INSERT INTO marketplace_vendors(id,supplier_id,store_name,slug) VALUES(NEW.id,'vendor-'||NEW.id,NEW.store_name,NEW.slug);
 UPDATE marketplace_vendors SET status='approved',reviewed_by=NEW.reviewed_by,reviewed_at=NEW.reviewed_at WHERE id=NEW.id;
 INSERT INTO marketplace_vendor_members(vendor_id,user_id,membership_role,status) VALUES(NEW.id,NEW.applicant_id,'owner','active');
END;
CREATE TRIGGER marketplace_application_reviewed AFTER UPDATE OF status ON marketplace_vendor_applications
BEGIN
 INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) VALUES(lower(hex(randomblob(16))),NEW.reviewed_by,NEW.status,'marketplace_vendor_applications',NEW.id);
END;
