-- One-time operator-only SQL provisioning. No public API writes to this table.
CREATE TABLE admin_recovery_provision (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 email TEXT NOT NULL CHECK(length(email) BETWEEN 3 AND 254 AND email=lower(trim(email))),
 display_name TEXT NOT NULL CHECK(length(trim(display_name)) BETWEEN 1 AND 100),
 user_id TEXT NOT NULL UNIQUE DEFAULT (lower(hex(randomblob(16))))
);
CREATE TRIGGER provision_admin_for_email_recovery
 AFTER INSERT ON admin_recovery_provision
 BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM admin_setup_lock) OR EXISTS(SELECT 1 FROM user_roles WHERE role_id='admin') THEN RAISE(ABORT,'Administrator already provisioned or setup closed') END;
 INSERT INTO user_profiles(id,auth_subject,display_name,status) VALUES (NEW.user_id,'local:'||NEW.user_id,trim(NEW.display_name),'active');
 -- Random credential with no known password; email ownership remains unverified until reset.
 INSERT INTO auth_credentials(user_id,email,password_hash,salt,iterations) VALUES (NEW.user_id,NEW.email,lower(hex(randomblob(32))),lower(hex(randomblob(16))),100000);
 INSERT INTO user_roles(user_id,role_id) VALUES (NEW.user_id,'admin');
 INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,metadata_json) VALUES (lower(hex(randomblob(16))),NULL,'provision','user_profiles',NEW.user_id,'{"method":"operator_email_recovery"}');
 END;
CREATE TABLE auth_password_resets (
 user_id TEXT PRIMARY KEY REFERENCES user_profiles(id),
 token_hash TEXT NOT NULL UNIQUE,
 expires_at INTEGER NOT NULL
);
-- Password replacement invalidates every outstanding reset token and session atomically.
CREATE TRIGGER invalidate_auth_after_password_change
 AFTER UPDATE OF password_hash ON auth_credentials
 WHEN NEW.password_hash<>OLD.password_hash
 BEGIN
 DELETE FROM auth_password_resets WHERE user_id=NEW.user_id;
 DELETE FROM auth_sessions WHERE user_id=NEW.user_id;
 INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) VALUES (lower(hex(randomblob(16))),NEW.user_id,'password_changed','user_profiles',NEW.user_id);
 END;
