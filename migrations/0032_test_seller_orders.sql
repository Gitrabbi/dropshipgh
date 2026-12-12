-- Test-mode only. Holds never decrement physical inventory or authorize fulfilment.
CREATE TABLE marketplace_test_holds (
 payment_reference TEXT NOT NULL REFERENCES payment_transactions(reference),
 offer_id TEXT NOT NULL REFERENCES supplier_offers(id),
 quantity INTEGER NOT NULL CHECK(typeof(quantity)='integer' AND quantity BETWEEN 1 AND 99),
 expires_at INTEGER NOT NULL,
 PRIMARY KEY(payment_reference,offer_id)
);
CREATE INDEX marketplace_test_holds_offer ON marketplace_test_holds(offer_id,expires_at);
CREATE VIEW marketplace_active_test_holds AS
SELECT h.* FROM marketplace_test_holds h JOIN payment_transactions t ON t.reference=h.payment_reference
WHERE t.mode='test' AND t.status IN ('initializing','pending') AND h.expires_at>unixepoch();
CREATE TRIGGER marketplace_test_hold_guard BEFORE INSERT ON marketplace_test_holds
WHEN NOT EXISTS(
 SELECT 1 FROM supplier_offers o JOIN marketplace_listing_links l ON l.offer_id=o.id
 JOIN marketplace_vendor_listings vl ON vl.id=l.listing_id
 JOIN marketplace_vendors v ON v.id=vl.vendor_id AND v.supplier_id=o.supplier_id
 JOIN suppliers s ON s.id=o.supplier_id
 WHERE o.id=NEW.offer_id AND o.status='active' AND o.verified_at IS NOT NULL AND o.dispatch_country='GH'
 AND o.stock_status='in_stock' AND v.status='approved' AND s.verification_status='verified'
 AND o.stock_quantity>=NEW.quantity+COALESCE((SELECT sum(quantity) FROM marketplace_active_test_holds WHERE offer_id=o.id),0)
)
BEGIN SELECT RAISE(ABORT,'Insufficient eligible stock for test hold'); END;
CREATE TRIGGER marketplace_test_hold_create AFTER INSERT ON payment_transactions
WHEN NEW.mode='test' AND NEW.status='initializing'
BEGIN
 INSERT INTO marketplace_test_holds(payment_reference,offer_id,quantity,expires_at)
 SELECT NEW.reference,o.id,json_extract(i.value,'$.quantity'),MIN(q.expires_at,unixepoch()+900)
 FROM payment_quotes q JOIN checkout_preparations p ON p.id=q.checkout_id
 JOIN json_each(p.snapshot_json,'$.items') i
 JOIN supplier_offers o ON o.id=json_extract(i.value,'$.offerId')
 JOIN marketplace_listing_links l ON l.offer_id=o.id
 WHERE q.id=NEW.quote_id AND o.dispatch_country='GH';
END;
CREATE TABLE marketplace_test_seller_orders (
 test_order_id TEXT NOT NULL REFERENCES test_orders(id),
 supplier_id TEXT NOT NULL REFERENCES suppliers(id),
 source_region TEXT NOT NULL CHECK(source_region IN ('local','international')),
 seller_name TEXT NOT NULL,
 subtotal_pesewas INTEGER NOT NULL CHECK(subtotal_pesewas>=0),
 items_json TEXT NOT NULL CHECK(json_valid(items_json)),
 status TEXT NOT NULL DEFAULT 'review_required' CHECK(status='review_required'),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(test_order_id,supplier_id,source_region)
);
CREATE INDEX marketplace_test_seller_orders_supplier ON marketplace_test_seller_orders(supplier_id,created_at);
CREATE TRIGGER marketplace_test_order_split AFTER INSERT ON test_orders
BEGIN
 INSERT INTO marketplace_test_seller_orders(test_order_id,supplier_id,source_region,seller_name,subtotal_pesewas,items_json)
 SELECT NEW.id,s.id,o.source_region,COALESCE(MAX(json_extract(i.value,'$.seller_name')),s.name),
 SUM(CAST(json_extract(i.value,'$.line_pesewas') AS INTEGER)),
 json_group_array(json_object('offer_id',o.id,'name',json_extract(i.value,'$.name'),'label',json_extract(i.value,'$.label'),'quantity',json_extract(i.value,'$.quantity'),'unit_pesewas',json_extract(i.value,'$.unit_pesewas'),'line_pesewas',json_extract(i.value,'$.line_pesewas')))
 FROM json_each(NEW.snapshot_json,'$.items') i JOIN supplier_offers o ON o.id=json_extract(i.value,'$.offerId')
 JOIN suppliers s ON s.id=o.supplier_id
 GROUP BY s.id,o.source_region;
END;
