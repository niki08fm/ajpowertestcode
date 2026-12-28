-- =====================================================================
--  057_freight_gst.sql   (client, 28 Dec 2026)
--
--  Freight on a purchase order carries GST. Its rate is chosen with the
--  quote and kept on the order. Orders placed before have none (0%), and
--  no rate of theirs changes. The value of an order now includes its
--  freight everywhere; until now only the orders list and the PDF did.
-- =====================================================================
ALTER TABLE comparison_suppliers ADD COLUMN freight_gst DECIMAL(5,2) NOT NULL DEFAULT 0 AFTER freight;
ALTER TABLE purchase_orders      ADD COLUMN freight_gst DECIMAL(5,2) NOT NULL DEFAULT 0 AFTER freight;

CREATE OR REPLACE VIEW v_po_status AS
SELECT
  po.id AS po_id, po.doc_no, po.branch_id, po.supplier_id, po.status,
  po.po_date, po.expected_date, po.deliver_to_id,
  po.submitted_at, po.decided_at,
  sp.name AS supplier_name,
  d.name  AS deliver_to_name, d.site_type AS deliver_to_type,
  du.name AS decided_by_name,
  COUNT(l.po_line_id)              AS line_count,
  COALESCE(SUM(l.ordered_qty), 0)  AS ordered_qty,
  COALESCE(SUM(l.received_qty), 0) AS received_qty,
  COALESCE(SUM(l.pending_qty), 0)  AS pending_qty,
  -- the whole order: its lines with GST, and the freight with its GST
  COALESCE(SUM(l.total), 0) + po.freight + ROUND(po.freight * po.freight_gst / 100, 2) AS po_value,
  po.freight, po.freight_gst,
  ROUND(po.freight * po.freight_gst / 100, 2) AS freight_gst_amt,
  -- only a signed order is in the delivery pipeline at all
  CASE
    WHEN po.status <> 'APPROVED' THEN 'NOT_SENT'
    WHEN COALESCE(SUM(l.received_qty), 0) <= 0     THEN 'AWAITING'
    WHEN COALESCE(SUM(l.pending_qty), 0)  <= 0.0005 THEN 'RECEIVED'
    ELSE 'PARTIAL'
  END COLLATE utf8mb4_unicode_ci AS receipt_state,
  -- what the buyer's list is sorted and filtered by: one column that
  -- says where it is, whether that is a signature or a delivery
  CASE
    WHEN po.status = 'DRAFT'     THEN 'DRAFT'
    WHEN po.status = 'SUBMITTED' THEN 'AWAITING_GM'
    WHEN po.status = 'RETURNED'  THEN 'RETURNED'
    WHEN po.status = 'CANCELLED' THEN 'CANCELLED'
    WHEN COALESCE(SUM(l.received_qty), 0) <= 0      THEN 'AWAITING'
    WHEN COALESCE(SUM(l.pending_qty), 0)  <= 0.0005 THEN 'RECEIVED'
    ELSE 'PARTIAL'
  END COLLATE utf8mb4_unicode_ci AS stage,
  (po.expected_date IS NOT NULL
    AND po.expected_date < CURDATE()
    AND po.status = 'APPROVED'
    AND COALESCE(SUM(l.pending_qty), 0) > 0.0005) AS overdue
FROM purchase_orders po
JOIN suppliers sp ON sp.id = po.supplier_id
JOIN sites d      ON d.id  = po.deliver_to_id
LEFT JOIN users du ON du.id = po.decided_by
LEFT JOIN v_po_line_status l ON l.po_id = po.id
GROUP BY po.id;
