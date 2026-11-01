-- =====================================================================
-- The store's request cart (design: the store adds what it needs over
-- the day, changes or removes lines, then sends it all to Procurement as
-- one store request).
--
-- One line per item per store, shared by the store team. A draft only:
-- nothing here is stock or demand until it is sent, when the lines become
-- a store request (store_requests / store_request_lines) and the cart is
-- emptied. Every change is written to the audit log by the API.
--
-- Additive only: one new table.
-- =====================================================================

CREATE TABLE IF NOT EXISTS store_request_cart (
  id          INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  store_id    INT UNSIGNED  NOT NULL,
  item_id     INT UNSIGNED  NOT NULL,
  qty         DECIMAL(18,3) NOT NULL,
  note        VARCHAR(400)  NULL,
  updated_by  INT UNSIGNED  NULL,
  updated_at  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_src_item (store_id, item_id),
  CONSTRAINT fk_src_store FOREIGN KEY (store_id) REFERENCES sites (id),
  CONSTRAINT fk_src_item  FOREIGN KEY (item_id)  REFERENCES items (id),
  CONSTRAINT ck_src_qty   CHECK (qty > 0)
) ENGINE=InnoDB;
