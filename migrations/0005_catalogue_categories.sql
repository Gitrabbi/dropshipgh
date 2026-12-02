-- Existing storefront category taxonomy. No inventory or supplier claims.
-- Preserve any operator-created category with the same slug.
INSERT INTO categories(id,slug,name,description,active) VALUES
 ('starter-electronics','electronics','Electronics','Audio, phones & accessories',1),
 ('starter-fashion','fashion','Fashion','Clothing, shoes & style',1),
 ('starter-home','home','Home & Living','Everyday essentials',1),
 ('starter-beauty','beauty','Beauty','Personal care & beauty',1),
 ('starter-automotive','automotive','Automotive','Car care & accessories',1),
 ('starter-gadgets','gadgets','Smart Gadgets','Connected everyday devices',1)
 ON CONFLICT(slug) DO NOTHING;
