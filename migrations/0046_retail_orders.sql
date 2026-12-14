-- Test commerce only. Retail order identity is separate from fulfilment authorization.
CREATE TABLE retail_orders (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 checkout_id TEXT NOT NULL UNIQUE REFERENCES checkout_preparations(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- A submitted standard checkout gets an order number before payment starts.
CREATE TRIGGER retail_order_on_quote AFTER INSERT ON standard_checkout_quotes
BEGIN
 INSERT INTO retail_orders(checkout_id)
 SELECT checkout_id FROM payment_quotes WHERE id=NEW.quote_id
 ON CONFLICT(checkout_id) DO NOTHING;
END;
-- Include existing submitted standard checkouts without fabricating payment or shipment.
INSERT INTO retail_orders(checkout_id,created_at)
SELECT q.checkout_id,q.created_at FROM standard_checkout_quotes s
JOIN payment_quotes q ON q.id=s.quote_id ORDER BY q.created_at,q.id;
CREATE VIEW retail_order_register AS
SELECT r.id,r.checkout_id,r.created_at,p.customer_id,p.snapshot_json,q.id AS quote_id,
 q.amount_pesewas,t.reference,t.status AS payment_status,o.id AS test_order_id,
 CASE WHEN t.status='paid' AND o.id IS NULL THEN 'on_hold'
 WHEN t.status='paid' AND o.id IS NOT NULL AND EXISTS(SELECT 1 FROM marketplace_test_fulfilment_current f WHERE f.test_order_id=o.id) AND NOT EXISTS(SELECT 1 FROM marketplace_test_fulfilment_current f WHERE f.test_order_id=o.id AND f.fulfilment_state<>'delivered') THEN 'completed'
 WHEN t.status='paid' AND o.id IS NOT NULL THEN 'processing'
 WHEN t.status='review_required' THEN 'on_hold'
 WHEN p.status='cancelled' THEN 'cancelled'
 WHEN t.reference IS NULL AND q.expires_at<=unixepoch() THEN 'expired'
 ELSE 'pending_payment' END AS order_status,
 CASE WHEN p.status='draft' AND q.expires_at>unixepoch() AND (t.reference IS NULL OR t.status='pending') THEN 1 ELSE 0 END AS can_pay
FROM retail_orders r JOIN checkout_preparations p ON p.id=r.checkout_id
JOIN payment_quotes q ON q.checkout_id=p.id JOIN standard_checkout_quotes s ON s.quote_id=q.id
LEFT JOIN payment_transactions t ON t.quote_id=q.id LEFT JOIN test_orders o ON o.payment_reference=t.reference;
CREATE TRIGGER retail_orders_no_update BEFORE UPDATE ON retail_orders BEGIN SELECT RAISE(ABORT,'Retail order identity immutable'); END;
CREATE TRIGGER retail_orders_no_delete BEFORE DELETE ON retail_orders BEGIN SELECT RAISE(ABORT,'Retail order history retained'); END;
