-- =====================================================================
--  052_store_request_makes.sql
--
--  Every line of a store indent goes with a make. An item with one make
--  (an item with none is GENERAL) takes it without asking; an item with
--  more than one asks the store which. The same item may be in the cart
--  in two makes, so a cart line is one per store, item and make.
--  Procurement buys the make the store asked for.
--
--  Lines already in a cart take their item's make when it has only one;
--  the rest stay without a make until the store picks one (the indent is
--  not sent before). Store indents already sent keep no make.
--
--  Additive: two nullable columns, and the cart's one-line-per-item key
--  widened to item and make.
-- =====================================================================
INSERT IGNORE INTO makes (name) VALUES ('GENERAL');

ALTER TABLE store_request_cart
  ADD COLUMN make_id INT UNSIGNED NULL AFTER item_id,
  ADD CONSTRAINT fk_src_make FOREIGN KEY (make_id) REFERENCES makes (id),
  ADD UNIQUE KEY uq_src_item_make (store_id, item_id, make_id);
ALTER TABLE store_request_cart DROP INDEX uq_src_item;

-- one make: that make
UPDATE store_request_cart c
  JOIN (SELECT item_id, MIN(make_id) AS make_id FROM item_makes GROUP BY item_id HAVING COUNT(*) = 1) x ON x.item_id = c.item_id
   SET c.make_id = x.make_id
 WHERE c.make_id IS NULL;
-- no make at all: GENERAL
UPDATE store_request_cart c
   SET c.make_id = (SELECT id FROM makes WHERE name = 'GENERAL')
 WHERE c.make_id IS NULL AND NOT EXISTS (SELECT 1 FROM item_makes im WHERE im.item_id = c.item_id);

ALTER TABLE store_request_lines
  ADD COLUMN make_id INT UNSIGNED NULL AFTER item_id,
  ADD CONSTRAINT fk_srl_make FOREIGN KEY (make_id) REFERENCES makes (id);
