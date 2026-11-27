'use strict';
/**
 * Pending with suppliers (28 Nov 2026): what approved purchase orders are
 * still waiting for, to follow up each supplier.
 *
 *   GET /supplier-pending?supplierId&siteId&branchId&poId&itemId&from&to
 *
 *   items    every item still pending: ordered, received, pending, on how
 *            many orders and with how many suppliers, the oldest order's
 *            age — and where it is pending: each order, PRN and site
 *   orders   every order with something pending, oldest first: supplier,
 *            due date and how late, and each item with the sites (PRNs)
 *            waiting on it
 *
 * What an order received is shared out to its PRNs first come, first
 * served (oldest PRN first), so the pending quantity against each PRN is
 * what that site is still waiting for on this order.
 */
const router = require('express').Router();
const { z } = require('zod');
const { many } = require('../config/db');
const { validate, wrap } = require('../middleware/validate');
const { forbidden } = require('../lib/errors');

const WHO = ['Procurement', 'Management', 'General Manager'];
const MONEY = ['Procurement', 'Management', 'General Manager'];
router.use((req, _res, next) => (req.user && !WHO.includes(req.user.department) ? next(forbidden('Procurement follows up the suppliers')) : next()));

const N = (v) => Number(v) || 0;
const r3 = (n) => Math.round(N(n) * 1000) / 1000;
const r2 = (n) => Math.round(N(n) * 100) / 100;
const iso = (d) => (d ? (d instanceof Date ? new Date(d.getTime() + 5.5 * 3600e3).toISOString() : String(d)).slice(0, 10) : null);
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 864e5);
const ID = z.coerce.number().int().positive();
const DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

router.get('/', validate(z.object({
  supplierId: ID.optional(), siteId: ID.optional(), branchId: ID.optional(), poId: ID.optional(), itemId: ID.optional(),
  from: DAY.optional(), to: DAY.optional(),
}), 'query'), wrap(async (req, res) => {
  const q = req.query;
  const money = !req.user || MONEY.includes(req.user.department);
  const t = today();

  const lines = await many(
    `SELECT l.po_line_id, l.po_id, l.item_id, l.item_code, l.item_name, l.make_name, l.uom, l.ordered_qty, l.received_qty, l.pending_qty, l.rate,
            v.doc_no AS po_no, v.po_date, v.expected_date, v.supplier_id, v.supplier_name, v.branch_id, b.name AS branch,
            v.deliver_to_id, v.deliver_to_name
       FROM v_po_line_status l JOIN v_po_status v ON v.po_id = l.po_id JOIN branches b ON b.id = v.branch_id
      WHERE v.status = 'APPROVED' AND l.pending_qty > 0.0005
      ORDER BY v.po_date, v.po_id, l.item_name`);
  const prns = lines.length ? await many(
    `SELECT pli.po_line_id, pli.qty, i.id AS prn_id, i.doc_no AS prn_no, i.indent_date, i.site_id, s.name AS site
       FROM po_line_indents pli JOIN indents i ON i.id = pli.indent_id JOIN sites s ON s.id = i.site_id
      WHERE pli.po_line_id IN (?) ORDER BY i.indent_date, i.id`, [lines.map((l) => l.po_line_id)]) : [];

  // what each PRN still waits for on each order line: received goes to the oldest PRN first
  const waitOf = new Map();
  for (const l of lines) {
    let got = N(l.received_qty);
    const mine = prns.filter((p) => p.po_line_id === l.po_line_id);
    const w = [];
    for (const p of mine) {
      const take = Math.min(got, N(p.qty)); got -= take;
      const left = r3(N(p.qty) - take);
      if (left > 0.0005) w.push({ prnId: p.prn_id, prnNo: p.prn_no, siteId: p.site_id, site: p.site, qty: left });
    }
    // ordered for stock, or more than the PRNs asked: pending for the place it is delivered to
    const onPrns = w.reduce((a, x) => a + x.qty, 0);
    if (N(l.pending_qty) - onPrns > 0.0005) w.push({ prnId: null, prnNo: null, siteId: l.deliver_to_id, site: l.deliver_to_name, qty: r3(N(l.pending_qty) - onPrns) });
    waitOf.set(l.po_line_id, w);
  }

  // a GM or store sees the orders of their own places
  const scope = req.access?.siteIds;
  const inScope = (l) => !scope || scope.has(Number(l.deliver_to_id)) || waitOf.get(l.po_line_id).some((w) => scope.has(Number(w.siteId)));
  const visible = lines.filter(inScope);

  const pass = (l) => (!q.supplierId || l.supplier_id === q.supplierId) && (!q.branchId || l.branch_id === q.branchId)
    && (!q.poId || l.po_id === q.poId) && (!q.itemId || l.item_id === q.itemId)
    && (!q.siteId || l.deliver_to_id === q.siteId || waitOf.get(l.po_line_id).some((w) => w.siteId === q.siteId))
    && (!q.from || iso(l.po_date) >= q.from) && (!q.to || iso(l.po_date) <= q.to);
  const rows = visible.filter(pass);
  const waitFor = (l) => waitOf.get(l.po_line_id).filter((w) => !q.siteId || w.siteId === q.siteId || l.deliver_to_id === q.siteId);

  // the orders, oldest first
  const orders = [];
  for (const l of rows) {
    let o = orders.find((x) => x.id === l.po_id);
    if (!o) {
      const due = iso(l.expected_date);
      o = { id: l.po_id, docNo: l.po_no, date: iso(l.po_date), due, late: due && due < t ? daysBetween(due, t) : 0, age: daysBetween(iso(l.po_date), t),
        supplier: { id: l.supplier_id, name: l.supplier_name }, branch: l.branch, deliverTo: l.deliver_to_name, value: 0, items: [] };
      orders.push(o);
    }
    const value = r2(N(l.pending_qty) * N(l.rate));
    o.value = r2(o.value + value);
    o.items.push({ itemId: l.item_id, code: l.item_code, name: l.item_name, make: l.make_name || null, uom: l.uom,
      ordered: r3(l.ordered_qty), received: r3(l.received_qty), pending: r3(l.pending_qty), ...(money ? { rate: N(l.rate), value } : {}), waiting: waitFor(l) });
  }
  if (!money) for (const o of orders) delete o.value;

  // the items, most pending first
  const byItem = new Map();
  for (const l of rows) {
    let x = byItem.get(l.item_id);
    if (!x) { x = { itemId: l.item_id, code: l.item_code, name: l.item_name, uom: l.uom, ordered: 0, received: 0, pending: 0, value: 0, pos: new Set(), suppliers: new Set(), oldest: iso(l.po_date), late: 0, where: [] }; byItem.set(l.item_id, x); }
    x.ordered += N(l.ordered_qty); x.received += N(l.received_qty); x.pending += N(l.pending_qty); x.value += N(l.pending_qty) * N(l.rate);
    x.pos.add(l.po_id); x.suppliers.add(l.supplier_id);
    if (iso(l.po_date) < x.oldest) x.oldest = iso(l.po_date);
    const due = iso(l.expected_date); if (due && due < t) x.late = Math.max(x.late, daysBetween(due, t));
    for (const w of waitFor(l)) x.where.push({ po: { id: l.po_id, docNo: l.po_no }, supplier: l.supplier_name, due, ...w });
  }
  const items = [...byItem.values()].map((x) => ({
    itemId: x.itemId, code: x.code, name: x.name, uom: x.uom, ordered: r3(x.ordered), received: r3(x.received), pending: r3(x.pending),
    ...(money ? { value: r2(x.value) } : {}), orders: x.pos.size, suppliers: x.suppliers.size, oldestDays: daysBetween(x.oldest, t), lateDays: x.late, where: x.where,
  })).sort((a, b) => b.lateDays - a.lateDays || b.oldestDays - a.oldestDays || a.name.localeCompare(b.name));

  // what the filters offer: everything this login can see
  const uniq = (f) => [...new Map(visible.map((l) => f(l)).filter(Boolean).map((o) => [o[0], o])).values()].sort((a, b) => String(a[1]).localeCompare(String(b[1])));
  const sites = new Map();
  for (const l of visible) { sites.set(l.deliver_to_id, l.deliver_to_name); for (const w of waitOf.get(l.po_line_id)) sites.set(w.siteId, w.site); }
  res.json({
    money,
    tiles: { items: items.length, orders: orders.length, suppliers: new Set(orders.map((o) => o.supplier.id)).size,
      late: orders.filter((o) => o.late > 0).length, ...(money ? { value: r2(orders.reduce((a, o) => a + o.value, 0)) } : {}) },
    items, orders,
    options: {
      suppliers: uniq((l) => [l.supplier_id, l.supplier_name]), branches: uniq((l) => [l.branch_id, l.branch]),
      pos: uniq((l) => [l.po_id, l.po_no]), items: uniq((l) => [l.item_id, `${l.item_name} · ${l.item_code}`]),
      sites: [...sites.entries()].filter(([id]) => !scope || scope.has(Number(id))).map(([id, name]) => [id, name]).sort((a, b) => String(a[1]).localeCompare(String(b[1]))),
    },
  });
}));

module.exports = router;
