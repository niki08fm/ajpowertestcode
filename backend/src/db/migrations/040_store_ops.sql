-- =====================================================================
-- The central store as a warehouse (design/prototype: screens-store.js).
--
--   * Damage / missing notes. Found while packing, at a shelf audit or
--     reported at the store. Procurement checks each note, Management
--     approves it, and only then does the stock change (an ADJUST
--     movement). Until then the quantity is "under review": not free,
--     and not ready to send. A line on stock set aside for a PRN takes
--     that much back from the PRN once Procurement has checked it, so
--     Procurement can fill it again.
--   * Stock audits: the count, saved as a draft and submitted; the
--     differences become one note.
--   * Store requests: the store asks Procurement for stock it needs.
--
-- Additive only: new tables, and v_instruction_status / v_store_held
-- redefined to take notes into account.
-- =====================================================================

CREATE TABLE IF NOT EXISTS stock_loss_notes (
  id          INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  doc_no      VARCHAR(32)   NOT NULL,
  branch_id   INT UNSIGNED  NOT NULL,
  store_id    INT UNSIGNED  NOT NULL,
  source      ENUM('DIRECT','DISPATCH','AUDIT') NOT NULL,
  ref_no      VARCHAR(32)   NULL,
  status      ENUM('PENDING','APPROVED','REFUSED') NOT NULL DEFAULT 'PENDING',
  level       TINYINT UNSIGNED NOT NULL DEFAULT 1,   -- 1 Procurement checks, 2 Management approves
  reported_on DATE          NOT NULL,
  reported_by INT UNSIGNED  NULL,
  checked_by  INT UNSIGNED  NULL,
  checked_at  DATETIME      NULL,
  decided_by  INT UNSIGNED  NULL,
  decided_at  DATETIME      NULL,
  decide_note VARCHAR(400)  NULL,
  created_at  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sln_doc (doc_no),
  KEY ix_sln_store (store_id, status),
  CONSTRAINT fk_sln_store FOREIGN KEY (store_id) REFERENCES sites (id),
  CONSTRAINT fk_sln_br    FOREIGN KEY (branch_id) REFERENCES branches (id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS stock_loss_lines (
  id         INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  note_id    INT UNSIGNED  NOT NULL,
  item_id    INT UNSIGNED  NOT NULL,
  kind       ENUM('DAMAGED','MISSING','EXTRA') NOT NULL,
  qty        DECIMAL(18,3) NOT NULL,
  indent_id  INT UNSIGNED  NULL,        -- set aside for this PRN when it was found
  note       VARCHAR(400)  NULL,
  PRIMARY KEY (id),
  KEY ix_sll_note (note_id),
  KEY ix_sll_item (item_id),
  CONSTRAINT fk_sll_note FOREIGN KEY (note_id) REFERENCES stock_loss_notes (id) ON DELETE CASCADE,
  CONSTRAINT fk_sll_item FOREIGN KEY (item_id) REFERENCES items (id),
  CONSTRAINT ck_sll_qty  CHECK (qty > 0)
) ENGINE=InnoDB;

-- which instructions (set-aside stock for a PRN) a line was found on
CREATE TABLE IF NOT EXISTS stock_loss_line_instructions (
  line_id        INT UNSIGNED  NOT NULL,
  instruction_id INT UNSIGNED  NOT NULL,
  qty            DECIMAL(18,3) NOT NULL,
  PRIMARY KEY (line_id, instruction_id),
  KEY ix_slli_ins (instruction_id),
  CONSTRAINT fk_slli_line FOREIGN KEY (line_id) REFERENCES stock_loss_lines (id) ON DELETE CASCADE,
  CONSTRAINT fk_slli_ins  FOREIGN KEY (instruction_id) REFERENCES dispatch_instructions (id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS stock_loss_photos (
  id         INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  line_id    INT UNSIGNED  NOT NULL,
  name       VARCHAR(160)  NOT NULL,
  mime       VARCHAR(60)   NOT NULL,
  data       MEDIUMTEXT    NOT NULL,
  created_at TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_slp_line (line_id),
  CONSTRAINT fk_slp_line FOREIGN KEY (line_id) REFERENCES stock_loss_lines (id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS stock_loss_events (
  id         INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  note_id    INT UNSIGNED  NOT NULL,
  action     VARCHAR(40)   NOT NULL,
  user_id    INT UNSIGNED  NULL,
  note       VARCHAR(400)  NULL,
  created_at TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_sle_note (note_id),
  CONSTRAINT fk_sle_note FOREIGN KEY (note_id) REFERENCES stock_loss_notes (id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS stock_audits (
  id           INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  doc_no       VARCHAR(32)   NOT NULL,
  store_id     INT UNSIGNED  NOT NULL,
  status       ENUM('DRAFT','SUBMITTED') NOT NULL DEFAULT 'DRAFT',
  counted_by   INT UNSIGNED  NULL,
  counted_on   DATE          NOT NULL,
  lines_json   JSON          NOT NULL,   -- the count, item by item, as typed
  loss_note_id INT UNSIGNED  NULL,
  created_at   TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sa_doc (doc_no),
  KEY ix_sa_store (store_id, status),
  CONSTRAINT fk_sa_store FOREIGN KEY (store_id) REFERENCES sites (id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS store_requests (
  id          INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  doc_no      VARCHAR(32)   NOT NULL,
  branch_id   INT UNSIGNED  NOT NULL,
  store_id    INT UNSIGNED  NOT NULL,
  for_whom    VARCHAR(200)  NOT NULL,
  needed_by   DATE          NULL,
  note        VARCHAR(400)  NULL,
  status      ENUM('OPEN','CLOSED') NOT NULL DEFAULT 'OPEN',
  close_note  VARCHAR(400)  NULL,
  raised_by   INT UNSIGNED  NULL,
  raised_on   DATE          NOT NULL,
  created_at  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sr_doc (doc_no),
  KEY ix_sr_store (store_id, status),
  CONSTRAINT fk_sr_store FOREIGN KEY (store_id) REFERENCES sites (id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS store_request_lines (
  id          INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  request_id  INT UNSIGNED  NOT NULL,
  item_id     INT UNSIGNED  NOT NULL,
  qty         DECIMAL(18,3) NOT NULL,
  PRIMARY KEY (id),
  KEY ix_srl_req (request_id),
  CONSTRAINT fk_srl_req  FOREIGN KEY (request_id) REFERENCES store_requests (id) ON DELETE CASCADE,
  CONSTRAINT fk_srl_item FOREIGN KEY (item_id) REFERENCES items (id),
  CONSTRAINT ck_srl_qty  CHECK (qty > 0)
) ENGINE=InnoDB;

-- ------------------------------------------------- instructions, with notes
-- review_qty   found damaged or missing on a PRN's set-aside stock and
--              still with Procurement to check: not ready to send.
-- cancelled    checked by Procurement: that much goes back to the PRN
--              to be filled again, so the instruction counts for less.
-- qty          what the instruction stands for now (instructed − cancelled).
CREATE OR REPLACE VIEW v_instruction_loss AS
SELECT x.instruction_id,
  ROUND(SUM(CASE WHEN n.status = 'PENDING' AND n.level = 1 THEN x.qty ELSE 0 END), 3) AS review_qty,
  ROUND(SUM(CASE WHEN n.level = 2 OR n.status = 'APPROVED'
                   OR (n.status = 'REFUSED' AND n.checked_by IS NOT NULL) THEN x.qty ELSE 0 END), 3) AS cancelled_qty
FROM stock_loss_line_instructions x
JOIN stock_loss_lines l ON l.id = x.line_id
JOIN stock_loss_notes n ON n.id = l.note_id
GROUP BY x.instruction_id;

CREATE OR REPLACE VIEW v_instruction_status AS
SELECT
  di.id AS instruction_id, di.branch_id, di.store_id, di.site_id, di.indent_id,
  di.item_id, di.make_id,
  GREATEST(ROUND(di.qty - COALESCE(MAX(il.cancelled_qty), 0), 3), 0) AS qty,
  di.source, di.po_id, di.po_line_id, di.grn_id,
  di.created_by, di.created_at,
  COALESCE(MAX(il.review_qty), 0) AS review_qty,
  ROUND(COALESCE(SUM(CASE WHEN dc.status <> 'CANCELLED' THEN x.qty END), 0), 3) AS linked_qty,
  ROUND(COALESCE(SUM(CASE WHEN dc.status IN ('DISPATCHED','PART_ACK','ACKNOWLEDGED')
                          THEN x.qty END), 0), 3) AS dispatched_qty,
  GREATEST(ROUND(di.qty - COALESCE(MAX(il.cancelled_qty), 0) - COALESCE(MAX(il.review_qty), 0)
                 - COALESCE(SUM(CASE WHEN dc.status <> 'CANCELLED' THEN x.qty END), 0), 3), 0)
    AS ready_qty,
  GREATEST(ROUND(di.qty - COALESCE(MAX(il.cancelled_qty), 0) - COALESCE(MAX(il.review_qty), 0)
                 - COALESCE(SUM(CASE WHEN dc.status IN ('DISPATCHED','PART_ACK','ACKNOWLEDGED')
                                     THEN x.qty END), 0), 3), 0)
    AS held_qty
FROM dispatch_instructions di
LEFT JOIN v_instruction_loss il       ON il.instruction_id = di.id
LEFT JOIN dc_line_instructions x      ON x.instruction_id = di.id
LEFT JOIN delivery_challan_lines dl   ON dl.id = x.dc_line_id
LEFT JOIN delivery_challans dc        ON dc.id = dl.dc_id
GROUP BY di.id;

CREATE OR REPLACE VIEW v_store_held AS
SELECT store_id, item_id, ROUND(SUM(held_qty), 3) AS held_qty
FROM v_instruction_status
GROUP BY store_id, item_id;

-- what is under review at a store: damaged and missing on notes not yet decided
CREATE OR REPLACE VIEW v_store_review AS
SELECT n.store_id, l.item_id, ROUND(SUM(l.qty), 3) AS review_qty
FROM stock_loss_lines l JOIN stock_loss_notes n ON n.id = l.note_id
WHERE n.status = 'PENDING' AND l.kind IN ('DAMAGED','MISSING')
GROUP BY n.store_id, l.item_id;
