CREATE TABLE cj_publications (
 import_id TEXT PRIMARY KEY REFERENCES product_imports(id),
 approved INTEGER NOT NULL CHECK(approved IN (0,1)),
 actor_id TEXT NOT NULL REFERENCES user_profiles(id),
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE cj_published_offers (
 offer_id TEXT PRIMARY KEY REFERENCES supplier_offers(id),
 import_id TEXT NOT NULL REFERENCES cj_publications(import_id),
 external_variant_id TEXT NOT NULL,
 price_revision INTEGER NOT NULL,
 UNIQUE(import_id,external_variant_id)
);
CREATE TRIGGER cj_publication_fx_changed AFTER UPDATE ON catalogue_fx BEGIN
 UPDATE cj_publications SET approved=0 WHERE approved=1;
END;
CREATE TRIGGER cj_publication_price_changed AFTER UPDATE ON cj_variant_pricing BEGIN
 UPDATE cj_publications SET approved=0 WHERE import_id=NEW.import_id;
END;
CREATE TRIGGER cj_publication_details_changed AFTER UPDATE ON cj_import_details BEGIN
 UPDATE cj_publications SET approved=0 WHERE import_id=NEW.import_id;
END;
