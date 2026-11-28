-- =====================================================================
-- The work order amendment (28 Nov 2026).
--
-- The BOQ is made from the work order from the beginning, so what moves
-- after the BOQ is locked is the work order: a line's quantity goes up
-- or down, or the client adds a line. One amendment (WAM/26-27/0001)
-- carries both:
--
--   quantity changes   on existing work-order lines; the BOQ items under
--                      each line recompute on their own (item qty x the
--                      line), so there is nothing to type for them
--   new lines          the client's new line, and with it its BOQ items
--                      (the BOQ amendment): item, item qty, estimate,
--                      makes in order of preference
--
-- It goes for approval as one document — the site's GM, then
-- Management — and changes nothing until both have signed. Sent back,
-- it returns to Planning to change and send again.
--
-- Additive. Amendments recorded before this were applied the moment
-- they were typed: they stay as they are, APPROVED, applied when made.
-- =====================================================================

ALTER TABLE boq_amendments
  ADD COLUMN doc_no       VARCHAR(32) NULL AFTER id,
  ADD COLUMN status       ENUM('SUBMITTED','APPROVED','RETURNED') NOT NULL DEFAULT 'APPROVED' AFTER boq_id,
  ADD COLUMN submitted_at DATETIME    NULL AFTER created_at,
  ADD COLUMN applied_at   DATETIME    NULL AFTER submitted_at,
  ADD UNIQUE KEY uq_ba_doc (doc_no),
  ADD KEY ix_ba_status (boq_id, status);

UPDATE boq_amendments SET applied_at = created_at WHERE applied_at IS NULL AND status = 'APPROVED';

-- a new work-order line the amendment adds, as typed; it becomes a real
-- work_order_lines row (wo_line_id) only when the amendment is approved
CREATE TABLE boq_amendment_new_lines (
  id            INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  amendment_id  INT UNSIGNED  NOT NULL,
  pos           SMALLINT      NOT NULL DEFAULT 0,
  description   VARCHAR(500)  NOT NULL,
  uom           VARCHAR(12)   NOT NULL,
  qty           DECIMAL(18,3) NOT NULL,              -- 0: RA, rate only
  supply_rate   DECIMAL(18,2) NOT NULL DEFAULT 0,
  inst_rate     DECIMAL(18,2) NOT NULL DEFAULT 0,
  est_qty       DECIMAL(18,3) NOT NULL DEFAULT 0,
  wo_line_id    INT UNSIGNED  NULL,
  PRIMARY KEY (id),
  KEY ix_banl_am (amendment_id),
  CONSTRAINT fk_banl_am  FOREIGN KEY (amendment_id) REFERENCES boq_amendments (id) ON DELETE CASCADE,
  CONSTRAINT fk_banl_wol FOREIGN KEY (wo_line_id)   REFERENCES work_order_lines (id),
  CONSTRAINT ck_banl_qty CHECK (qty >= 0 AND est_qty >= 0 AND supply_rate >= 0 AND inst_rate >= 0)
) ENGINE=InnoDB;

-- the BOQ items of a new line: the BOQ amendment
CREATE TABLE boq_amendment_new_items (
  id           INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  new_line_id  INT UNSIGNED  NOT NULL,
  pos          SMALLINT      NOT NULL DEFAULT 0,
  item_id      INT UNSIGNED  NOT NULL,
  item_qty     DECIMAL(18,3) NOT NULL,
  est_qty      DECIMAL(18,3) NULL,                   -- typed over; else item qty x the line's estimate
  make_ids     JSON          NULL,                   -- in order of preference
  PRIMARY KEY (id),
  KEY ix_bani_line (new_line_id),
  CONSTRAINT fk_bani_line FOREIGN KEY (new_line_id) REFERENCES boq_amendment_new_lines (id) ON DELETE CASCADE,
  CONSTRAINT fk_bani_item FOREIGN KEY (item_id)     REFERENCES items (id),
  CONSTRAINT ck_bani_qty  CHECK (item_qty > 0)
) ENGINE=InnoDB;

-- a work-order line that came by amendment says which one
ALTER TABLE work_order_lines
  ADD COLUMN amendment_id INT UNSIGNED NULL,
  ADD CONSTRAINT fk_wol_am FOREIGN KEY (amendment_id) REFERENCES boq_amendments (id);

-- the amendment signs on the same chain as the BOQ: the GM, then Management
ALTER TABLE approval_chains
  MODIFY COLUMN doc_type ENUM('BOQ','PRN','COMPARISON','PO','BILL','AMENDMENT') NOT NULL;
