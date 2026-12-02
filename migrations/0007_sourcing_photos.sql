-- Private R2 object metadata. A slot constraint enforces three photos per request.
CREATE TABLE sourcing_photos (
 id TEXT PRIMARY KEY NOT NULL,
 request_id TEXT NOT NULL REFERENCES sourcing_requests(id),
 uploader_id TEXT NOT NULL REFERENCES user_profiles(id),
 slot INTEGER NOT NULL CHECK(slot BETWEEN 1 AND 3),
 object_key TEXT NOT NULL UNIQUE,
 media_type TEXT NOT NULL CHECK(media_type IN ('image/jpeg','image/png','image/webp')),
 size_bytes INTEGER NOT NULL CHECK(size_bytes BETWEEN 1 AND 5242880),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(request_id,slot)
);
CREATE TRIGGER sourcing_photo_audit AFTER INSERT ON sourcing_photos
 BEGIN INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id) VALUES(lower(hex(randomblob(16))),NEW.uploader_id,'attach','sourcing_photos',NEW.id); END;
