-- =====================================================================
--  Procurement decides, the Store dispatches.
--  Spec: docs/superpowers/specs/2026-09-27-procurement-dispatch-instructions-design.md
--
--  An instruction says: send this much of this item, for this PRN, from
--  this store. Procurement raises one to send from stock; a confirmed
--  GRN raises one for what arrived; migration 030 carries over what had
--  already arrived before this change. Instructions are never edited.
--
--  ready = instructed − on any challan that is not cancelled (drafts
--          included, so two drafts cannot claim the same quantity)
--  held  = instructed − on dispatched challans (a draft leaves the stock
--          on the shelf, so it is still held)
-- =====================================================================

CREATE TABLE dispatch_instructions (
  id          INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  branch_id   INT UNSIGNED  NOT NULL,
  store_id    INT UNSIGNED  NOT NULL,
  site_id     INT UNSIGNED  NOT NULL,
  indent_id   INT UNSIGNED  NOT NULL,
  item_id     INT UNSIGNED  NOT NULL,
  make_id     INT UNSIGNED  NULL,
  qty         DECIMAL(18,3) NOT NULL,
  source      ENUM('PROCUREMENT','GRN','CARRIED') NOT NULL,
  po_id       INT UNSIGNED  NULL,
  po_line_id  INT UNSIGNED  NULL,
  grn_id      INT UNSIGNED  NULL,
  created_by  INT UNSIGNED  NULL,
  created_at  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY ix_di_store_item (store_id, item_id),
  KEY ix_di_indent_item (indent_id, item_id),
  KEY ix_di_poline (po_line_id, indent_id),
  CONSTRAINT fk_di_br    FOREIGN KEY (branch_id)  REFERENCES branches (id),
  CONSTRAINT fk_di_store FOREIGN KEY (store_id)   REFERENCES sites (id),
  CONSTRAINT fk_di_site  FOREIGN KEY (site_id)    REFERENCES sites (id),
  CONSTRAINT fk_di_ind   FOREIGN KEY (indent_id)  REFERENCES indents (id),
  CONSTRAINT fk_di_item  FOREIGN KEY (item_id)    REFERENCES items (id),
  CONSTRAINT fk_di_make  FOREIGN KEY (make_id)    REFERENCES makes (id),
  CONSTRAINT fk_di_po    FOREIGN KEY (po_id)      REFERENCES purchase_orders (id),
  CONSTRAINT fk_di_pol   FOREIGN KEY (po_line_id) REFERENCES purchase_order_lines (id),
  CONSTRAINT fk_di_grn   FOREIGN KEY (grn_id)     REFERENCES goods_receipts (id),
  CONSTRAINT fk_di_by    FOREIGN KEY (created_by) REFERENCES users (id),
  CONSTRAINT ck_di_qty   CHECK (qty > 0)
) ENGINE=InnoDB;

CREATE TABLE dc_line_instructions (
  dc_line_id     INT UNSIGNED  NOT NULL,
  instruction_id INT UNSIGNED  NOT NULL,
  qty            DECIMAL(18,3) NOT NULL,
  PRIMARY KEY (dc_line_id, instruction_id),
  KEY ix_dcx_ins (instruction_id),
  CONSTRAINT fk_dcx_line FOREIGN KEY (dc_line_id)     REFERENCES delivery_challan_lines (id) ON DELETE CASCADE,
  CONSTRAINT fk_dcx_ins  FOREIGN KEY (instruction_id) REFERENCES dispatch_instructions (id),
  CONSTRAINT ck_dcx_qty  CHECK (qty > 0)
) ENGINE=InnoDB;

-- how the lorry travels; vehicle_no and driver already exist
ALTER TABLE delivery_challans
  ADD COLUMN transport_mode ENUM('OWN','HIRED') NULL AFTER driver,
  ADD COLUMN transporter    VARCHAR(120) NULL AFTER transport_mode,
  ADD COLUMN driver_phone   VARCHAR(20)  NULL AFTER transporter,
  ADD COLUMN lr_no          VARCHAR(40)  NULL AFTER driver_phone;

CREATE OR REPLACE VIEW v_instruction_status AS
SELECT
  di.id AS instruction_id, di.branch_id, di.store_id, di.site_id, di.indent_id,
  di.item_id, di.make_id, di.qty, di.source, di.po_id, di.po_line_id, di.grn_id,
  di.created_by, di.created_at,
  ROUND(COALESCE(SUM(CASE WHEN dc.status <> 'CANCELLED' THEN x.qty END), 0), 3) AS linked_qty,
  ROUND(COALESCE(SUM(CASE WHEN dc.status IN ('DISPATCHED','PART_ACK','ACKNOWLEDGED')
                          THEN x.qty END), 0), 3) AS dispatched_qty,
  GREATEST(ROUND(di.qty - COALESCE(SUM(CASE WHEN dc.status <> 'CANCELLED' THEN x.qty END), 0), 3), 0)
    AS ready_qty,
  GREATEST(ROUND(di.qty - COALESCE(SUM(CASE WHEN dc.status IN ('DISPATCHED','PART_ACK','ACKNOWLEDGED')
                                            THEN x.qty END), 0), 3), 0)
    AS held_qty
FROM dispatch_instructions di
LEFT JOIN dc_line_instructions x    ON x.instruction_id = di.id
LEFT JOIN delivery_challan_lines dl ON dl.id = x.dc_line_id
LEFT JOIN delivery_challans dc      ON dc.id = dl.dc_id
GROUP BY di.id;

CREATE OR REPLACE VIEW v_store_held AS
SELECT store_id, item_id, ROUND(SUM(held_qty), 3) AS held_qty
FROM v_instruction_status
GROUP BY store_id, item_id;

-- ------------------------------------------- the PRN item, once more
-- to_decide    = requested − sent from stock by Procurement − on a PO
--                − sent by other means (challans not linked to an
--                instruction: before this change, or transfers)
-- to_order     = to_decide: the buying sheet offers only what is undecided
-- at_store     = held for this PRN at a store (instructed, not dispatched)
-- being_bought = what is left once every measured part is taken away:
--                requested − to_decide − at_store − on the road − received.
--                For new PRNs this equals "on a PO, not yet released by a
--                GRN or received at site", and the five always add up.
CREATE OR REPLACE VIEW v_indent_item_flow AS
SELECT f.*,
  GREATEST(ROUND(f.indented_qty - f.to_decide_qty - f.at_store_qty
                 - f.in_transit_qty - f.at_site_qty, 3), 0) AS being_bought_qty
FROM (
  SELECT
    r.indent_id, r.item_id, r.make_id,
    r.item_code, r.item_name, r.uom, r.make_name,
    r.qty AS indented_qty,
    COALESCE(o.committed_qty, 0)  AS committed_qty,
    COALESCE(o.ordered_qty, 0)    AS ordered_qty,
    COALESCE(o.pending_gm_qty, 0) AS pending_gm_qty,
    COALESCE(o.received_qty, 0)   AS received_qty,
    COALESCE(d.sent_qty, 0)       AS issued_qty,
    ROUND(COALESCE(o.direct_qty, 0) + COALESCE(d.acked_qty, 0), 3) AS at_site_qty,
    COALESCE(d.in_transit_qty, 0) AS in_transit_qty,
    COALESCE(x.from_stock_qty, 0) AS from_stock_qty,
    COALESCE(x.instructed_qty, 0) AS instructed_qty,
    COALESCE(x.ready_qty, 0)      AS ready_qty,
    COALESCE(x.held_qty, 0)       AS at_store_qty,
    GREATEST(ROUND(COALESCE(d.sent_qty, 0) - COALESCE(x.dispatched_qty, 0), 3), 0) AS sent_other_qty,
    GREATEST(ROUND(r.qty - COALESCE(o.committed_qty, 0) - COALESCE(x.from_stock_qty, 0)
                   - GREATEST(COALESCE(d.sent_qty, 0) - COALESCE(x.dispatched_qty, 0), 0), 3), 0)
      AS to_decide_qty,
    GREATEST(ROUND(r.qty - COALESCE(o.committed_qty, 0) - COALESCE(x.from_stock_qty, 0)
                   - GREATEST(COALESCE(d.sent_qty, 0) - COALESCE(x.dispatched_qty, 0), 0), 3), 0)
      AS to_order_qty,
    GREATEST(ROUND(r.qty - COALESCE(o.received_qty, 0), 3), 0) AS to_receive_qty,
    GREATEST(ROUND(r.qty - COALESCE(o.direct_qty, 0) - COALESCE(d.acked_qty, 0), 3), 0)
      AS to_deliver_qty
  FROM v_indent_rollup r
  LEFT JOIN (
    SELECT
      pli.indent_id, pol.item_id,
      SUM(CASE WHEN po.status IN ('SUBMITTED','APPROVED') THEN pli.qty ELSE 0 END) AS committed_qty,
      SUM(CASE WHEN po.status = 'APPROVED'  THEN pli.qty ELSE 0 END) AS ordered_qty,
      SUM(CASE WHEN po.status = 'SUBMITTED' THEN pli.qty ELSE 0 END) AS pending_gm_qty,
      ROUND(SUM(CASE WHEN po.status = 'APPROVED' AND pol.qty > 0
               THEN ls.received_qty * (pli.qty / pol.qty) ELSE 0 END), 3) AS received_qty,
      ROUND(SUM(CASE WHEN po.status = 'APPROVED' AND pol.qty > 0 AND d2.site_type = 'SITE'
               THEN ls.received_qty * (pli.qty / pol.qty) ELSE 0 END), 3) AS direct_qty
    FROM po_line_indents pli
    JOIN purchase_order_lines pol ON pol.id = pli.po_line_id
    JOIN purchase_orders po       ON po.id  = pol.po_id
    JOIN sites d2                 ON d2.id  = po.deliver_to_id
    JOIN v_po_line_status ls      ON ls.po_line_id = pol.id
    WHERE po.status IN ('SUBMITTED','APPROVED')
    GROUP BY pli.indent_id, pol.item_id
  ) o ON o.indent_id = r.indent_id AND o.item_id = r.item_id
  LEFT JOIN (
    SELECT
      dli.indent_id, dl.item_id,
      SUM(dli.qty) AS sent_qty,
      ROUND(SUM(CASE WHEN dl.qty > 0
                THEN dls.acked_qty * (dli.qty / dl.qty) ELSE 0 END), 3) AS acked_qty,
      ROUND(SUM(CASE WHEN dl.qty > 0
                THEN dls.in_transit_qty * (dli.qty / dl.qty) ELSE 0 END), 3) AS in_transit_qty
    FROM dc_line_indents dli
    JOIN delivery_challan_lines dl ON dl.id = dli.dc_line_id
    JOIN delivery_challans dc      ON dc.id = dl.dc_id
    JOIN v_dc_line_status dls      ON dls.dc_line_id = dl.id
    WHERE dc.status IN ('DISPATCHED','PART_ACK','ACKNOWLEDGED')
    GROUP BY dli.indent_id, dl.item_id
  ) d ON d.indent_id = r.indent_id AND d.item_id = r.item_id
  LEFT JOIN (
    SELECT indent_id, item_id,
      ROUND(SUM(CASE WHEN source = 'PROCUREMENT' THEN qty ELSE 0 END), 3) AS from_stock_qty,
      ROUND(SUM(qty), 3)            AS instructed_qty,
      ROUND(SUM(ready_qty), 3)      AS ready_qty,
      ROUND(SUM(held_qty), 3)       AS held_qty,
      ROUND(SUM(dispatched_qty), 3) AS dispatched_qty
    FROM v_instruction_status
    GROUP BY indent_id, item_id
  ) x ON x.indent_id = r.indent_id AND x.item_id = r.item_id
) f;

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
