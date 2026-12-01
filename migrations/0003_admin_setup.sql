-- Permanent singleton lock. Existing administrators close browser provisioning.
CREATE TABLE admin_setup_lock (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO admin_setup_lock(singleton)
 SELECT 1 WHERE EXISTS(SELECT 1 FROM user_roles WHERE role_id='admin');
CREATE TRIGGER close_admin_setup_after_role
 AFTER INSERT ON user_roles WHEN NEW.role_id='admin'
 BEGIN INSERT OR IGNORE INTO admin_setup_lock(singleton) VALUES (1); END;
