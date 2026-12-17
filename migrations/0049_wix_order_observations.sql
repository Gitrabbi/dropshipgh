CREATE TABLE wix_order_observations (
 site_id TEXT NOT NULL, order_id TEXT NOT NULL, status TEXT NOT NULL,
 payment_status TEXT, fulfillment_status TEXT, line_count INTEGER NOT NULL CHECK(line_count>=0),
 lines_json TEXT NOT NULL CHECK(json_valid(lines_json)), observed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(site_id,order_id)
);