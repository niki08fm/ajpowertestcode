'use strict';
const { many } = require('../config/db');

const round = (n) => Math.round(Number(n) * 1000) / 1000;

// Conditional balances only: no running or projected balance is persisted.
function projectStock(stock, refills) {
  const approved = refills.filter((r) => r.status === 'APPROVED');
  const incoming = round(approved.reduce((n, r) => n + Number(r.outstanding_qty), 0));
  const committed = round(approved.reduce((n, r) => n + Number(r.allocated_qty), 0));
  const physical = round(Number(stock.shelf) + incoming);
  return { ...stock, incoming, incomingCommitted: committed,
    afterReceipt: physical,
    freeAfterReceipt: Math.max(round(physical - Number(stock.held) - committed), 0), refills };
}

async function storeOutlook(storeId, itemIds, stock) {
  if (!itemIds.length) return {};
  const refills = await many(`
    SELECT po.id AS po_id, po.doc_no, po.status, sp.name AS supplier_name,
           po.created_at AS raised_at,
           GREATEST(DATEDIFF(CURRENT_DATE(), DATE(po.created_at)), 0) AS days_since_raised,
           pol.id AS po_line_id, pol.item_id, pol.qty AS ordered_qty,
           v.received_qty, GREATEST(pol.qty - v.received_qty, 0) AS outstanding_qty,
           LEAST(GREATEST(pol.qty - v.received_qty, 0), COALESCE(a.remaining, 0)) AS allocated_qty
      FROM purchase_orders po
      JOIN purchase_order_lines pol ON pol.po_id = po.id
      JOIN suppliers sp ON sp.id = po.supplier_id
      JOIN v_po_line_status v ON v.po_line_id = pol.id
      LEFT JOIN (
        SELECT pli.po_line_id, SUM(GREATEST(pli.qty - COALESCE(released.qty, 0), 0)) AS remaining
          FROM po_line_indents pli
          JOIN indents i ON i.id = pli.indent_id AND i.status = 'APPROVED'
          LEFT JOIN (
            SELECT po_line_id, indent_id, SUM(qty) AS qty FROM dispatch_instructions
             WHERE source = 'GRN' GROUP BY po_line_id, indent_id
          ) released ON released.po_line_id = pli.po_line_id AND released.indent_id = pli.indent_id
         GROUP BY pli.po_line_id
      ) a ON a.po_line_id = pol.id
     WHERE po.deliver_to_id = ? AND po.status IN ('DRAFT','RETURNED','SUBMITTED','APPROVED')
       AND pol.item_id IN (?)
     ORDER BY po.id DESC, pol.id`, [storeId, itemIds]);
  const rates = await many('SELECT item_id, avg_rate FROM v_stock_balance WHERE site_id = ? AND item_id IN (?)',
    [storeId, itemIds]);
  return Object.fromEntries(itemIds.map((id) => [id, projectStock({
    ...(stock.get(Number(id)) || { shelf: 0, held: 0, free: 0 }),
    valuationRate: Number(rates.find((r) => Number(r.item_id) === Number(id))?.avg_rate || 0),
  }, refills.filter((r) => Number(r.item_id) === Number(id)))]));
}

module.exports = { projectStock, storeOutlook };
