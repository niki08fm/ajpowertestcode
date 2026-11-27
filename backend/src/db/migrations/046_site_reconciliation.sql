-- =====================================================================
-- Site reconciliation and stock audit (27 Nov 2026): REC.
--
-- Billing starts it, for a site that has a raised RA bill (it is done
-- at the final stage; it never blocks billing). For every item that
-- moved at the site it puts down, from the books:
--
--   received at site  (store challans signed for + supplier deliveries)
-- + received from other sites
-- - sent to other sites
-- - sent back to the store
-- = brought to site
-- - used as per billing (billed work qty x item qty per unit, from the BOQ)
-- = should be at site                 ...what is left there at the end
--
-- Every item is then counted at the site, to verify that what should be
-- there is physically there. Two checks, set side by side:
--   books − system  = consumed over the bill (issued more than billed)
--   system − count  = missing outright (not there, not recorded)
-- An item is done only when books, system and count all agree. Anything
-- else needs a reason and goes up: the PM checks it (unless the PM counted it), then the GM,
-- then Management. Each signs item by item: an item accepted goes on;
-- an item sent back goes to the site to count again (the next round).
-- What Management accepts is written off: an ADJUST movement brings the
-- site stock to the count, at the site's latest rate.
--
-- The figures are kept as they stood when the audit was raised (and the
-- system stock as it stood when each count was handed in), so the paper
-- reads the same later. Stock itself is never stored: it is the ledger.
-- =====================================================================

CREATE TABLE IF NOT EXISTS site_recons (
  id          INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  doc_no      VARCHAR(32)   NOT NULL,
  branch_id   INT UNSIGNED  NOT NULL,
  site_id     INT UNSIGNED  NOT NULL,
  bill_id     INT UNSIGNED  NOT NULL,             -- the RA bill it was raised after
  status      ENUM('OPEN','CLOSED','CANCELLED') NOT NULL DEFAULT 'OPEN',
  due_on      DATE          NULL,
  note        VARCHAR(400)  NULL,
  raised_by   INT UNSIGNED  NULL,
  closed_at   DATETIME      NULL,
  created_at  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_rec_doc (doc_no),
  KEY ix_rec_site (site_id, status),
  CONSTRAINT fk_rec_site   FOREIGN KEY (site_id)   REFERENCES sites (id),
  CONSTRAINT fk_rec_branch FOREIGN KEY (branch_id) REFERENCES branches (id),
  CONSTRAINT fk_rec_bill   FOREIGN KEY (bill_id)   REFERENCES bills (id),
  CONSTRAINT fk_rec_by     FOREIGN KEY (raised_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS site_recon_lines (
  id            INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  recon_id      INT UNSIGNED  NOT NULL,
  item_id       INT UNSIGNED  NOT NULL,
  uom_id        INT UNSIGNED  NOT NULL,
  -- the books when the audit was raised
  received      DECIMAL(18,3) NOT NULL DEFAULT 0,
  from_sites    DECIMAL(18,3) NOT NULL DEFAULT 0,
  to_sites      DECIMAL(18,3) NOT NULL DEFAULT 0,
  to_store      DECIMAL(18,3) NOT NULL DEFAULT 0,
  billed_use    DECIMAL(18,3) NOT NULL DEFAULT 0,
  system_qty    DECIMAL(18,3) NOT NULL DEFAULT 0,  -- site stock; taken again when the count is handed in
  -- the count
  counted_qty   DECIMAL(18,3) NULL,
  reason        ENUM('DAMAGED','MISSING','USED_NOT_BILLED','OVER_ISSUED','WRONG_ENTRY','EXCESS','OTHER') NULL,
  reason_note   VARCHAR(300)  NULL,
  counted_by    INT UNSIGNED  NULL,
  -- where it is: with the site to count, with an approver, or done
  stage         ENUM('COUNT','PM','GM','MGMT','DONE') NOT NULL DEFAULT 'COUNT',
  round         TINYINT UNSIGNED NOT NULL DEFAULT 1,
  back_note     VARCHAR(400)  NULL,                -- why it was last sent back
  -- the write-off, when Management accepts a difference
  adjusted_qty  DECIMAL(18,3) NULL,
  rate          DECIMAL(18,2) NULL,
  done_at       DATETIME      NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_recl_item (recon_id, item_id),
  KEY ix_recl_stage (recon_id, stage),
  CONSTRAINT fk_recl_rec  FOREIGN KEY (recon_id) REFERENCES site_recons (id),
  CONSTRAINT fk_recl_item FOREIGN KEY (item_id)  REFERENCES items (id),
  CONSTRAINT fk_recl_uom  FOREIGN KEY (uom_id)   REFERENCES uoms (id),
  CONSTRAINT fk_recl_by   FOREIGN KEY (counted_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS site_recon_events (
  id          INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  recon_id    INT UNSIGNED  NOT NULL,
  action      VARCHAR(24)   NOT NULL,   -- RAISED, SUBMITTED, PM_OK, GM_OK, ACCEPTED, SENT_BACK, CLOSED, CANCELLED
  stage       VARCHAR(8)    NULL,
  round       TINYINT UNSIGNED NULL,
  items       SMALLINT UNSIGNED NULL,   -- how many items the step covered
  user_id     INT UNSIGNED  NULL,
  note        VARCHAR(400)  NULL,
  created_at  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_rece_rec (recon_id),
  CONSTRAINT fk_rece_rec  FOREIGN KEY (recon_id) REFERENCES site_recons (id),
  CONSTRAINT fk_rece_user FOREIGN KEY (user_id)  REFERENCES users (id)
) ENGINE=InnoDB;
