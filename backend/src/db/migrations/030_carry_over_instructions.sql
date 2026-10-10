-- =====================================================================
--  Carrying over what already reached a store.
--
--  Before instructions existed, the store sent whatever it liked. An
--  approved PRN whose purchase order had already been received at a
--  store, but not yet sent on, would otherwise be stuck: the Store may
--  now only send what is instructed, and Procurement has nothing left
--  to decide on it. This releases exactly that quantity, once, as a
--  CARRIED instruction. On a fresh database it inserts nothing.
--
--  Idempotent: a PRN item that already has any instruction is skipped.
-- =====================================================================
INSERT INTO dispatch_instructions (branch_id, store_id, site_id, indent_id, item_id, qty, source)
SELECT i.branch_id, r.store_id, i.site_id, r.indent_id, r.item_id,
       ROUND(r.received_store_qty - COALESCE(s.sent_qty, 0), 3), 'CARRIED'
FROM (
  SELECT pli.indent_id, pol.item_id, MAX(po.deliver_to_id) AS store_id,
         SUM(CASE WHEN pol.qty > 0 THEN ls.received_qty * (pli.qty / pol.qty) ELSE 0 END)
           AS received_store_qty
  FROM po_line_indents pli
  JOIN purchase_order_lines pol ON pol.id = pli.po_line_id
  JOIN purchase_orders po       ON po.id  = pol.po_id
  JOIN sites d                  ON d.id   = po.deliver_to_id AND d.site_type = 'STORE'
  JOIN v_po_line_status ls      ON ls.po_line_id = pol.id
  WHERE po.status = 'APPROVED'
  GROUP BY pli.indent_id, pol.item_id
) r
JOIN indents i ON i.id = r.indent_id AND i.status = 'APPROVED'
LEFT JOIN (
  SELECT dli.indent_id, dl.item_id, SUM(dli.qty) AS sent_qty
  FROM dc_line_indents dli
  JOIN delivery_challan_lines dl ON dl.id = dli.dc_line_id
  JOIN delivery_challans dc      ON dc.id = dl.dc_id
  WHERE dc.status IN ('DISPATCHED','PART_ACK','ACKNOWLEDGED')
  GROUP BY dli.indent_id, dl.item_id
) s ON s.indent_id = r.indent_id AND s.item_id = r.item_id
WHERE r.received_store_qty - COALESCE(s.sent_qty, 0) > 0.0005
  AND NOT EXISTS (SELECT 1 FROM dispatch_instructions di
                   WHERE di.indent_id = r.indent_id AND di.item_id = r.item_id);
