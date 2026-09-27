-- =====================================================================
--  A PRN sent wholly from the store is at the store.
--
--  Without this, a PRN whose every item Procurement sent from store
--  stock (no purchase order at all) read "Awaiting PO" until the Store
--  dispatched it, and stayed on Procurement's To buy list with nothing
--  left to buy. Same view as 029, with one more stage rule.
-- =====================================================================
CREATE OR REPLACE VIEW v_indent_pipeline AS
SELECT
  i.id AS indent_id, i.doc_no, i.site_id, i.branch_id, i.status,
  i.indent_date, i.needed_by,
  COUNT(f.item_id)                    AS item_count,
  COALESCE(SUM(f.indented_qty), 0)    AS indented_qty,
  COALESCE(SUM(f.committed_qty), 0)   AS committed_qty,
  COALESCE(SUM(f.ordered_qty), 0)     AS ordered_qty,
  COALESCE(SUM(f.pending_gm_qty), 0)  AS pending_gm_qty,
  COALESCE(SUM(f.received_qty), 0)    AS received_qty,
  COALESCE(SUM(f.issued_qty), 0)      AS issued_qty,
  COALESCE(SUM(f.at_site_qty), 0)     AS at_site_qty,
  COALESCE(SUM(f.in_transit_qty), 0)  AS in_transit_qty,
  COALESCE(SUM(f.to_order_qty), 0)    AS to_order_qty,
  COALESCE(SUM(f.to_receive_qty), 0)  AS to_receive_qty,
  COALESCE(SUM(f.to_deliver_qty), 0)  AS to_deliver_qty,
  COALESCE(SUM(f.to_decide_qty), 0)   AS to_decide_qty,
  COALESCE(SUM(f.ready_qty), 0)       AS ready_qty,
  COALESCE(SUM(f.at_store_qty), 0)    AS at_store_qty,
  COALESCE(SUM(f.being_bought_qty), 0) AS being_bought_qty,
  (SELECT COUNT(DISTINCT poi.po_id) FROM purchase_order_indents poi
     JOIN purchase_orders p2 ON p2.id = poi.po_id
    WHERE poi.indent_id = i.id AND p2.status <> 'CANCELLED') AS po_count,
  CASE
    WHEN i.status <> 'APPROVED' THEN 'NOT_APPROVED'
    WHEN COALESCE(SUM(f.at_site_qty), 0) > 0
     AND COALESCE(SUM(f.to_deliver_qty), 0) <= 0.0005 THEN 'AT_SITE'
    WHEN COALESCE(SUM(f.at_site_qty), 0) > 0          THEN 'PART_AT_SITE'
    WHEN COALESCE(SUM(f.in_transit_qty), 0) > 0.0005  THEN 'IN_TRANSIT'
    -- everything decided, nothing still being bought, and something held
    -- at the store for it: the Store's to send, not a purchase to make
    WHEN COALESCE(SUM(f.at_store_qty), 0) > 0.0005
     AND COALESCE(SUM(f.to_decide_qty), 0) <= 0.0005
     AND COALESCE(SUM(f.being_bought_qty), 0) <= 0.0005 THEN 'AT_STORE'
    WHEN COALESCE(SUM(f.received_qty), 0) > 0
     AND COALESCE(SUM(f.to_receive_qty), 0) <= 0.0005 THEN 'AT_STORE'
    WHEN COALESCE(SUM(f.received_qty), 0) > 0         THEN 'PART_RECEIVED'
    WHEN COALESCE(SUM(f.ordered_qty), 0) > 0
     AND COALESCE(SUM(f.to_order_qty), 0) <= 0.0005   THEN 'ORDERED'
    WHEN COALESCE(SUM(f.ordered_qty), 0) > 0          THEN 'PART_ORDERED'
    WHEN COALESCE(SUM(f.pending_gm_qty), 0) > 0       THEN 'PO_WITH_GM'
    ELSE 'AWAITING_PO'
  END COLLATE utf8mb4_unicode_ci AS stage
FROM indents i
LEFT JOIN v_indent_item_flow f ON f.indent_id = i.id
GROUP BY i.id;
