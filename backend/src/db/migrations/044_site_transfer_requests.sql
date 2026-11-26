-- =====================================================================
-- A site asks another site for material (26 Nov 2026): TI.
--
-- Until now only Procurement could move material between sites, and
-- only to answer an approved PRN (TR). Now a site may ask any other
-- site of its branch for material it holds, with no PRN behind it:
--
--   TI  raised by the site that needs it  ->  PENDING
--       Procurement approves              ->  SUBMITTED (with the site asked)
--         or rejects                      ->  REJECTED, decided at Procurement
--       the site asked accepts            ->  ACCEPTED, then packs and sends
--         or rejects                      ->  REJECTED
--
-- From SUBMITTED on, a TI is answered and sent exactly like a TR: the
-- same screen, the same challan, the same receipt at the far end.
--
-- Additive: indent_id and store_id may now be empty (a TI answers no
-- PRN, and no store asked for it), one new status, four new columns.
-- Every TR already written keeps its values and reads the same.
-- =====================================================================

ALTER TABLE transfer_requests
  MODIFY COLUMN store_id  INT UNSIGNED NULL,
  MODIFY COLUMN indent_id INT UNSIGNED NULL,
  MODIFY COLUMN status ENUM('PENDING','SUBMITTED','ACCEPTED','REJECTED','CANCELLED')
         NOT NULL DEFAULT 'SUBMITTED',
  ADD COLUMN origin    ENUM('STORE','SITE') NOT NULL DEFAULT 'STORE' AFTER doc_no,
  ADD COLUMN proc_at   DATETIME     NULL AFTER raised_by,
  ADD COLUMN proc_by   INT UNSIGNED NULL AFTER proc_at,
  ADD COLUMN proc_note VARCHAR(400) NULL AFTER proc_by,
  ADD CONSTRAINT fk_tr_proc FOREIGN KEY (proc_by) REFERENCES users (id);

-- Restated: a TI has no PRN (LEFT JOIN), and two more states — waiting
-- for Procurement (APPROVAL), and stopped by Procurement (DECLINED).
CREATE OR REPLACE VIEW v_tr_status AS
SELECT
  r.id AS tr_id, r.doc_no, r.branch_id, r.status, r.store_id,
  r.from_site_id, f.name AS from_name, f.code AS from_code,
  r.to_site_id,   t.name AS to_name,   t.code AS to_code,
  r.indent_id, i.doc_no AS indent_no, i.needed_by AS indent_needed_by,
  r.request_date, r.needed_by, r.note,
  r.decided_at, r.decide_note, du.name AS decided_by_name, ru.name AS raised_by_name,
  COUNT(l.tr_line_id)               AS line_count,
  COALESCE(SUM(l.requested_qty), 0) AS requested_qty,
  COALESCE(SUM(l.sent_qty), 0)      AS sent_qty,
  COALESCE(SUM(l.acked_qty), 0)     AS acked_qty,
  COALESCE(SUM(l.pending_qty), 0)   AS pending_qty,
  CASE WHEN r.needed_by IS NOT NULL AND r.needed_by < CURDATE()
            AND r.status IN ('PENDING', 'SUBMITTED', 'ACCEPTED')
            AND COALESCE(SUM(l.pending_qty), 0) > 0.0005
       THEN DATEDIFF(CURDATE(), r.needed_by) ELSE 0 END AS days_late,
  CASE
    WHEN r.status = 'CANCELLED' THEN 'CANCELLED'
    WHEN r.status = 'PENDING'   THEN 'APPROVAL'
    WHEN r.status = 'REJECTED' AND r.origin = 'SITE' AND r.decided_at IS NULL THEN 'DECLINED'
    WHEN r.status = 'REJECTED'  THEN 'REJECTED'
    WHEN r.status = 'SUBMITTED' THEN 'AWAITING'
    WHEN COALESCE(SUM(l.sent_qty), 0) <= 0.0005   THEN 'TO_SEND'
    WHEN COALESCE(SUM(l.pending_qty), 0) > 0.0005 THEN 'PART_SENT'
    WHEN COALESCE(SUM(l.acked_qty), 0)
         >= COALESCE(SUM(l.sent_qty), 0) - 0.0005 THEN 'COMPLETE'
    ELSE 'IN_TRANSIT'
  END COLLATE utf8mb4_unicode_ci AS state,
  r.origin, r.proc_at, r.proc_note, pu.name AS proc_by_name
FROM transfer_requests r
JOIN sites f       ON f.id = r.from_site_id
JOIN sites t       ON t.id = r.to_site_id
LEFT JOIN indents i ON i.id = r.indent_id
LEFT JOIN users du ON du.id = r.decided_by
LEFT JOIN users ru ON ru.id = r.raised_by
LEFT JOIN users pu ON pu.id = r.proc_by
LEFT JOIN v_tr_line_status l ON l.tr_id = r.id
GROUP BY r.id;
