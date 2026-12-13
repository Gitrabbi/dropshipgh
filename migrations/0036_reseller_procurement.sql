-- Existing sourcing requests remain individual requests.
ALTER TABLE sourcing_requests ADD COLUMN request_kind TEXT NOT NULL DEFAULT 'individual' CHECK(request_kind IN ('individual','bulk_reseller'));
ALTER TABLE sourcing_requests ADD COLUMN business_name TEXT NOT NULL DEFAULT '' CHECK(length(business_name)<=120);
ALTER TABLE sourcing_requests ADD COLUMN target_unit_pesewas INTEGER CHECK(target_unit_pesewas IS NULL OR (typeof(target_unit_pesewas)='integer' AND target_unit_pesewas BETWEEN 1 AND 100000000000));
ALTER TABLE sourcing_requests ADD COLUMN resale_unit_pesewas INTEGER CHECK(resale_unit_pesewas IS NULL OR (typeof(resale_unit_pesewas)='integer' AND resale_unit_pesewas BETWEEN 1 AND 100000000000));
ALTER TABLE sourcing_requests ADD COLUMN packaging_requirements TEXT NOT NULL DEFAULT '' CHECK(length(packaging_requirements)<=1000);
ALTER TABLE sourcing_requests ADD COLUMN required_by TEXT CHECK(required_by IS NULL OR (length(required_by)=10 AND date(required_by)=required_by));
CREATE INDEX idx_sourcing_kind ON sourcing_requests(request_kind,created_at DESC,id);
CREATE TRIGGER sourcing_bulk_guard BEFORE INSERT ON sourcing_requests
WHEN NEW.request_kind='bulk_reseller' AND (NEW.quantity<2 OR length(trim(NEW.business_name))=0)
BEGIN SELECT RAISE(ABORT,'Bulk requests require business name and quantity of at least two'); END;
CREATE TRIGGER sourcing_kind_immutable BEFORE UPDATE OF request_kind ON sourcing_requests
WHEN NEW.request_kind<>OLD.request_kind BEGIN SELECT RAISE(ABORT,'Request kind is immutable'); END;
