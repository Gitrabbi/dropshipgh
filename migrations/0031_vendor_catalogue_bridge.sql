CREATE TABLE marketplace_listing_links (
 listing_id TEXT PRIMARY KEY REFERENCES marketplace_vendor_listings(id),
 variant_id TEXT NOT NULL REFERENCES product_variants(id),
 offer_id TEXT NOT NULL UNIQUE REFERENCES supplier_offers(id) DEFERRABLE INITIALLY DEFERRED,
 actor_id TEXT NOT NULL REFERENCES user_profiles(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- Insert only through the reviewed bridge. Offer stays draft until explicit publication review.
CREATE TRIGGER marketplace_link_guard BEFORE INSERT ON marketplace_listing_links
WHEN NOT EXISTS(
 SELECT 1 FROM marketplace_vendor_listings l JOIN marketplace_vendors m ON m.id=l.vendor_id
 JOIN suppliers s ON s.id=m.supplier_id JOIN product_variants v ON v.id=NEW.variant_id
 JOIN products p ON p.id=v.product_id JOIN categories c ON c.id=p.category_id
 JOIN user_roles r ON r.user_id=NEW.actor_id AND r.role_id='admin'
 JOIN user_profiles u ON u.id=r.user_id JOIN auth_credentials a ON a.user_id=u.id
 WHERE l.id=NEW.listing_id AND l.status='accepted' AND m.status='approved'
 AND s.country_code='GH' AND s.verification_status='verified' AND p.category_id=l.category_id
 AND c.active=1 AND p.status<>'archived' AND u.status='active' AND a.email_verified_at IS NOT NULL
 AND NOT EXISTS(SELECT 1 FROM marketplace_vendor_members mm WHERE mm.vendor_id=m.id AND mm.user_id=NEW.actor_id AND mm.status<>'revoked')
)
BEGIN SELECT RAISE(ABORT,'Listing or catalogue match unavailable'); END;
CREATE TRIGGER marketplace_link_create_offer AFTER INSERT ON marketplace_listing_links
BEGIN
 INSERT INTO supplier_offers(id,supplier_id,variant_id,supplier_sku,dispatch_country,source_region,price_pesewas,stock_status,stock_quantity,delivery_min_days,delivery_max_days,status)
 SELECT NEW.offer_id,m.supplier_id,NEW.variant_id,l.seller_sku,'GH','local',l.price_pesewas,CASE WHEN l.stock_quantity>0 THEN 'in_stock' ELSE 'out_of_stock' END,l.stock_quantity,l.delivery_min_days,l.delivery_max_days,'draft'
 FROM marketplace_vendor_listings l JOIN marketplace_vendors m ON m.id=l.vendor_id WHERE l.id=NEW.listing_id;
 INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,metadata_json) VALUES(lower(hex(randomblob(16))),NEW.actor_id,'catalogue_link','marketplace_vendor_listings',NEW.listing_id,json_object('offer_id',NEW.offer_id,'variant_id',NEW.variant_id));
END;
-- Suspend offers when vendor is suspended, including manually created offers.
CREATE TRIGGER marketplace_vendor_suspend_offers AFTER UPDATE OF status ON marketplace_vendors
WHEN NEW.status<>'approved'
BEGIN
 UPDATE supplier_offers SET status='suspended',verified_at=NULL,updated_at=CURRENT_TIMESTAMP WHERE supplier_id=NEW.supplier_id AND status='active';
END;
