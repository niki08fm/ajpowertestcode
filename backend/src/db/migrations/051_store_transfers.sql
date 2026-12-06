-- =====================================================================
-- Every branch has its own central store, and stock moves between them
-- (6 Dec 2026).
--
-- 1. Procurement chooses the store. Deciding a PRN, Procurement sees the
--    free stock in every central store — Hyderabad, Pune, Bengaluru —
--    and says how much each one sends. The instruction already names
--    its store (dispatch_instructions.store_id), so nothing changes in
--    the tables for this: the store chosen finds the PRN in its own
--    queue, packs it and sends it, whatever branch the site is in.
--
-- 2. Store to store (ST). A store sends stock to another store only
--    with Procurement's approval:
--
--      ST  raised by the store that sends   ->  PENDING
--          Procurement approves             ->  ACCEPTED (to send)
--            or rejects, with a reason      ->  REJECTED
--          the store sends it on a challan; the other store signs for it
--
--    It is a transfer request (transfer_requests) of a third origin,
--    STORES: from_site_id and to_site_id are both stores, no PRN. From
--    ACCEPTED on it is sent and received exactly like a TR or a TI.
--
--    What a store has promised to another store is held: from the
--    moment it is raised until it leaves, it is not free to promise to
--    a PRN (v_store_held).
--
-- Additive: one more origin, the two views restated.
-- =====================================================================

ALTER TABLE transfer_requests
  MODIFY COLUMN origin ENUM('STORE','SITE','STORES') NOT NULL DEFAULT 'STORE';

-- held at a store: instructed for a PRN and not yet sent, and promised
-- to another store and not yet sent
CREATE OR REPLACE VIEW v_store_held AS
SELECT store_id, item_id, ROUND(SUM(q), 3) AS held_qty
FROM (
  SELECT store_id, item_id, held_qty AS q FROM v_instruction_status
  UNION ALL
  SELECT r.from_site_id AS store_id, l.item_id, l.pending_qty AS q
    FROM transfer_requests r JOIN v_tr_line_status l ON l.tr_id = r.id
   WHERE r.origin = 'STORES' AND r.status IN ('PENDING', 'ACCEPTED')
) x
GROUP BY store_id, item_id;

-- Restated: a store transfer stopped by Procurement reads DECLINED, as a
-- TI does; everything else as in 044.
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
    WHEN r.status = 'REJECTED' AND r.origin IN ('SITE', 'STORES') AND r.decided_at IS NULL THEN 'DECLINED'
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
