'use strict';
/**
 * One document, to read in a side panel (28 Nov 2026).
 *
 *   GET /docs/:type/:id      type: prn | po | dc | grn
 *
 * Every document comes back in one shape, so one panel shows them all:
 * its number, where it stands, a few facts, its lines, and the documents
 * linked to it — stacked in the order they are looked for:
 *
 *   a PRN       its challans, then its goods receipts, then its orders
 *   an order    its PRNs, then its goods receipts, then the challans that
 *               sent its material on
 *   a challan   its PRNs, then the orders behind them
 *   a GRN       its order, then the PRNs it was bought for
 *
 * Opening a linked one opens it in the same panel. A site login reads its
 * own sites' documents, with quantities only.
 */
const router = require('express').Router();
const { many, one } = require('../config/db');
const { wrap } = require('../middleware/validate');
const { notFound, badRequest } = require('../lib/errors');

const N = (v) => Number(v) || 0;
const r3 = (n) => Math.round(N(n) * 1000) / 1000;
const iso = (d) => (d ? (d instanceof Date ? new Date(d.getTime() + 5.5 * 3600e3).toISOString() : String(d)).slice(0, 10) : null);
const NO_MONEY = ['Site', 'Project Manager'];
const PATH = { prn: (id) => `/indents/${id}`, po: (id) => `/purchase-orders/${id}`, dc: (id) => `/challans/${id}`, grn: (id) => `/grns/${id}` };

const PRN_STAGE = {
  NOT_APPROVED: ['Not approved yet', 'info'], AWAITING_PO: ['Awaiting order', 'neutral'], PO_WITH_GM: ['Order with approval', 'info'],
  PART_ORDERED: ['Part ordered', 'attention'], ORDERED: ['Ordered', 'info'], PART_RECEIVED: ['Part received at store', 'attention'],
  AT_STORE: ['At the store', 'info'], IN_TRANSIT: ['On the way to site', 'info'], PART_AT_SITE: ['Part received at site', 'attention'], AT_SITE: ['At site', 'done'],
};
const PO_STAGE = { DRAFT: ['Draft', 'neutral'], SUBMITTED: ['With approval', 'info'], OPEN: ['Ordered · not received', 'info'], PARTIAL: ['Part received', 'attention'],
  RECEIVED: ['Received', 'done'], CLOSED: ['Closed', 'done'], CANCELLED: ['Cancelled', 'neutral'], REJECTED: ['Rejected', 'stopped'] };
const DC_STATE = { IN_TRANSIT: ['On the way', 'info'], PART_ACK: ['Part received', 'attention'], ACKNOWLEDGED: ['Received', 'done'], DRAFT: ['Being packed', 'neutral'], CANCELLED: ['Cancelled', 'neutral'] };

const tag = (map, k) => map[k] || [String(k || '—').replace(/_/g, ' ').toLowerCase(), 'neutral'];

async function guard(req, siteIds) {
  const scope = req.access?.siteIds;
  if (!scope) return;
  if (!siteIds.filter(Boolean).some((s) => scope.has(Number(s)))) throw notFound('No such document, or not one of yours');
}

/* ------------------------------------------------------------------ each kind */

async function prn(id, money) {
  const h = await one(
    `SELECT i.id, i.doc_no, i.site_id, i.kind, i.status, i.indent_date, i.needed_by, s.name AS site, u.name AS by_name, p.stage
       FROM indents i JOIN sites s ON s.id = i.site_id LEFT JOIN users u ON u.id = i.raised_by LEFT JOIN v_indent_pipeline p ON p.indent_id = i.id
      WHERE i.id = ?`, [id]);
  if (!h) throw notFound('No such PRN');
  const lines = await many(`SELECT * FROM v_indent_item_flow WHERE indent_id = ? ORDER BY item_name`, [id]);
  const [dcs, grns, pos] = await Promise.all([
    many(`SELECT DISTINCT d.dc_id AS id, d.doc_no, d.dc_date, d.state, d.from_name, d.to_name, SUM(x.qty) AS qty
            FROM dc_line_indents x JOIN delivery_challan_lines l ON l.id = x.dc_line_id JOIN v_dc_status d ON d.dc_id = l.dc_id
           WHERE x.indent_id = ? GROUP BY d.dc_id, d.doc_no, d.dc_date, d.state, d.from_name, d.to_name ORDER BY d.dc_date`, [id]),
    many(`SELECT g.grn_id AS id, g.doc_no, g.receipt_date, g.status, g.site_name, g.supplier_name, g.po_no, SUM(gl.qty * COALESCE(pli.qty / NULLIF(pol.qty, 0), 0)) AS qty
            FROM po_line_indents pli JOIN purchase_order_lines pol ON pol.id = pli.po_line_id
            JOIN goods_receipt_lines gl ON gl.po_line_id = pol.id JOIN v_grn_status g ON g.grn_id = gl.grn_id
           WHERE pli.indent_id = ? GROUP BY g.grn_id, g.doc_no, g.receipt_date, g.status, g.site_name, g.supplier_name, g.po_no ORDER BY g.receipt_date`, [id]),
    many(`SELECT v.po_id AS id, v.doc_no, v.po_date, v.stage, v.supplier_name, SUM(pli.qty) AS qty
            FROM po_line_indents pli JOIN purchase_order_lines pol ON pol.id = pli.po_line_id JOIN v_po_status v ON v.po_id = pol.po_id
           WHERE pli.indent_id = ? GROUP BY v.po_id, v.doc_no, v.po_date, v.stage, v.supplier_name ORDER BY v.po_date`, [id]),
  ]);
  return {
    head: { docNo: h.doc_no, kind: h.kind === 'STORE' ? 'Store indent' : h.kind === 'CONSUMABLE' ? 'Consumables PRN' : 'PRN', status: tag(PRN_STAGE, h.status === 'APPROVED' ? h.stage : h.status === 'DRAFT' ? 'DRAFT' : 'NOT_APPROVED'), date: iso(h.indent_date) },
    sites: [h.site_id],
    facts: [['Site', h.site], ['Raised by', h.by_name || '—', iso(h.indent_date)], ['Needed by', iso(h.needed_by) || '—'], ['Items', String(lines.length)]],
    cols: [{ k: 'item', label: 'Item' }, { k: 'ind', label: 'Asked', al: 'r' }, { k: 'ord', label: 'Ordered', al: 'r' }, { k: 'way', label: 'On the way', al: 'r' }, { k: 'site', label: 'At site', al: 'r' }, { k: 'left', label: 'Still to come', al: 'r' }],
    rows: lines.map((l) => ({ item: l.item_name, sub: `${l.item_code}${l.make_name ? ` · ${l.make_name}` : ''} · ${l.uom}`, ind: r3(l.indented_qty), ord: r3(l.ordered_qty), way: r3(l.in_transit_qty), site: r3(l.at_site_qty), left: r3(l.to_deliver_qty) })),
    linked: [
      { type: 'dc', label: 'Challans', rows: dcs.map((d) => ({ id: d.id, docNo: d.doc_no, date: iso(d.dc_date), status: tag(DC_STATE, d.state), sub: `${d.from_name} → ${d.to_name}`, qty: r3(d.qty) })) },
      { type: 'grn', label: 'Goods receipts', rows: grns.map((g) => ({ id: g.id, docNo: g.doc_no, date: iso(g.receipt_date), status: [g.status === 'CONFIRMED' ? 'Received' : g.status, g.status === 'CONFIRMED' ? 'done' : 'neutral'], sub: `${g.supplier_name} · at ${g.site_name} · ${g.po_no}`, qty: r3(g.qty) })) },
      { type: 'po', label: 'Purchase orders', rows: pos.map((p) => ({ id: p.id, docNo: p.doc_no, date: iso(p.po_date), status: tag(PO_STAGE, p.stage), sub: p.supplier_name, qty: r3(p.qty) })) },
    ],
  };
}

async function po(id, money) {
  const h = await one(`SELECT * FROM v_po_status WHERE po_id = ?`, [id]);
  if (!h) throw notFound('No such order');
  const lines = await many(`SELECT * FROM v_po_line_status WHERE po_id = ? ORDER BY item_name`, [id]);
  const [prns, grns, dcs] = await Promise.all([
    many(`SELECT i.id, i.doc_no, i.indent_date, i.site_id, s.name AS site, p.stage, SUM(pli.qty) AS qty
            FROM purchase_order_lines pol JOIN po_line_indents pli ON pli.po_line_id = pol.id JOIN indents i ON i.id = pli.indent_id
            JOIN sites s ON s.id = i.site_id LEFT JOIN v_indent_pipeline p ON p.indent_id = i.id
           WHERE pol.po_id = ? GROUP BY i.id, i.doc_no, i.indent_date, i.site_id, s.name, p.stage ORDER BY i.indent_date`, [id]),
    many(`SELECT grn_id AS id, doc_no, receipt_date, status, site_name, supplier_dc, grn_qty FROM v_grn_status WHERE po_id = ? ORDER BY receipt_date`, [id]),
    many(`SELECT DISTINCT d.dc_id AS id, d.doc_no, d.dc_date, d.state, d.from_name, d.to_name, SUM(x.qty) AS qty
            FROM purchase_order_lines pol JOIN po_line_indents pli ON pli.po_line_id = pol.id
            JOIN dc_line_indents x ON x.indent_id = pli.indent_id JOIN delivery_challan_lines l ON l.id = x.dc_line_id AND l.item_id = pol.item_id
            JOIN v_dc_status d ON d.dc_id = l.dc_id
           WHERE pol.po_id = ? GROUP BY d.dc_id, d.doc_no, d.dc_date, d.state, d.from_name, d.to_name ORDER BY d.dc_date`, [id]),
  ]);
  const cols = [{ k: 'item', label: 'Item' }, { k: 'ord', label: 'Ordered', al: 'r' }, { k: 'rec', label: 'Received', al: 'r' }, { k: 'pend', label: 'Pending', al: 'r' }];
  if (money) cols.push({ k: 'rate', label: 'Rate', al: 'r', money: true }, { k: 'val', label: 'Value', al: 'r', money: true });
  return {
    head: { docNo: h.doc_no, kind: 'Purchase order', status: tag(PO_STAGE, h.stage), date: iso(h.po_date) },
    sites: [h.deliver_to_id, ...prns.map((p) => p.site_id)],
    facts: [['Supplier', h.supplier_name], ['Deliver to', h.deliver_to_name], ['Due', iso(h.expected_date) || '—', h.overdue ? 'late' : ''], money ? ['Value', N(h.po_value), 'money'] : null, money && N(h.freight) ? ['Freight with GST', N(h.freight) + N(h.freight_gst_amt), 'money'] : null].filter(Boolean),
    cols,
    rows: lines.map((l) => ({ item: l.item_name, sub: `${l.item_code}${l.make_name ? ` · ${l.make_name}` : ''} · ${l.uom}`, ord: r3(l.ordered_qty), rec: r3(l.received_qty), pend: r3(l.pending_qty),
      ...(money ? { rate: N(l.rate), val: N(l.total) } : {}) })),
    linked: [
      { type: 'prn', label: 'PRNs', rows: prns.map((p) => ({ id: p.id, docNo: p.doc_no, date: iso(p.indent_date), status: tag(PRN_STAGE, p.stage), sub: p.site, qty: r3(p.qty) })) },
      { type: 'grn', label: 'Goods receipts', rows: grns.map((g) => ({ id: g.id, docNo: g.doc_no, date: iso(g.receipt_date), status: [g.status === 'CONFIRMED' ? 'Received' : g.status, g.status === 'CONFIRMED' ? 'done' : 'neutral'], sub: `at ${g.site_name}${g.supplier_dc ? ` · invoice ${g.supplier_dc}` : ''}`, qty: r3(g.grn_qty) })) },
      { type: 'dc', label: 'Challans', rows: dcs.map((d) => ({ id: d.id, docNo: d.doc_no, date: iso(d.dc_date), status: tag(DC_STATE, d.state), sub: `${d.from_name} → ${d.to_name}`, qty: r3(d.qty) })) },
    ],
  };
}

async function dc(id, money) {
  const h = await one(`SELECT * FROM v_dc_status WHERE dc_id = ?`, [id]);
  if (!h) throw notFound('No such challan');
  const lines = await many(`SELECT * FROM v_dc_line_status WHERE dc_id = ? ORDER BY item_name`, [id]);
  const [prns, pos] = await Promise.all([
    many(`SELECT i.id, i.doc_no, i.indent_date, s.name AS site, p.stage, SUM(x.qty) AS qty
            FROM delivery_challan_lines l JOIN dc_line_indents x ON x.dc_line_id = l.id JOIN indents i ON i.id = x.indent_id
            JOIN sites s ON s.id = i.site_id LEFT JOIN v_indent_pipeline p ON p.indent_id = i.id
           WHERE l.dc_id = ? GROUP BY i.id, i.doc_no, i.indent_date, s.name, p.stage ORDER BY i.indent_date`, [id]),
    many(`SELECT DISTINCT v.po_id AS id, v.doc_no, v.po_date, v.stage, v.supplier_name
            FROM delivery_challan_lines l JOIN dc_line_indents x ON x.dc_line_id = l.id
            JOIN po_line_indents pli ON pli.indent_id = x.indent_id JOIN purchase_order_lines pol ON pol.id = pli.po_line_id AND pol.item_id = l.item_id
            JOIN v_po_status v ON v.po_id = pol.po_id
           WHERE l.dc_id = ? ORDER BY v.po_date`, [id]),
  ]);
  const cols = [{ k: 'item', label: 'Item' }, { k: 'sent', label: 'Sent', al: 'r' }, { k: 'ack', label: 'Received', al: 'r' }, { k: 'way', label: 'On the way', al: 'r' }];
  return {
    head: { docNo: h.doc_no, kind: 'Delivery challan', status: tag(DC_STATE, h.state), date: iso(h.dc_date) },
    sites: [h.from_site_id, h.to_site_id],
    facts: [['From', h.from_name], ['To', h.to_name], ['Vehicle', h.vehicle_no || '—', h.driver || ''], ['Days out', String(h.days_out ?? '—')]],
    cols,
    rows: lines.map((l) => ({ item: l.item_name, sub: `${l.item_code}${l.make_name ? ` · ${l.make_name}` : ''} · ${l.uom}`, sent: r3(l.sent_qty), ack: r3(l.acked_qty), way: r3(l.in_transit_qty) })),
    linked: [
      { type: 'prn', label: 'PRNs', rows: prns.map((p) => ({ id: p.id, docNo: p.doc_no, date: iso(p.indent_date), status: tag(PRN_STAGE, p.stage), sub: p.site, qty: r3(p.qty) })) },
      { type: 'po', label: 'Purchase orders', rows: pos.map((p) => ({ id: p.id, docNo: p.doc_no, date: iso(p.po_date), status: tag(PO_STAGE, p.stage), sub: p.supplier_name })) },
    ],
  };
}

async function grn(id, money) {
  const h = await one(`SELECT * FROM v_grn_status WHERE grn_id = ?`, [id]);
  if (!h) throw notFound('No such goods receipt');
  const lines = await many(`SELECT * FROM v_grn_line WHERE grn_id = ? ORDER BY item_name`, [id]);
  const [pov, prns] = await Promise.all([
    one(`SELECT po_id AS id, doc_no, po_date, stage, supplier_name FROM v_po_status WHERE po_id = ?`, [h.po_id]),
    many(`SELECT i.id, i.doc_no, i.indent_date, s.name AS site, p.stage, SUM(gl.qty * pli.qty / NULLIF(pol.qty, 0)) AS qty
            FROM goods_receipt_lines gl JOIN purchase_order_lines pol ON pol.id = gl.po_line_id JOIN po_line_indents pli ON pli.po_line_id = pol.id
            JOIN indents i ON i.id = pli.indent_id JOIN sites s ON s.id = i.site_id LEFT JOIN v_indent_pipeline p ON p.indent_id = i.id
           WHERE gl.grn_id = ? GROUP BY i.id, i.doc_no, i.indent_date, s.name, p.stage ORDER BY i.indent_date`, [id]),
  ]);
  const cols = [{ k: 'item', label: 'Item' }, { k: 'ord', label: 'Ordered', al: 'r' }, { k: 'q', label: 'This receipt', al: 'r' }, { k: 'rec', label: 'Received till now', al: 'r' }];
  if (money) cols.push({ k: 'val', label: 'Value', al: 'r', money: true });
  return {
    head: { docNo: h.doc_no, kind: 'Goods receipt', status: [h.status === 'CONFIRMED' ? 'Received' : h.status, h.status === 'CONFIRMED' ? 'done' : 'neutral'], date: iso(h.receipt_date) },
    sites: [h.site_id],
    facts: [['Supplier', h.supplier_name], ['Received at', h.site_name], ['Invoice / challan no.', h.supplier_dc || '—'], ['Received by', h.received_by_name || '—'], money ? ['Value', N(h.grn_value), 'money'] : null].filter(Boolean),
    cols,
    rows: lines.map((l) => ({ item: l.item_name, sub: `${l.item_code}${l.make_name ? ` · ${l.make_name}` : ''} · ${l.uom}`, ord: r3(l.ordered_qty), q: r3(l.qty), rec: r3(l.received_qty), ...(money ? { val: N(l.line_value) } : {}) })),
    linked: [
      { type: 'po', label: 'Purchase order', rows: pov ? [{ id: pov.id, docNo: pov.doc_no, date: iso(pov.po_date), status: tag(PO_STAGE, pov.stage), sub: pov.supplier_name }] : [] },
      { type: 'prn', label: 'PRNs', rows: prns.map((p) => ({ id: p.id, docNo: p.doc_no, date: iso(p.indent_date), status: tag(PRN_STAGE, p.stage), sub: p.site, qty: r3(p.qty) })) },
    ],
  };
}

const KIND = { prn, po, dc, grn };

router.get('/:type/:id', wrap(async (req, res) => {
  const f = KIND[req.params.type];
  const id = Number(req.params.id);
  if (!f || !Number.isInteger(id) || id <= 0) throw badRequest('No such kind of document');
  const money = !req.user || !NO_MONEY.includes(req.user.department);
  const d = await f(id, money);
  await guard(req, d.sites);
  delete d.sites;
  res.json({ type: req.params.type, id, money, full: PATH[req.params.type](id), ...d,
    linked: d.linked.map((g) => ({ ...g, rows: g.rows.map((r) => ({ ...r, path: PATH[g.type](r.id) })) })) });
}));

module.exports = router;
