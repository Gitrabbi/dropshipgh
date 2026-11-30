-- D1 / SQLite. All GHS values are integer pesewas. No demo or personal data seeded.
CREATE TABLE categories (
 id TEXT PRIMARY KEY NOT NULL, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
 parent_id TEXT REFERENCES categories(id) ON DELETE RESTRICT,
 active INTEGER NOT NULL DEFAULT 0 CHECK(active IN (0,1)),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK(parent_id IS NULL OR parent_id<>id)
);
CREATE TABLE products (
 id TEXT PRIMARY KEY NOT NULL, category_id TEXT NOT NULL REFERENCES categories(id),
 slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','archived')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE product_variants (
 id TEXT PRIMARY KEY NOT NULL, product_id TEXT NOT NULL REFERENCES products(id),
 sku TEXT NOT NULL UNIQUE, label TEXT NOT NULL, options_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(options_json)),
 active INTEGER NOT NULL DEFAULT 0 CHECK(active IN (0,1)),
 UNIQUE(id,product_id)
);
CREATE TABLE product_specifications (
 product_id TEXT NOT NULL REFERENCES products(id), name TEXT NOT NULL, value TEXT NOT NULL,
 PRIMARY KEY(product_id,name)
);
CREATE TABLE suppliers (
 id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, country_code TEXT NOT NULL CHECK(length(country_code)=2),
 verification_status TEXT NOT NULL DEFAULT 'pending' CHECK(verification_status IN ('pending','verified','rejected','suspended')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE supplier_offers (
 id TEXT PRIMARY KEY NOT NULL, supplier_id TEXT NOT NULL REFERENCES suppliers(id),
 variant_id TEXT NOT NULL REFERENCES product_variants(id), supplier_sku TEXT NOT NULL,
 dispatch_country TEXT NOT NULL CHECK(length(dispatch_country)=2),
 source_region TEXT NOT NULL CHECK(source_region IN ('local','international')),
 price_pesewas INTEGER NOT NULL CHECK(typeof(price_pesewas)='integer' AND price_pesewas>=0),
 currency TEXT NOT NULL DEFAULT 'GHS' CHECK(currency='GHS'),
 stock_status TEXT NOT NULL DEFAULT 'unknown' CHECK(stock_status IN ('unknown','in_stock','out_of_stock','on_request')),
 stock_quantity INTEGER CHECK(stock_quantity IS NULL OR (typeof(stock_quantity)='integer' AND stock_quantity>=0)),
 delivery_min_days INTEGER, delivery_max_days INTEGER,
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','suspended','archived')),
 verified_at TEXT, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(supplier_id,supplier_sku), UNIQUE(id,variant_id),
 CHECK((source_region='local' AND dispatch_country='GH') OR (source_region='international' AND dispatch_country<>'GH')),
 CHECK((delivery_min_days IS NULL AND delivery_max_days IS NULL) OR (delivery_min_days IS NOT NULL AND delivery_max_days IS NOT NULL AND typeof(delivery_min_days)='integer' AND typeof(delivery_max_days)='integer' AND delivery_min_days>=0 AND delivery_max_days>=delivery_min_days)),
 CHECK(status<>'active' OR verified_at IS NOT NULL)
);
CREATE TABLE user_profiles (
 id TEXT PRIMARY KEY NOT NULL, auth_subject TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','active','suspended')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE roles (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL UNIQUE);
INSERT INTO roles(id,name) VALUES ('customer','Customer'),('admin','Administrator'),('supplier','Supplier');
CREATE TABLE user_roles (
 user_id TEXT NOT NULL REFERENCES user_profiles(id), role_id TEXT NOT NULL REFERENCES roles(id),
 PRIMARY KEY(user_id,role_id)
);
CREATE TABLE orders (
 id TEXT PRIMARY KEY NOT NULL, customer_id TEXT NOT NULL REFERENCES user_profiles(id),
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','cancelled')),
 currency TEXT NOT NULL DEFAULT 'GHS' CHECK(currency='GHS'),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE order_items (
 id TEXT PRIMARY KEY NOT NULL, order_id TEXT NOT NULL REFERENCES orders(id),
 variant_id TEXT NOT NULL REFERENCES product_variants(id), offer_id TEXT NOT NULL,
 quantity INTEGER NOT NULL CHECK(typeof(quantity)='integer' AND quantity BETWEEN 1 AND 99),
 unit_price_pesewas INTEGER NOT NULL CHECK(typeof(unit_price_pesewas)='integer' AND unit_price_pesewas>=0),
 FOREIGN KEY(offer_id,variant_id) REFERENCES supplier_offers(id,variant_id)
);
CREATE TABLE audit_events (
 id TEXT PRIMARY KEY NOT NULL, actor_id TEXT REFERENCES user_profiles(id),
 action TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL,
 metadata_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(metadata_json)), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_products_category_status ON products(category_id,status);
CREATE INDEX idx_variants_product ON product_variants(product_id);
CREATE INDEX idx_offers_variant_status ON supplier_offers(variant_id,status);
CREATE INDEX idx_offers_supplier ON supplier_offers(supplier_id);
CREATE INDEX idx_offers_region ON supplier_offers(source_region,status);
CREATE INDEX idx_orders_customer ON orders(customer_id,created_at);
CREATE INDEX idx_order_items_order ON order_items(order_id);
CREATE INDEX idx_audit_entity ON audit_events(entity_type,entity_id,created_at);
