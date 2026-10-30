-- =====================================================================
-- Procurement, the way an online order works (design/prototype:
-- screens-proc.js).
--
--   * The cart. Procurement decides each approved PRN line: the store
--     sends it, or it is bought. What is to be bought goes to the cart,
--     with store-request lines the store asked for. The cart is a
--     ledger like everything else: an entry adds, takes away, or is
--     ordered; what is in the cart is the sum.
--   * An order request is a rate comparison that carries its delivery
--     plan (plan_json: which sites take their share straight, GST per
--     item, a note to the supplier). Management signs the rates twice;
--     the orders then place themselves, one per delivery address, and
--     each goes to the GM of the project it serves, then Management.
--   * A purchase order line can be bought for a store request too.
--
-- Additive only: new tables and columns, and one more comparison state.
-- =====================================================================

CREATE TABLE IF NOT EXISTS procure_cart_entries (
  id          INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  branch_id   INT UNSIGNED  NOT NULL,
  indent_id   INT UNSIGNED  NULL,
  sr_line_id  INT UNSIGNED  NULL,
  item_id     INT UNSIGNED  NOT NULL,
  make_id     INT UNSIGNED  NULL,
  qty         DECIMAL(18,3) NOT NULL,          -- signed: + into the cart, − out of it
  reason      ENUM('DECIDED','SET','TO_STORE','ORDERED','CLOSED') NOT NULL,
  ref_id      INT UNSIGNED  NULL,              -- the PO line, for ORDERED
  created_by  INT UNSIGNED  NULL,
  created_at  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_pce_prn (indent_id, item_id),
  KEY ix_pce_sr (sr_line_id),
  KEY ix_pce_branch (branch_id, item_id),
  CONSTRAINT fk_pce_br   FOREIGN KEY (branch_id)  REFERENCES branches (id),
  CONSTRAINT fk_pce_ind  FOREIGN KEY (indent_id)  REFERENCES indents (id),
  CONSTRAINT fk_pce_srl  FOREIGN KEY (sr_line_id) REFERENCES store_request_lines (id),
  CONSTRAINT fk_pce_item FOREIGN KEY (item_id)    REFERENCES items (id),
  CONSTRAINT fk_pce_make FOREIGN KEY (make_id)    REFERENCES makes (id),
  CONSTRAINT fk_pce_by   FOREIGN KEY (created_by) REFERENCES users (id),
  CONSTRAINT ck_pce_one  CHECK ((indent_id IS NULL) <> (sr_line_id IS NULL)),
  CONSTRAINT ck_pce_qty  CHECK (qty <> 0)
) ENGINE=InnoDB;

-- what is in the cart now, one row per PRN item or store-request line
CREATE OR REPLACE VIEW v_procure_cart AS
SELECT branch_id, indent_id, sr_line_id, item_id, MIN(make_id) AS make_id,
       ROUND(SUM(qty), 3) AS qty
FROM procure_cart_entries
GROUP BY branch_id, indent_id, sr_line_id, item_id
HAVING ROUND(SUM(qty), 3) > 0.0005;

-- a PO line bought for the store's own request
CREATE TABLE IF NOT EXISTS po_line_store_requests (
  po_line_id  INT UNSIGNED  NOT NULL,
  sr_line_id  INT UNSIGNED  NOT NULL,
  qty         DECIMAL(18,3) NOT NULL,
  PRIMARY KEY (po_line_id, sr_line_id),
  KEY ix_plsr_sr (sr_line_id),
  CONSTRAINT fk_plsr_pol FOREIGN KEY (po_line_id) REFERENCES purchase_order_lines (id) ON DELETE CASCADE,
  CONSTRAINT fk_plsr_srl FOREIGN KEY (sr_line_id) REFERENCES store_request_lines (id),
  CONSTRAINT ck_plsr_qty CHECK (qty > 0)
) ENGINE=InnoDB;

-- the order request: the comparison and its delivery plan go for approval together
ALTER TABLE comparisons
  MODIFY status ENUM('DRAFT','DECIDED','APPROVED','CANCELLED') NOT NULL DEFAULT 'DRAFT',
  ADD COLUMN plan_json JSON NULL AFTER decided_at;

-- freight is charged on the consignment, on the order that carries it
ALTER TABLE purchase_orders
  ADD COLUMN freight DECIMAL(18,2) NOT NULL DEFAULT 0 AFTER notes;
