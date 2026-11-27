-- =====================================================================
-- RA bills prepared by the site (28 Nov 2026).
--
-- The site team prepares the next RA bill line by line and sends it to
-- Billing. Billing checks it: changes quantities, sends it back to the
-- site, or approves it to the GM; the GM and then Management do the
-- same, and Management's approval raises it. Everyone writes their own
-- quantity, kept apart, so the paper shows what the site, Billing, the
-- GM and Management each put on every line. A send-back goes one step
-- back: Management to the GM, the GM to Billing, Billing to the site.
--
--   bills.desk           while the bill is a draft: with the SITE, or
--                        with BILLING (a bill Billing starts is with
--                        Billing from the start). In approval it is the
--                        chain's (GM, then Management).
--   bill_step_qty        each step's own quantity on each line
--   bill_events          the bill's history: prepared, saved, sent,
--                        sent back (with the note), approved, raised
--   bill_event_lines     the quantities a save changed, from -> to
-- =====================================================================

ALTER TABLE bills
  ADD COLUMN desk ENUM('SITE','BILLING') NULL AFTER status,
  ADD COLUMN prepared_by INT UNSIGNED NULL AFTER created_by;

CREATE TABLE IF NOT EXISTS bill_step_qty (
  bill_id     INT UNSIGNED  NOT NULL,
  wo_line_id  INT UNSIGNED  NOT NULL,
  step        ENUM('SITE','BILLING','GM','MGMT') NOT NULL,
  qty         DECIMAL(18,3) NOT NULL DEFAULT 0,
  user_id     INT UNSIGNED  NULL,
  updated_at  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (bill_id, wo_line_id, step),
  CONSTRAINT fk_bsq_bill FOREIGN KEY (bill_id)    REFERENCES bills (id) ON DELETE CASCADE,
  CONSTRAINT fk_bsq_line FOREIGN KEY (wo_line_id) REFERENCES work_order_lines (id),
  CONSTRAINT fk_bsq_user FOREIGN KEY (user_id)    REFERENCES users (id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS bill_events (
  id          INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  bill_id     INT UNSIGNED  NOT NULL,
  action      VARCHAR(24)   NOT NULL,   -- PREPARED, SAVED, SENT, SENT_BACK, APPROVED, RAISED, CANCELLED
  step        ENUM('SITE','BILLING','GM','MGMT') NULL,
  to_step     ENUM('SITE','BILLING','GM','MGMT','DONE') NULL,
  note        VARCHAR(500)  NULL,
  user_id     INT UNSIGNED  NULL,
  created_at  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_bev_bill (bill_id),
  CONSTRAINT fk_bev_bill FOREIGN KEY (bill_id) REFERENCES bills (id) ON DELETE CASCADE,
  CONSTRAINT fk_bev_user FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS bill_event_lines (
  event_id    INT UNSIGNED  NOT NULL,
  wo_line_id  INT UNSIGNED  NOT NULL,
  from_qty    DECIMAL(18,3) NULL,
  to_qty      DECIMAL(18,3) NOT NULL,
  PRIMARY KEY (event_id, wo_line_id),
  CONSTRAINT fk_bevl_ev   FOREIGN KEY (event_id)   REFERENCES bill_events (id) ON DELETE CASCADE,
  CONSTRAINT fk_bevl_line FOREIGN KEY (wo_line_id) REFERENCES work_order_lines (id)
) ENGINE=InnoDB;

-- bills Billing started before this: with Billing
UPDATE bills SET desk = 'BILLING' WHERE status = 'DRAFT' AND desk IS NULL;
