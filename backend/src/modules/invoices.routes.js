'use strict';
const router = require('express').Router();
const { z } = require('zod');
const { many, one } = require('../config/db');
const { validate, wrap } = require('../middleware/validate');
const { forbidden, notFound } = require('../lib/errors');

/**
 * Supplier invoices (26 Nov 2026).
 *
 * An invoice is the supplier's challan / invoice number typed when the
 * delivery is acknowledged (goods_receipts.supplier_dc), or added on the
 * GRN later. One invoice can cover several deliveries from the same
 * supplier, so an invoice here is one supplier's number and every
 * confirmed GRN that carries it, dated by its first receipt.
 *
 * Its items, quantities and rates are the GRNs' lines at the rates the
 * order agreed (v_grn_line); nothing is stored that can be worked out.
 *
 * Read by Procurement and Accounts, and by Management and the GMs who
 * oversee them. It carries rates, so no site login reads it.
 */
const WHO = ['Procurement', 'Accounts', 'Management', 'General Manager'];
router.use((req, _res, next) => {
  if (req.user && !WHO.includes(req.user.department)) return next(forbidden('Procurement and Accounts read the supplier invoices'));
  return next();
});

const N = (v) => Number(v) || 0;
const iso = (d) => (d ? (d instanceof Date ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : String(d).slice(0, 10)) : null);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const filters = z.object({
  from: day.optional(),
  to: day.optional(),
  supplierId: z.coerce.number().int().positive().optional(),
  branchId: z.coerce.number().int().positive().optional(),
});

/** The WHERE for a list: confirmed receipts with (or without) the supplier's number, by receipt date. */
function where(q, { invoiced = true } = {}) {
  const w = [`g.status = 'CONFIRMED'`, invoiced ? `NULLIF(TRIM(g.supplier_dc), '') IS NOT NULL` : `NULLIF(TRIM(g.supplier_dc), '') IS NULL`];
  const p = [];
  const on = 'g.receipt_date';
  if (q.from) { w.push(`${on} >= ?`); p.push(q.from); }
  if (q.to) { w.push(`${on} <= ?`); p.push(q.to); }
  if (q.supplierId) { w.push('g.supplier_id = ?'); p.push(q.supplierId); }
  if (q.branchId) { w.push('g.branch_id = ?'); p.push(q.branchId); }
  return { sql: w.join(' AND '), p };
}

const shapeInvoice = (r) => ({
  key: `${r.supplier_id}:${r.invoice_no}`,
  invoiceNo: r.invoice_no, invoiceDate: iso(r.invoice_date),
  supplier: { id: r.supplier_id, name: r.supplier_name },
  received: { first: iso(r.first_receipt), last: iso(r.last_receipt) },
  grns: String(r.grns || '').split(',').filter(Boolean),
  orders: String(r.pos || '').split(',').filter(Boolean),
  places: String(r.places || '').split('|').filter(Boolean),
  lines: N(r.line_n), basic: N(r.basic), gst: N(r.gst), total: N(r.total),
});

const INVOICES = (w) => `
  SELECT g.supplier_id, g.supplier_name, TRIM(g.supplier_dc) AS invoice_no,
         MIN(g.receipt_date) AS invoice_date,
         MIN(g.receipt_date) AS first_receipt, MAX(g.receipt_date) AS last_receipt,
         GROUP_CONCAT(DISTINCT g.doc_no ORDER BY g.doc_no) AS grns,
         GROUP_CONCAT(DISTINCT g.po_no ORDER BY g.po_no) AS pos,
         GROUP_CONCAT(DISTINCT g.site_name ORDER BY g.site_name SEPARATOR '|') AS places,
         SUM(g.line_count) AS line_n, SUM(g.grn_basic) AS basic, SUM(g.grn_gst) AS gst, SUM(g.grn_value) AS total
    FROM v_grn_status g
   WHERE ${w}
   GROUP BY g.supplier_id, g.supplier_name, TRIM(g.supplier_dc)`;

/** Every invoice in the period, newest first; and the receipts still without one. */
router.get('/', validate(filters, 'query'), wrap(async (req, res) => {
  const a = where(req.query);
  const b = where(req.query, { invoiced: false });
  const [rows, missing, sups] = await Promise.all([
    many(`${INVOICES(a.sql)} ORDER BY invoice_date DESC, invoice_no DESC`, a.p),
    many(`SELECT g.grn_id, g.doc_no, g.receipt_date, g.supplier_id, g.supplier_name, g.po_no, g.site_name, g.grn_value
            FROM v_grn_status g WHERE ${b.sql} ORDER BY g.receipt_date DESC, g.grn_id DESC LIMIT 500`, b.p),
    // every supplier that has ever had a confirmed receipt, for the filter
    many(`SELECT DISTINCT g.supplier_id AS id, g.supplier_name AS name FROM v_grn_status g
           WHERE g.status = 'CONFIRMED' ORDER BY g.supplier_name`),
  ]);
  const list = rows.map(shapeInvoice);
  res.json({
    rows: list,
    missing: missing.map((m) => ({ id: m.grn_id, docNo: m.doc_no, date: iso(m.receipt_date), supplier: { id: m.supplier_id, name: m.supplier_name },
      po: m.po_no, place: m.site_name, value: N(m.grn_value) })),
    suppliers: sups.map((s) => ({ id: s.id, name: s.name })),
    totals: { invoices: list.length, basic: list.reduce((t, r) => t + r.basic, 0), gst: list.reduce((t, r) => t + r.gst, 0),
      total: list.reduce((t, r) => t + r.total, 0), missing: missing.length },
  });
}));

/** Every item line on every invoice in the period: the rate, the quantity, the GST. */
router.get('/lines', validate(filters, 'query'), wrap(async (req, res) => {
  const a = where(req.query);
  const rows = await many(
    `SELECT TRIM(g.supplier_dc) AS invoice_no, g.receipt_date, g.supplier_id, g.supplier_name, g.grn_id, g.doc_no AS grn_no,
            g.po_id, g.po_no, g.site_name, l.grn_line_id, l.item_code, l.item_name, l.make_name, l.uom,
            l.qty, l.rate, l.gst_rate, l.basic, l.gst_amt, l.line_value
       FROM v_grn_status g JOIN v_grn_line l ON l.grn_id = g.grn_id
      WHERE ${a.sql}
      ORDER BY g.receipt_date DESC, invoice_no, l.item_name`, a.p);
  res.json({ rows: rows.map((r) => ({
    id: r.grn_line_id, key: `${r.supplier_id}:${r.invoice_no}`, invoiceNo: r.invoice_no, invoiceDate: iso(r.receipt_date),
    supplier: { id: r.supplier_id, name: r.supplier_name }, grn: { id: r.grn_id, docNo: r.grn_no }, po: { id: r.po_id, docNo: r.po_no },
    place: r.site_name, item: { code: r.item_code, name: r.item_name, make: r.make_name || null }, uom: r.uom,
    qty: N(r.qty), rate: N(r.rate), gstRate: N(r.gst_rate), basic: N(r.basic), gst: N(r.gst_amt), total: N(r.line_value),
  })) });
}));

/** One invoice: its header, every receipt that carries it, every item line. */
router.get('/one',
  validate(z.object({ supplierId: z.coerce.number().int().positive(), no: z.string().trim().min(1).max(64) }), 'query'),
  wrap(async (req, res) => {
    const w = `g.status = 'CONFIRMED' AND g.supplier_id = ? AND TRIM(g.supplier_dc) = ?`;
    const p = [req.query.supplierId, req.query.no];
    const head = await one(INVOICES(w), p);
    if (!head) throw notFound('No such invoice');
    const [grns, lines, sup] = await Promise.all([
      many(`SELECT g.grn_id, g.doc_no, g.receipt_date, g.po_id, g.po_no, g.site_name, g.received_by_name, g.grn_basic, g.grn_gst, g.grn_value
              FROM v_grn_status g WHERE ${w} ORDER BY g.receipt_date, g.grn_id`, p),
      many(`SELECT l.grn_line_id, g.doc_no AS grn_no, g.grn_id, l.item_code, l.item_name, l.make_name, l.uom, l.qty, l.rate, l.gst_rate, l.basic, l.gst_amt, l.line_value
              FROM v_grn_status g JOIN v_grn_line l ON l.grn_id = g.grn_id WHERE ${w} ORDER BY l.item_name`, p),
      one(`SELECT id, code, name, gstin, address, terms_days FROM suppliers WHERE id = ?`, [req.query.supplierId]),
    ]);
    // the orders it is against, item by item: what the order asked, what came on other receipts
    // before this invoice, what this invoice carries, and what the order still waits for
    const ids = grns.map((g) => g.grn_id);
    const po = await many(
      `SELECT ps.po_id, v.doc_no AS po_no, v.po_date, v.expected_date, l.po_line_id, ps.item_code, ps.item_name, ps.make_name, ps.uom,
              ps.ordered_qty, ps.received_qty, ps.pending_qty, SUM(l.qty) AS on_invoice,
              (SELECT COALESCE(SUM(gl.qty), 0) FROM goods_receipt_lines gl JOIN goods_receipts gr ON gr.id = gl.grn_id
                WHERE gl.po_line_id = l.po_line_id AND gr.status = 'CONFIRMED' AND gr.id NOT IN (?)
                  AND (gr.receipt_date < ? OR (gr.receipt_date = ? AND gr.id < ?))) AS before_qty
         FROM v_grn_line l JOIN v_po_line_status ps ON ps.po_line_id = l.po_line_id JOIN v_po_status v ON v.po_id = ps.po_id
        WHERE l.grn_id IN (?)
        GROUP BY ps.po_id, v.doc_no, v.po_date, v.expected_date, l.po_line_id, ps.item_code, ps.item_name, ps.make_name, ps.uom, ps.ordered_qty, ps.received_qty, ps.pending_qty
        ORDER BY v.doc_no, ps.item_name`, [ids, head.first_receipt, head.first_receipt, Math.min(...ids), ids]);
    const orders = [];
    for (const r of po) {
      let o = orders.find((x) => x.id === r.po_id);
      if (!o) { o = { id: r.po_id, docNo: r.po_no, date: iso(r.po_date), due: iso(r.expected_date), items: [] }; orders.push(o); }
      o.items.push({ poLineId: r.po_line_id, code: r.item_code, name: r.item_name, make: r.make_name || null, uom: r.uom,
        ordered: N(r.ordered_qty), before: N(r.before_qty), onInvoice: N(r.on_invoice), receivedTillNow: N(r.received_qty), pending: N(r.pending_qty) });
    }
    res.json({
      ...shapeInvoice(head),
      supplier: { id: sup.id, code: sup.code, name: sup.name, gstin: sup.gstin, address: sup.address, terms: sup.terms_days },
      orders,
      receipts: grns.map((g) => ({ id: g.grn_id, docNo: g.doc_no, date: iso(g.receipt_date), po: { id: g.po_id, docNo: g.po_no }, place: g.site_name,
        by: g.received_by_name, basic: N(g.grn_basic), gst: N(g.grn_gst), total: N(g.grn_value) })),
      items: lines.map((l) => ({ id: l.grn_line_id, grn: { id: l.grn_id, docNo: l.grn_no }, code: l.item_code, name: l.item_name, make: l.make_name || null,
        uom: l.uom, qty: N(l.qty), rate: N(l.rate), gstRate: N(l.gst_rate), basic: N(l.basic), gst: N(l.gst_amt), total: N(l.line_value) })),
    });
  }));

module.exports = router;
