-- Test-only integrity controls. No real funds, stock deduction or refund API.
CREATE TABLE test_payment_reviews (
 reference TEXT PRIMARY KEY REFERENCES payment_transactions(reference),
 reason TEXT NOT NULL CHECK(length(reason) BETWEEN 1 AND 500),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE VIEW test_payment_order_readiness AS
SELECT t.reference,CASE
 WHEN t.mode<>'test' OR t.provider_id IS NULL OR t.verified_at IS NULL THEN 'unverified'
 WHEN p.status<>'draft' OR q.expires_at<=unixepoch() OR p.expires_at<=unixepoch() THEN 'expired_checkout'
 WHEN q.customer_id<>p.customer_id OR t.amount_pesewas<>q.amount_pesewas THEN 'amount_or_owner_mismatch'
 WHEN json_type(p.snapshot_json,'$.items') IS NOT 'array' OR json_array_length(p.snapshot_json,'$.items')=0 THEN 'invalid_items'
 WHEN EXISTS(SELECT 1 FROM json_each(p.snapshot_json,'$.items') i
 LEFT JOIN supplier_offers o ON o.id=json_extract(i.value,'$.offerId')
 LEFT JOIN suppliers s ON s.id=o.supplier_id
 WHERE o.id IS NULL OR o.status<>'active' OR o.verified_at IS NULL OR s.verification_status<>'verified'
 OR json_type(i.value,'$.quantity') IS NOT 'integer' OR json_extract(i.value,'$.quantity') NOT BETWEEN 1 AND 99
 OR json_type(i.value,'$.unit_pesewas') IS NOT 'integer' OR json_extract(i.value,'$.unit_pesewas')<>o.price_pesewas
 OR json_type(i.value,'$.line_pesewas') IS NOT 'integer' OR json_extract(i.value,'$.line_pesewas')<>json_extract(i.value,'$.quantity')*o.price_pesewas
 OR o.source_region<>'local' OR o.dispatch_country<>'GH'
 OR o.stock_status<>'in_stock' OR o.stock_quantity IS NULL OR o.stock_quantity<json_extract(i.value,'$.quantity')
 OR (EXISTS(SELECT 1 FROM marketplace_listing_links l WHERE l.offer_id=o.id) AND NOT EXISTS(
 SELECT 1 FROM marketplace_test_holds h WHERE h.payment_reference=t.reference AND h.offer_id=o.id
 AND h.quantity=json_extract(i.value,'$.quantity') AND h.expires_at>unixepoch()
 ))) THEN 'stock_or_supplier_review'
 WHEN (SELECT count(*) FROM json_each(p.snapshot_json,'$.items'))<>(SELECT count(DISTINCT json_extract(value,'$.offerId')) FROM json_each(p.snapshot_json,'$.items')) THEN 'duplicate_offer'
 WHEN (SELECT sum(json_extract(value,'$.line_pesewas')) FROM json_each(p.snapshot_json,'$.items'))>t.amount_pesewas THEN 'subtotal_exceeds_payment'
 ELSE 'ready' END AS readiness
FROM payment_transactions t JOIN payment_quotes q ON q.id=t.quote_id JOIN checkout_preparations p ON p.id=q.checkout_id;
-- Verification and order creation run inside the same SQLite statement.
CREATE TRIGGER test_payment_verified_order AFTER UPDATE OF status,provider_id,verified_at ON payment_transactions
WHEN NEW.status='paid' AND NEW.mode='test' AND NOT EXISTS(SELECT 1 FROM test_orders WHERE payment_reference=NEW.reference)
BEGIN
 INSERT INTO test_payment_reviews(reference,reason)
 SELECT NEW.reference,readiness FROM test_payment_order_readiness WHERE reference=NEW.reference AND readiness<>'ready'
 ON CONFLICT(reference) DO NOTHING;
 INSERT INTO test_orders(id,payment_reference,checkout_id,customer_id,amount_pesewas,snapshot_json)
 SELECT 'test-'||NEW.reference,NEW.reference,p.id,q.customer_id,NEW.amount_pesewas,p.snapshot_json
 FROM payment_quotes q JOIN checkout_preparations p ON p.id=q.checkout_id JOIN test_payment_order_readiness v ON v.reference=NEW.reference
 WHERE q.id=NEW.quote_id AND v.readiness='ready' AND NOT EXISTS(SELECT 1 FROM test_payment_reviews WHERE reference=NEW.reference)
 ON CONFLICT(payment_reference) DO NOTHING;
END;
CREATE TRIGGER test_order_integrity_guard BEFORE INSERT ON test_orders
WHEN NOT EXISTS(SELECT 1 FROM payment_transactions t JOIN payment_quotes q ON q.id=t.quote_id JOIN checkout_preparations p ON p.id=q.checkout_id JOIN test_payment_order_readiness v ON v.reference=t.reference WHERE t.reference=NEW.payment_reference AND t.status='paid' AND v.readiness='ready' AND p.id=NEW.checkout_id AND q.customer_id=NEW.customer_id AND t.amount_pesewas=NEW.amount_pesewas AND p.snapshot_json=NEW.snapshot_json)
OR EXISTS(SELECT 1 FROM test_payment_reviews WHERE reference=NEW.payment_reference)
BEGIN SELECT RAISE(ABORT,'Verified test order requires current eligible checkout'); END;
CREATE TRIGGER test_paid_evidence_immutable BEFORE UPDATE ON payment_transactions
WHEN OLD.status='paid' AND (NEW.status<>'paid' OR NEW.provider_id IS NOT OLD.provider_id OR NEW.verified_at IS NOT OLD.verified_at OR NEW.amount_pesewas<>OLD.amount_pesewas OR NEW.quote_id<>OLD.quote_id OR NEW.mode<>OLD.mode OR NEW.reference<>OLD.reference OR NEW.currency<>OLD.currency)
BEGIN SELECT RAISE(ABORT,'Verified payment evidence immutable'); END;
CREATE TRIGGER test_review_no_update BEFORE UPDATE ON test_payment_reviews BEGIN SELECT RAISE(ABORT,'Review history retained'); END;
CREATE TRIGGER test_review_no_delete BEFORE DELETE ON test_payment_reviews BEGIN SELECT RAISE(ABORT,'Review history retained'); END;
-- Prevent inventory edits from invalidating active local test holds.
CREATE TRIGGER test_hold_inventory_guard BEFORE UPDATE OF stock_quantity,stock_status ON supplier_offers
WHEN EXISTS(SELECT 1 FROM marketplace_active_test_holds WHERE offer_id=OLD.id)
AND (NEW.stock_status<>'in_stock' OR NEW.stock_quantity IS NULL OR NEW.stock_quantity<(SELECT sum(quantity) FROM marketplace_active_test_holds WHERE offer_id=OLD.id))
BEGIN SELECT RAISE(ABORT,'Active test stock holds require review'); END;
