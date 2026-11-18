-- =============================================================================
-- Delete one project (site) and everything recorded against it.
--
-- What goes, for the named project only:
--   the site itself, its team, its work order (and draft), BOQs and amendments,
--   PRNs, the rate comparisons and purchase orders made for those PRNs, their
--   goods receipts, the challans to/from the site, transfers, store dispatch
--   instructions, damage and missing notes, site stock issues and returns,
--   site expenses (with photos), RA bills, approval chains, and every stock
--   movement those documents made — at the site and at the central store.
--
-- What stays: users, items, makes, suppliers, clients, branches, stores, other
-- projects, document number counters (numbers are not reused), and — unless
-- you switch it on below — the audit log.
--
-- It refuses to delete (and changes nothing) when any document is shared with
-- another project, or when removing the central store's movements would leave
-- its stock below zero. Read the message, then fix or ask.
--
-- HOW TO RUN (MySQL 8, on the live database, after a backup):
--   1. Back up first:
--        mysqldump --single-transaction --routines -h HOST -P PORT -u USER -p DBNAME > before_delete.sql
--   2. Load this file once:            SOURCE delete_project.sql;
--   3. Preview — changes nothing:      CALL ajp_delete_project('NI Systems', 0);
--   4. Delete — one transaction:       CALL ajp_delete_project('NI Systems', 1);
--   5. Remove the procedures:          DROP PROCEDURE ajp_delete_project; DROP PROCEDURE ajp_del_drop_helpers;
--
-- The name matches the site's name or code, ignoring case. If no site or more
-- than one site matches, it stops and says so.
-- =============================================================================

DROP PROCEDURE IF EXISTS ajp_delete_project;
DROP PROCEDURE IF EXISTS ajp_del_drop_helpers;
DELIMITER $$

CREATE PROCEDURE ajp_delete_project(IN p_site VARCHAR(200) CHARSET utf8mb4, IN p_go TINYINT)
BEGIN
  DECLARE v_site INT UNSIGNED;
  DECLARE v_n INT;
  DECLARE v_msg VARCHAR(500) CHARSET utf8mb4;
  -- set to 1 to also remove this project's lines from the audit log
  -- (the app treats the audit log as permanent; leave it at 0 unless you are sure)
  DECLARE v_also_audit TINYINT DEFAULT 0;

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    CALL ajp_del_drop_helpers();
    RESIGNAL;
  END;

  -- ---------------------------------------------------------------- the site
  SELECT COUNT(*) INTO v_n FROM sites WHERE (name COLLATE utf8mb4_general_ci = TRIM(p_site) COLLATE utf8mb4_general_ci OR code COLLATE utf8mb4_general_ci = TRIM(p_site) COLLATE utf8mb4_general_ci);
  IF v_n = 0 THEN
    SET v_msg = CONCAT('No project is named "', p_site, '". Check the name with: SELECT id, code, name FROM sites;');
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
  END IF;
  IF v_n > 1 THEN
    SET v_msg = CONCAT(v_n, ' projects match "', p_site, '". Use the exact code instead.');
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
  END IF;
  SELECT id INTO v_site FROM sites WHERE (name COLLATE utf8mb4_general_ci = TRIM(p_site) COLLATE utf8mb4_general_ci OR code COLLATE utf8mb4_general_ci = TRIM(p_site) COLLATE utf8mb4_general_ci);
  IF (SELECT is_central OR site_type <> 'SITE' FROM sites WHERE id = v_site) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'That is a store, not a project. This script deletes projects only.';
  END IF;

  -- ------------------------------------------------- collect what belongs to it
  -- (helper tables, dropped at the end; DDL runs before the transaction)
  CALL ajp_del_drop_helpers();
  CREATE TABLE zz_del_ind (id INT UNSIGNED PRIMARY KEY) SELECT id FROM indents WHERE site_id = v_site;
  CREATE TABLE zz_del_wo  (id INT UNSIGNED PRIMARY KEY) SELECT id FROM work_orders WHERE site_id = v_site;
  CREATE TABLE zz_del_boq (id INT UNSIGNED PRIMARY KEY) SELECT id FROM boqs WHERE site_id = v_site OR work_order_id IN (SELECT id FROM zz_del_wo);
  CREATE TABLE zz_del_po  (id INT UNSIGNED PRIMARY KEY) SELECT DISTINCT x.id FROM (
      SELECT po_id AS id FROM purchase_order_indents WHERE indent_id IN (SELECT id FROM zz_del_ind)
      UNION SELECT pl.po_id FROM po_line_indents pli JOIN purchase_order_lines pl ON pl.id = pli.po_line_id WHERE pli.indent_id IN (SELECT id FROM zz_del_ind)
      UNION SELECT id FROM purchase_orders WHERE deliver_to_id = v_site) x;
  CREATE TABLE zz_del_cmp (id INT UNSIGNED PRIMARY KEY) SELECT DISTINCT x.id FROM (
      SELECT comparison_id AS id FROM comparison_indents WHERE indent_id IN (SELECT id FROM zz_del_ind)
      UNION SELECT comparison_id FROM purchase_orders WHERE id IN (SELECT id FROM zz_del_po) AND comparison_id IS NOT NULL) x;
  CREATE TABLE zz_del_grn (id INT UNSIGNED PRIMARY KEY) SELECT id FROM goods_receipts WHERE po_id IN (SELECT id FROM zz_del_po) OR received_at = v_site;
  CREATE TABLE zz_del_dc  (id INT UNSIGNED PRIMARY KEY) SELECT DISTINCT x.id FROM (
      SELECT id FROM delivery_challans WHERE to_site_id = v_site OR from_site_id = v_site
      UNION SELECT dl.dc_id FROM dc_line_indents dli JOIN delivery_challan_lines dl ON dl.id = dli.dc_line_id WHERE dli.indent_id IN (SELECT id FROM zz_del_ind)) x;
  CREATE TABLE zz_del_tr  (id INT UNSIGNED PRIMARY KEY) SELECT id FROM transfer_requests
      WHERE from_site_id = v_site OR to_site_id = v_site OR indent_id IN (SELECT id FROM zz_del_ind);
  CREATE TABLE zz_del_di  (id INT UNSIGNED PRIMARY KEY) SELECT id FROM dispatch_instructions
      WHERE site_id = v_site OR indent_id IN (SELECT id FROM zz_del_ind) OR po_id IN (SELECT id FROM zz_del_po) OR grn_id IN (SELECT id FROM zz_del_grn);
  CREATE TABLE zz_del_sln (id INT UNSIGNED PRIMARY KEY) SELECT DISTINCT x.id FROM (
      SELECT id FROM stock_loss_notes WHERE store_id = v_site
      UNION SELECT note_id FROM stock_loss_lines WHERE indent_id IN (SELECT id FROM zz_del_ind)
      UNION SELECT sl.note_id FROM stock_loss_line_instructions sli JOIN stock_loss_lines sl ON sl.id = sli.line_id WHERE sli.instruction_id IN (SELECT id FROM zz_del_di)) x;
  CREATE TABLE zz_del_bill (id INT UNSIGNED PRIMARY KEY) SELECT id FROM bills WHERE site_id = v_site OR work_order_id IN (SELECT id FROM zz_del_wo);
  CREATE TABLE zz_del_exp (id INT UNSIGNED PRIMARY KEY) SELECT id FROM site_expenses WHERE site_id = v_site;
  CREATE TABLE zz_del_con (id INT UNSIGNED PRIMARY KEY) SELECT id FROM consumptions WHERE site_id = v_site OR boq_id IN (SELECT id FROM zz_del_boq);
  CREATE TABLE zz_del_ret (id INT UNSIGNED PRIMARY KEY) SELECT id FROM stock_returns WHERE site_id = v_site;
  CREATE TABLE zz_del_sr  (id INT UNSIGNED PRIMARY KEY) SELECT id FROM store_requests WHERE store_id = v_site;
  CREATE TABLE zz_del_amd (id INT UNSIGNED PRIMARY KEY) SELECT id FROM boq_amendments WHERE boq_id IN (SELECT id FROM zz_del_boq);
  CREATE TABLE zz_del_sm  (id BIGINT UNSIGNED PRIMARY KEY) SELECT id FROM stock_movements
      WHERE site_id = v_site
         OR (ref_type = 'GRN' AND ref_id IN (SELECT id FROM zz_del_grn))
         OR (ref_type = 'DC'  AND ref_id IN (SELECT id FROM zz_del_dc))
         OR (ref_type = 'DMG' AND ref_id IN (SELECT id FROM zz_del_sln))
         OR (ref_type = 'CON' AND ref_id IN (SELECT id FROM zz_del_con))
         OR (ref_type = 'RET' AND ref_id IN (SELECT id FROM zz_del_ret));
  CREATE TABLE zz_del_ch  (id BIGINT UNSIGNED PRIMARY KEY) SELECT id FROM approval_chains
      WHERE site_id = v_site
         OR (doc_type = 'PRN'        AND doc_id IN (SELECT id FROM zz_del_ind))
         OR (doc_type = 'PO'         AND doc_id IN (SELECT id FROM zz_del_po))
         OR (doc_type = 'COMPARISON' AND doc_id IN (SELECT id FROM zz_del_cmp))
         OR (doc_type = 'BOQ'        AND doc_id IN (SELECT id FROM zz_del_boq))
         OR (doc_type = 'BILL'       AND doc_id IN (SELECT id FROM zz_del_bill));

  -- ----------------------------------- safety: nothing may be shared with another project
  SELECT COUNT(*) INTO v_n FROM (
      SELECT po_id FROM purchase_order_indents WHERE po_id IN (SELECT id FROM zz_del_po) AND indent_id NOT IN (SELECT id FROM zz_del_ind)
      UNION ALL SELECT pl.po_id FROM po_line_indents pli JOIN purchase_order_lines pl ON pl.id = pli.po_line_id
        WHERE pl.po_id IN (SELECT id FROM zz_del_po) AND pli.indent_id NOT IN (SELECT id FROM zz_del_ind)
      UNION ALL SELECT pl.po_id FROM po_line_store_requests psr JOIN purchase_order_lines pl ON pl.id = psr.po_line_id
        WHERE pl.po_id IN (SELECT id FROM zz_del_po)) x;
  IF v_n > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Stopped: a purchase order of this project also covers another project or a store request. Nothing was deleted.';
  END IF;
  SELECT COUNT(*) INTO v_n FROM comparison_indents WHERE comparison_id IN (SELECT id FROM zz_del_cmp) AND indent_id NOT IN (SELECT id FROM zz_del_ind);
  SELECT v_n + COUNT(*) INTO v_n FROM purchase_orders WHERE comparison_id IN (SELECT id FROM zz_del_cmp) AND id NOT IN (SELECT id FROM zz_del_po);
  IF v_n > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Stopped: a rate comparison of this project also covers another project. Nothing was deleted.';
  END IF;
  SELECT COUNT(*) INTO v_n FROM dc_line_indents dli JOIN delivery_challan_lines dl ON dl.id = dli.dc_line_id
    WHERE dl.dc_id IN (SELECT id FROM zz_del_dc) AND dli.indent_id NOT IN (SELECT id FROM zz_del_ind);
  SELECT v_n + COUNT(*) INTO v_n FROM delivery_challans dc JOIN sites s ON s.id IN (dc.from_site_id, dc.to_site_id)
    WHERE dc.id IN (SELECT id FROM zz_del_dc) AND s.id <> v_site AND s.site_type = 'SITE' AND NOT s.is_central;
  IF v_n > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Stopped: a challan of this project also carries material for, or to, another project. Nothing was deleted.';
  END IF;
  SELECT COUNT(*) INTO v_n FROM transfer_requests tr JOIN sites s ON s.id IN (tr.from_site_id, tr.to_site_id)
    WHERE tr.id IN (SELECT id FROM zz_del_tr) AND s.id <> v_site AND s.site_type = 'SITE' AND NOT s.is_central;
  IF v_n > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Stopped: material was transferred between this project and another one. Nothing was deleted.';
  END IF;
  SELECT COUNT(*) INTO v_n FROM dispatch_instructions WHERE id IN (SELECT id FROM zz_del_di) AND indent_id IS NOT NULL AND indent_id NOT IN (SELECT id FROM zz_del_ind);
  SELECT v_n + COUNT(*) INTO v_n FROM stock_loss_lines WHERE note_id IN (SELECT id FROM zz_del_sln) AND indent_id IS NOT NULL AND indent_id NOT IN (SELECT id FROM zz_del_ind);
  IF v_n > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Stopped: a store dispatch or damage note of this project also covers another project. Nothing was deleted.';
  END IF;
  -- the central store keeps what it still holds: removing this project's receipts
  -- must not leave any item there below zero (it would, if that stock went on to another project)
  SELECT COUNT(*) INTO v_n FROM (
      SELECT m.site_id, m.item_id, COALESCE(m.make_id, 0) AS mk, SUM(m.qty) AS left_qty
        FROM stock_movements m
       WHERE m.site_id <> v_site AND m.id NOT IN (SELECT id FROM zz_del_sm)
         AND (m.site_id, m.item_id, COALESCE(m.make_id, 0)) IN (
             SELECT site_id, item_id, COALESCE(make_id, 0) FROM stock_movements WHERE id IN (SELECT id FROM zz_del_sm) AND site_id <> v_site)
       GROUP BY m.site_id, m.item_id, COALESCE(m.make_id, 0)
      HAVING SUM(m.qty) < -0.0005) x;
  IF v_n > 0 THEN
    SET v_msg = CONCAT('Stopped: ', v_n, ' item(s) at the central store would go below zero, because material received for this project was sent on to another one. Nothing was deleted.');
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
  END IF;

  -- ----------------------------------------------------------------- preview
  SELECT s.code, s.name, s.status, b.name AS branch FROM sites s JOIN branches b ON b.id = s.branch_id WHERE s.id = v_site;
  SELECT 'What will be removed' AS what, NULL AS how_many
  UNION ALL SELECT 'Work orders',               (SELECT COUNT(*) FROM zz_del_wo)
  UNION ALL SELECT 'BOQs',                      (SELECT COUNT(*) FROM zz_del_boq)
  UNION ALL SELECT 'BOQ amendments',            (SELECT COUNT(*) FROM zz_del_amd)
  UNION ALL SELECT 'PRNs',                      (SELECT COUNT(*) FROM zz_del_ind)
  UNION ALL SELECT 'Rate comparisons',          (SELECT COUNT(*) FROM zz_del_cmp)
  UNION ALL SELECT 'Purchase orders',           (SELECT COUNT(*) FROM zz_del_po)
  UNION ALL SELECT 'Goods receipts (GRNs)',     (SELECT COUNT(*) FROM zz_del_grn)
  UNION ALL SELECT 'Delivery challans',         (SELECT COUNT(*) FROM zz_del_dc)
  UNION ALL SELECT 'Transfers',                 (SELECT COUNT(*) FROM zz_del_tr)
  UNION ALL SELECT 'Store dispatch instructions',(SELECT COUNT(*) FROM zz_del_di)
  UNION ALL SELECT 'Damage / missing notes',    (SELECT COUNT(*) FROM zz_del_sln)
  UNION ALL SELECT 'Site issues (consumption)', (SELECT COUNT(*) FROM zz_del_con)
  UNION ALL SELECT 'Site returns',              (SELECT COUNT(*) FROM zz_del_ret)
  UNION ALL SELECT 'Site expenses',             (SELECT COUNT(*) FROM zz_del_exp)
  UNION ALL SELECT 'RA bills',                  (SELECT COUNT(*) FROM zz_del_bill)
  UNION ALL SELECT 'Approval chains',           (SELECT COUNT(*) FROM zz_del_ch)
  UNION ALL SELECT 'Stock movements',           (SELECT COUNT(*) FROM zz_del_sm)
  UNION ALL SELECT '  of which at the central store', (SELECT COUNT(*) FROM stock_movements WHERE id IN (SELECT id FROM zz_del_sm) AND site_id <> v_site)
  UNION ALL SELECT 'Team members unlinked (users kept)', (SELECT COUNT(*) FROM site_team WHERE site_id = v_site)
  UNION ALL SELECT 'Audit log lines (kept unless switched on)', (SELECT COUNT(*) FROM audit_log WHERE (entity = 'SITE' AND entity_id = v_site)
      OR doc_no IN (SELECT doc_no FROM indents WHERE id IN (SELECT id FROM zz_del_ind) UNION SELECT doc_no FROM purchase_orders WHERE id IN (SELECT id FROM zz_del_po)
                    UNION SELECT doc_no FROM goods_receipts WHERE id IN (SELECT id FROM zz_del_grn) UNION SELECT doc_no FROM delivery_challans WHERE id IN (SELECT id FROM zz_del_dc)
                    UNION SELECT doc_no FROM boqs WHERE id IN (SELECT id FROM zz_del_boq) UNION SELECT doc_no FROM comparisons WHERE id IN (SELECT id FROM zz_del_cmp)
                    UNION SELECT doc_no FROM bills WHERE id IN (SELECT id FROM zz_del_bill)));

  -- what the delete does to the central store's figures, item by item
  -- (+ means material sent to this project from the store's own stock comes back on the books;
  --  − means stock received for this project and still sitting in the store goes off them)
  SELECT st.name AS store, it.code AS item_code, it.name AS item, COALESCE(mk.name, '') AS make,
         ROUND(SUM(m.qty), 3) AS stock_now,
         ROUND(SUM(m.qty) - SUM(CASE WHEN d.id IS NOT NULL THEN m.qty ELSE 0 END), 3) AS stock_after,
         ROUND(-SUM(CASE WHEN d.id IS NOT NULL THEN m.qty ELSE 0 END), 3) AS change_qty
    FROM stock_movements m
    JOIN sites st ON st.id = m.site_id JOIN items it ON it.id = m.item_id LEFT JOIN makes mk ON mk.id = m.make_id
    LEFT JOIN zz_del_sm d ON d.id = m.id
   WHERE m.site_id <> v_site
     AND (m.site_id, m.item_id, COALESCE(m.make_id, 0)) IN (
         SELECT site_id, item_id, COALESCE(make_id, 0) FROM stock_movements WHERE id IN (SELECT id FROM zz_del_sm) AND site_id <> v_site)
   GROUP BY st.name, it.code, it.name, mk.name
  HAVING ABS(change_qty) > 0.0005
   ORDER BY st.name, it.code;

  IF p_go <> 1 THEN
    CALL ajp_del_drop_helpers();
    SELECT 'PREVIEW ONLY: nothing was deleted. Run CALL ajp_delete_project(<name>, 1) to delete.' AS result;
  ELSE
    START TRANSACTION;

    -- the audit log first (only if switched on), while the document numbers can still be looked up
    IF v_also_audit = 1 THEN
      DELETE FROM audit_log WHERE (entity = 'SITE' AND entity_id = v_site)
        OR doc_no IN (SELECT doc_no FROM indents WHERE id IN (SELECT id FROM zz_del_ind) UNION SELECT doc_no FROM purchase_orders WHERE id IN (SELECT id FROM zz_del_po)
                      UNION SELECT doc_no FROM goods_receipts WHERE id IN (SELECT id FROM zz_del_grn) UNION SELECT doc_no FROM delivery_challans WHERE id IN (SELECT id FROM zz_del_dc)
                      UNION SELECT doc_no FROM boqs WHERE id IN (SELECT id FROM zz_del_boq) UNION SELECT doc_no FROM comparisons WHERE id IN (SELECT id FROM zz_del_cmp)
                      UNION SELECT doc_no FROM bills WHERE id IN (SELECT id FROM zz_del_bill));
    END IF;

    -- approvals and stock
    DELETE FROM approval_chain_events WHERE chain_id IN (SELECT id FROM zz_del_ch);
    DELETE FROM approval_chains       WHERE id IN (SELECT id FROM zz_del_ch);
    DELETE FROM stock_movements       WHERE id IN (SELECT id FROM zz_del_sm);

    -- challans
    DELETE FROM dc_acknowledgement_lines WHERE ack_id IN (SELECT id FROM dc_acknowledgements WHERE dc_id IN (SELECT id FROM zz_del_dc));
    DELETE FROM dc_acknowledgements      WHERE dc_id IN (SELECT id FROM zz_del_dc);
    DELETE FROM dc_line_indents      WHERE dc_line_id IN (SELECT id FROM delivery_challan_lines WHERE dc_id IN (SELECT id FROM zz_del_dc)) OR indent_id IN (SELECT id FROM zz_del_ind);
    DELETE FROM dc_line_instructions WHERE dc_line_id IN (SELECT id FROM delivery_challan_lines WHERE dc_id IN (SELECT id FROM zz_del_dc)) OR instruction_id IN (SELECT id FROM zz_del_di);
    DELETE FROM dc_line_trs          WHERE dc_line_id IN (SELECT id FROM delivery_challan_lines WHERE dc_id IN (SELECT id FROM zz_del_dc)) OR tr_id IN (SELECT id FROM zz_del_tr);
    DELETE FROM delivery_challan_lines WHERE dc_id IN (SELECT id FROM zz_del_dc);
    DELETE FROM delivery_challans      WHERE id IN (SELECT id FROM zz_del_dc);

    -- damage and missing notes
    DELETE FROM stock_loss_line_instructions WHERE line_id IN (SELECT id FROM stock_loss_lines WHERE note_id IN (SELECT id FROM zz_del_sln)) OR instruction_id IN (SELECT id FROM zz_del_di);
    DELETE FROM stock_loss_photos WHERE line_id IN (SELECT id FROM stock_loss_lines WHERE note_id IN (SELECT id FROM zz_del_sln));
    DELETE FROM stock_loss_lines  WHERE note_id IN (SELECT id FROM zz_del_sln);
    DELETE FROM stock_loss_events WHERE note_id IN (SELECT id FROM zz_del_sln);
    DELETE FROM stock_audits      WHERE store_id = v_site OR loss_note_id IN (SELECT id FROM zz_del_sln);
    DELETE FROM stock_loss_notes  WHERE id IN (SELECT id FROM zz_del_sln);

    -- store dispatch instructions, receipts, orders, rate comparisons
    DELETE FROM dispatch_instructions WHERE id IN (SELECT id FROM zz_del_di);
    DELETE FROM goods_receipt_lines   WHERE grn_id IN (SELECT id FROM zz_del_grn);
    DELETE FROM goods_receipts        WHERE id IN (SELECT id FROM zz_del_grn);
    DELETE FROM po_line_indents        WHERE po_line_id IN (SELECT id FROM purchase_order_lines WHERE po_id IN (SELECT id FROM zz_del_po)) OR indent_id IN (SELECT id FROM zz_del_ind);
    DELETE FROM po_line_store_requests WHERE po_line_id IN (SELECT id FROM purchase_order_lines WHERE po_id IN (SELECT id FROM zz_del_po));
    DELETE FROM purchase_order_lines   WHERE po_id IN (SELECT id FROM zz_del_po);
    DELETE FROM purchase_order_indents WHERE po_id IN (SELECT id FROM zz_del_po) OR indent_id IN (SELECT id FROM zz_del_ind);
    DELETE FROM po_events              WHERE po_id IN (SELECT id FROM zz_del_po);
    DELETE FROM purchase_orders        WHERE id IN (SELECT id FROM zz_del_po);
    DELETE FROM comparison_quotes   WHERE comparison_item_id IN (SELECT id FROM comparison_items WHERE comparison_id IN (SELECT id FROM zz_del_cmp))
                                       OR comparison_supplier_id IN (SELECT id FROM comparison_suppliers WHERE comparison_id IN (SELECT id FROM zz_del_cmp));
    DELETE FROM comparison_items     WHERE comparison_id IN (SELECT id FROM zz_del_cmp);
    DELETE FROM comparison_suppliers WHERE comparison_id IN (SELECT id FROM zz_del_cmp);
    DELETE FROM comparison_indents   WHERE comparison_id IN (SELECT id FROM zz_del_cmp) OR indent_id IN (SELECT id FROM zz_del_ind);
    DELETE FROM comparisons          WHERE id IN (SELECT id FROM zz_del_cmp);

    -- transfers
    DELETE FROM tr_events              WHERE tr_id IN (SELECT id FROM zz_del_tr);
    DELETE FROM transfer_request_lines WHERE tr_id IN (SELECT id FROM zz_del_tr);
    DELETE FROM transfer_requests      WHERE id IN (SELECT id FROM zz_del_tr);

    -- PRNs
    DELETE FROM procure_cart_entries WHERE indent_id IN (SELECT id FROM zz_del_ind);
    DELETE FROM sourcing_reviews     WHERE indent_id IN (SELECT id FROM zz_del_ind);
    DELETE FROM indent_events        WHERE indent_id IN (SELECT id FROM zz_del_ind);
    DELETE FROM indent_lines         WHERE indent_id IN (SELECT id FROM zz_del_ind);
    DELETE FROM indents              WHERE id IN (SELECT id FROM zz_del_ind);

    -- the site's own stock records, expenses and bills
    DELETE FROM consumption_lines  WHERE consumption_id IN (SELECT id FROM zz_del_con);
    DELETE FROM consumptions       WHERE id IN (SELECT id FROM zz_del_con);
    DELETE FROM stock_return_lines WHERE return_id IN (SELECT id FROM zz_del_ret);
    DELETE FROM stock_returns      WHERE id IN (SELECT id FROM zz_del_ret);
    DELETE FROM site_expense_events WHERE expense_id IN (SELECT id FROM zz_del_exp);
    DELETE FROM site_expense_photos WHERE expense_id IN (SELECT id FROM zz_del_exp);
    DELETE FROM site_expenses       WHERE id IN (SELECT id FROM zz_del_exp);
    DELETE FROM bill_lines WHERE bill_id IN (SELECT id FROM zz_del_bill);
    DELETE FROM bills      WHERE id IN (SELECT id FROM zz_del_bill);

    -- BOQ and work order
    DELETE FROM boq_amendment_lines WHERE amendment_id IN (SELECT id FROM zz_del_amd);
    DELETE FROM boq_amendments      WHERE id IN (SELECT id FROM zz_del_amd);
    DELETE FROM boq_line_makes      WHERE boq_line_id IN (SELECT id FROM boq_lines WHERE boq_id IN (SELECT id FROM zz_del_boq));
    DELETE FROM boq_lines           WHERE boq_id IN (SELECT id FROM zz_del_boq);
    DELETE FROM boq_wo_lines        WHERE boq_id IN (SELECT id FROM zz_del_boq);
    DELETE FROM boqs                WHERE id IN (SELECT id FROM zz_del_boq);
    DELETE FROM work_order_lines    WHERE work_order_id IN (SELECT id FROM zz_del_wo);
    DELETE FROM work_orders         WHERE id IN (SELECT id FROM zz_del_wo);
    DELETE FROM work_order_drafts   WHERE site_id = v_site;

    -- anything the site itself still holds, then the site
    DELETE FROM procure_cart_entries WHERE sr_line_id IN (SELECT id FROM store_request_lines WHERE request_id IN (SELECT id FROM zz_del_sr));
    DELETE FROM store_request_lines  WHERE request_id IN (SELECT id FROM zz_del_sr);
    DELETE FROM store_requests       WHERE id IN (SELECT id FROM zz_del_sr);
    DELETE FROM store_request_cart   WHERE store_id = v_site;
    DELETE FROM site_team            WHERE site_id = v_site;
    DELETE FROM sites                WHERE id = v_site;

    COMMIT;
    CALL ajp_del_drop_helpers();
    SELECT CONCAT('Deleted: ', p_site, ' and everything recorded against it.') AS result;
  END IF;
END$$

CREATE PROCEDURE ajp_del_drop_helpers()
BEGIN
  DROP TABLE IF EXISTS zz_del_ind, zz_del_wo, zz_del_boq, zz_del_po, zz_del_cmp, zz_del_grn, zz_del_dc, zz_del_tr, zz_del_di,
    zz_del_sln, zz_del_bill, zz_del_exp, zz_del_con, zz_del_ret, zz_del_sr, zz_del_amd, zz_del_sm, zz_del_ch;
END$$

DELIMITER ;
