-- =====================================================================
--  Rate only (RA) work order lines.
--
--  A client often agrees a rate for a line without a quantity: "supply
--  and fix as required, at so much a metre". On their sheet the
--  quantity reads RA. Here it is a quantity of 0, and every screen
--  shows it as RA.
--
--  An RA line has no quantity, so it has no estimate to measure an
--  indent against. The site may indent against it as much as the work
--  needs, and none of it is "over", with one exception: a BOQ with a
--  hard stop. The rule there does not change. Nothing goes past the
--  estimate, and the estimate on an RA line is whatever Planning typed,
--  usually nothing.
--
--  An amendment that gives the line a quantity makes it an ordinary
--  line again. RA is the effective quantity being 0, not a flag that
--  someone has to remember to clear.
-- =====================================================================

ALTER TABLE work_order_lines DROP CHECK ck_wol_qty;
ALTER TABLE work_order_lines ADD CONSTRAINT ck_wol_qty CHECK (qty >= 0);

CREATE OR REPLACE VIEW v_boq_wo_line AS
SELECT
  bwl.id AS boq_wo_line_id, bwl.boq_id, bwl.wo_line_id,
  wol.sno, wol.description, wol.uom_id, u.code AS uom,
  wol.qty        AS contracted_qty,
  bwl.var_qty,
  (wol.qty + bwl.var_qty) AS effective_qty,
  bwl.est_qty    AS contracted_est,
  (bwl.est_qty + bwl.var_qty) AS effective_est,
  wol.supply_rate, wol.inst_rate, wol.line_total,
  (SELECT COUNT(*) FROM boq_lines bl WHERE bl.boq_wo_line_id = bwl.id) AS item_count,
  ((wol.qty + bwl.var_qty) = 0) AS is_ra
FROM boq_wo_lines bwl
JOIN work_order_lines wol ON wol.id = bwl.wo_line_id
JOIN uoms u ON u.id = wol.uom_id;

-- as in 006, and: an RA line under a BOQ that allows indenting past
-- the estimate has no ceiling and is never over
CREATE OR REPLACE VIEW v_boq_line_status AS
SELECT
  bl.id AS boq_line_id, bl.boq_id, b.site_id, b.branch_id,
  b.status AS boq_status, b.over_allow, b.over_pct,
  bwl.id AS boq_wo_line_id, bwl.wo_line_id,
  wol.sno AS wo_sno, wol.description AS wo_description,
  bl.sno, bl.item_id, it.code AS item_code, it.name AS item_name,
  bl.make_id, mk.name AS make_name, u.code AS uom,
  bl.item_qty, bl.boq_qty, bl.est_qty, bl.var_qty,
  (bl.est_qty + bl.var_qty) AS effective_est,
  m.approved_qty, m.pending_qty, m.committed_qty,
  ii.indented_qty AS item_indented_qty,
  (bl.est_qty + bl.var_qty - m.committed_qty) AS balance,
  CASE
    WHEN b.over_allow = 0 THEN (bl.est_qty + bl.var_qty)
    WHEN (wol.qty + bwl.var_qty) = 0 THEN NULL
    WHEN b.over_pct   = 0 THEN NULL
    ELSE ROUND((bl.est_qty + bl.var_qty) * (1 + b.over_pct / 100), 3)
  END AS ceiling_qty,
  CASE WHEN b.over_allow = 1 AND (wol.qty + bwl.var_qty) = 0 THEN 0
       ELSE GREATEST(m.committed_qty - (bl.est_qty + bl.var_qty), 0) END AS over_qty,
  CASE WHEN b.over_allow = 1 AND (wol.qty + bwl.var_qty) = 0 THEN 0
       WHEN (bl.est_qty + bl.var_qty) > 0
       THEN ROUND(GREATEST(m.committed_qty - (bl.est_qty + bl.var_qty), 0)
                  / (bl.est_qty + bl.var_qty) * 100, 2)
       ELSE 0 END AS over_pct_actual,
  ((wol.qty + bwl.var_qty) = 0) AS is_ra
FROM boq_lines bl
JOIN boqs b               ON b.id   = bl.boq_id
JOIN boq_wo_lines bwl     ON bwl.id = bl.boq_wo_line_id
JOIN work_order_lines wol ON wol.id = bwl.wo_line_id
JOIN items it             ON it.id  = bl.item_id
JOIN uoms u               ON u.id   = bl.uom_id
LEFT JOIN makes mk        ON mk.id  = bl.make_id
JOIN v_boq_line_movement m ON m.boq_line_id = bl.id
LEFT JOIN v_boq_item_indented ii ON ii.boq_id = bl.boq_id AND ii.item_id = bl.item_id;
