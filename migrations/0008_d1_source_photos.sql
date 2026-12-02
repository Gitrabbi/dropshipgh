-- Preserve previous metadata; old R2 rows remain identifiable by a NULL payload.
ALTER TABLE sourcing_photos ADD COLUMN image_base64 TEXT
 CHECK(image_base64 IS NULL OR (typeof(image_base64)='text' AND size_bytes BETWEEN 1 AND 256000 AND length(image_base64)=4*((size_bytes+2)/3)));
