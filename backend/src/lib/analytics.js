'use strict';
/**
 * The analysis behind Charts and trends and the extra registers in the
 * Report center (design/prototype: analytics.js). Worked out from the live
 * documents; nothing is stored.
 *
 * Material is valued at the store rate — the last rate it came into a store
 * at, else the last price paid, else the item's standard rate — so every
 * stage of the flow is in the same unit and the drops between stages compare.
 */
const { many } = require('../config/db');

const N = (v) => Number(v) || 0;
const r2 = (n) => Math.round(N(n) * 100) / 100;
const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null);
const today = () => new Date().toISOString().slice(0, 10);
const days = (a, b) => Math.max(0, Math.round((new Date(`${iso(b)}T00:00:00Z`) - new Date(`${iso(a)}T00:00:00Z`)) / 864e5));
const IN = (xs) => (xs.length ? xs : [0]);

/** The store rate of each item asked for. */
async function rates(itemIds) {
  const ids = [...new Set(itemIds.map(Number))].filter(Boolean);
  if (!ids.length) return new Map();
  const rows = await many(
    `SELECT it.id, COALESCE(
        (SELECT m.rate FROM stock_movements m JOIN sites s ON s.id = m.site_id
          WHERE s.site_type = 'STORE' AND m.item_id = it.id AND m.qty > 0 AND m.rate > 0 ORDER BY m.moved_on DESC, m.id DESC LIMIT 1),
        (SELECT pol.rate FROM purchase_order_lines pol JOIN purchase_orders po ON po.id = pol.po_id
          WHERE po.status = 'APPROVED' AND pol.item_id = it.id ORDER BY po.po_date DESC, pol.id DESC LIMIT 1),
        NULLIF(it.std_rate, 0), 0) AS rate
       FROM items it WHERE it.id IN (?)`, [ids]);
  return new Map(rows.map((r) => [Number(r.id), N(r.rate)]));
}

/** Approved PRN lines on these sites, item by item, with where each quantity is now. */
async function prnFlow(siteIds) {
  // the view gives one row per make, with the item's flow repeated on each (as lib/procure.js reads it)
  const rows = await many(
    `SELECT f.indent_id, f.item_id, ANY_VALUE(f.item_name) AS item_name, ANY_VALUE(f.item_code) AS item_code, ANY_VALUE(f.uom) AS uom,
            SUM(f.indented_qty) AS indented_qty, MIN(f.to_decide_qty) AS to_decide_qty, MIN(f.at_store_qty) AS at_store_qty,
            MIN(f.in_transit_qty) AS in_transit_qty, MIN(f.at_site_qty) AS at_site_qty,
            ANY_VALUE(i.doc_no) AS doc_no, ANY_VALUE(i.site_id) AS site_id, ANY_VALUE(s.name) AS site,
            ANY_VALUE(i.needed_by) AS needed_by, ANY_VALUE(i.indent_date) AS indent_date
       FROM v_indent_item_flow f JOIN indents i ON i.id = f.indent_id JOIN sites s ON s.id = i.site_id
      WHERE i.status = 'APPROVED' AND i.site_id IN (?)
      GROUP BY f.indent_id, f.item_id`, [IN(siteIds)]);
  if (!rows.length) return [];
  const ids = [...new Set(rows.map((r) => r.indent_id))];
  const [cart, xfer] = await Promise.all([
    many(`SELECT indent_id, item_id, SUM(qty) AS q FROM v_procure_cart WHERE indent_id IN (?) GROUP BY indent_id, item_id`, [ids]),
    many(`SELECT r.indent_id, l.item_id, SUM(l.pending_qty) AS q FROM transfer_requests r JOIN v_tr_line_status l ON l.tr_id = r.id
           WHERE r.indent_id IN (?) AND r.status IN ('SUBMITTED','ACCEPTED') GROUP BY r.indent_id, l.item_id`, [ids]),
  ]);
  const k = (r) => `${r.indent_id}:${r.item_id}`;
  const c = new Map(cart.map((r) => [k(r), N(r.q)]));
  const x = new Map(xfer.map((r) => [k(r), N(r.q)]));
  // what is in the cart, or asked of another site, has left "to decide" already
  return rows.map((r) => {
    const ct = c.get(k(r)) || 0; const xf = x.get(k(r)) || 0;
    return { ...r, cart: ct, xfer: xf, to_decide_qty: Math.max(0, Math.round((N(r.to_decide_qty) - ct - xf) * 1000) / 1000) };
  });
}

/** Used at site but not yet billed, line by line, at work-order rates (design: AN.wip). */
async function wip(siteIds) {
  const { siteFlow } = require('../modules/progress.routes');
  const inBill = await many(
    `SELECT l.wo_line_id, SUM(l.qty) AS q FROM bill_lines l JOIN bills b ON b.id = l.bill_id
      WHERE b.status IN ('DRAFT','SUBMITTED') AND b.site_id IN (?) GROUP BY l.wo_line_id`, [IN(siteIds)]);
  const ib = new Map(inBill.map((r) => [Number(r.wo_line_id), N(r.q)]));
  const out = [];
  for (const id of siteIds) {
    const { rows } = await siteFlow(id);
    for (const w of rows) {
      const q = Math.round((w.cons - w.billed - (ib.get(Number(w.woLineId)) || 0)) * 1000) / 1000;
      if (q > 0.0005) out.push({ siteId: id, w, used: w.cons, billed: w.billed, inBill: ib.get(Number(w.woLineId)) || 0, q, val: r2(q * w.rate) });
    }
  }
  return out.sort((a, b) => b.val - a.val);
}

/** Every approval still waiting, as Approvals counts it for Management. */
async function waiting(siteIds, o = {}) {
  const rows = await many(
    `SELECT ac.doc_type, ac.doc_id, ac.doc_no, ac.site_id, ac.branch_id, ac.level, ac.levels, ac.pm_first, ac.level1_by, ac.waiting_since,
            s.name AS site, gu.name AS gm, pu.name AS pm, ru.name AS raised_by_name
       FROM approval_chains ac LEFT JOIN sites s ON s.id = ac.site_id
       LEFT JOIN users gu ON gu.id = s.gm_user_id LEFT JOIN users pu ON pu.id = s.pm_user_id LEFT JOIN users ru ON ru.id = ac.raised_by
      WHERE ac.status = 'PENDING' ORDER BY ac.waiting_since`);
  const ok = new Set(siteIds.map(Number));
  // a comparison or an order for the store has no site of its own
  return rows.filter((r) => (!o.branchId || Number(r.branch_id) === Number(o.branchId))
    && (!r.site_id || ok.has(Number(r.site_id)) || (o.store && r.doc_type === 'PO')));
}

/** Approved orders still to arrive, for the store or for a site in view. */
const poScope = (siteIds, o = {}) => {
  const ok = new Set(siteIds.map(Number));
  return (p) => (!o.branchId || Number(p.branch_id) === Number(o.branchId))
    && ((p.deliver_to_type === 'STORE' && o.store !== false) || ok.has(Number(p.deliver_to_id)));
};

/** Material flow: indented → ordered or sent → reached site → used → billed (design: AN.spine). */
async function spine(siteIds) {
  const [flow, used, billed] = await Promise.all([
    prnFlow(siteIds),
    many(`SELECT item_id, SUM(consumed_qty) AS q FROM v_site_consumption WHERE site_id IN (?) GROUP BY item_id`, [IN(siteIds)]),
    many(`SELECT SUM(l.line_total) AS v FROM bill_lines l JOIN bills b ON b.id = l.bill_id WHERE b.status = 'RAISED' AND b.site_id IN (?)`, [IN(siteIds)]),
  ]);
  const rt = await rates([...flow.map((f) => f.item_id), ...used.map((u) => u.item_id)]);
  const r = (id) => rt.get(Number(id)) || 0;
  let ind = 0; let open = 0; let rx = 0;
  for (const f of flow) { ind += N(f.indented_qty) * r(f.item_id); open += (N(f.to_decide_qty) + N(f.cart)) * r(f.item_id); rx += N(f.at_site_qty) * r(f.item_id); }
  const u = used.reduce((a, x) => a + Math.max(0, N(x.q)) * r(x.item_id), 0);
  return [
    { k: 'ind', name: 'Indented', sub: 'approved PRNs', v: r2(ind), go: '/report-center/prn' },
    { k: 'com', name: 'Ordered or sent', sub: 'from store, bought or transferred', v: r2(ind - open), go: '/report-center/purchase' },
    { k: 'rx', name: 'Reached site', sub: 'received at site', v: r2(rx), go: '/report-center/challans' },
    { k: 'used', name: 'Used at site', sub: 'issued to workers', v: r2(u), go: '/report-center/consumption' },
    { k: 'bill', name: 'Billed to client', sub: 'in raised RA bills', v: r2(billed[0]?.v), go: '/report-center/bills' },
  ];
}

/** Where value is sitting still, each row a queue someone can act on (design: AN.stuck). */
async function stuck(siteIds, o = {}) {
  const [flow, pos, dcs, ws, aps] = await Promise.all([
    prnFlow(siteIds),
    many(`SELECT l.po_id, l.pending_qty, l.rate, po.branch_id, po.deliver_to_id, d.site_type AS deliver_to_type
            FROM v_po_line_status l JOIN purchase_orders po ON po.id = l.po_id JOIN sites d ON d.id = po.deliver_to_id
           WHERE po.status = 'APPROVED' AND l.pending_qty > 0.0005`).then((rs) => rs.filter(poScope(siteIds, o))),
    many(`SELECT l.dc_id, l.item_id, l.in_transit_qty FROM v_dc_line_status l JOIN delivery_challans dc ON dc.id = l.dc_id
           WHERE dc.status IN ('DISPATCHED','PART_ACK') AND l.in_transit_qty > 0.0005 AND dc.to_site_id IN (?)`, [IN(siteIds)]),
    wip(siteIds),
    waiting(siteIds, o),
  ]);
  const rt = await rates([...flow.map((f) => f.item_id), ...dcs.map((d) => d.item_id)]);
  const r = (id) => rt.get(Number(id)) || 0;
  const q = (pick) => { const o = { n: 0, v: 0 }; for (const f of flow) { const x = pick(f); if (x > 0.0005) { o.n += 1; o.v += x * r(f.item_id); } } return o; };
  const td = q((f) => N(f.to_decide_qty)); const ct = q((f) => N(f.cart)); const as = q((f) => N(f.at_store_qty));
  const od = { n: new Set(pos.map((p) => p.po_id)).size, v: pos.reduce((a, p) => a + N(p.pending_qty) * N(p.rate), 0) };
  const tr = { n: new Set(dcs.map((d) => d.dc_id)).size, v: dcs.reduce((a, d) => a + N(d.in_transit_qty) * r(d.item_id), 0) };
  const wv = ws.reduce((a, w) => a + w.val, 0);
  const rows = [];
  if (td.n) rows.push({ stage: 'Approved, not decided', by: 'Procurement has not chosen store, buy or transfer', n: td.n, v: r2(td.v), owner: 'Procurement', go: '/report-center/unordered' });
  if (ct.n) rows.push({ stage: 'In the cart, not ordered', by: 'No purchase order placed yet', n: ct.n, v: r2(ct.v), owner: 'Procurement', go: '/report-center/unordered' });
  if (od.n) rows.push({ stage: 'Ordered, not received', by: 'The supplier has not delivered in full', n: od.n, v: r2(od.v), owner: 'Supplier, Store', go: '/report-center/pending' });
  if (as.n) rows.push({ stage: 'Set aside at store, not sent', by: 'Waiting for the store to dispatch', n: as.n, v: r2(as.v), owner: 'Store', go: '/report-center/stock' });
  if (tr.n) rows.push({ stage: 'On the way, not signed', by: 'The site has not signed the challan', n: tr.n, v: r2(tr.v), owner: 'Site', go: '/report-center/challans' });
  if (wv > 0) rows.push({ stage: 'Used at site, not billed', by: 'Not yet in an RA bill (at work-order rates)', n: ws.length, v: r2(wv), owner: 'Billing', go: '/report-center/wip' });
  if (aps.length) rows.push({ stage: 'Waiting for a signature', by: 'Sitting with an approver', n: aps.length, v: 0, owner: 'Approvers', go: '/approvals?tab=all' });
  return rows;
}

/** How long each open document has waited, in age bands (design: AN.ageing). */
const BANDS = ['0–7 days', '8–15 days', '16–30 days', '30+ days'];
const band = (d) => (d <= 7 ? 0 : d <= 15 ? 1 : d <= 30 ? 2 : 3);
const TYPE = { BOQ: 'BOQ', PRN: 'PRN', COMPARISON: 'Rate comparison', PO: 'Purchase order', BILL: 'RA bill' };
async function ageing(siteIds, o = {}) {
  const t = today();
  const [aps, pos, dcs] = await Promise.all([
    waiting(siteIds, o),
    many(`SELECT v.po_id, v.doc_no, v.po_date, v.supplier_name, v.branch_id, v.deliver_to_id, v.deliver_to_name, v.deliver_to_type FROM v_po_status v
           WHERE v.status = 'APPROVED' AND v.pending_qty > 0.0005`).then((rs) => rs.filter(poScope(siteIds, o))),
    many(`SELECT v.dc_id, v.doc_no, v.dc_date, v.dispatched_at, v.to_site_id, v.to_name, v.state, v.in_transit_qty FROM v_dc_status v
           WHERE v.state IN ('IN_TRANSIT','PART_ACK') AND v.to_site_id IN (?)`, [IN(siteIds)]),
  ]);
  const ok = new Set(siteIds.map(Number));
  const docs = [];
  for (const a of aps) docs.push({ id: a.doc_no, type: 'Waiting for approval', what: TYPE[a.doc_type] || a.doc_type, proj: a.site || 'Buying', since: iso(a.waiting_since), days: days(a.waiting_since, t), go: `/approvals?tab=all` });
  for (const p of pos) {
    docs.push({ id: p.doc_no, type: 'Order not fully received', what: p.supplier_name, proj: p.deliver_to_name, since: iso(p.po_date), days: days(p.po_date, t), go: `/purchase-orders/${p.po_id}` });
  }
  for (const d of dcs) if (ok.has(Number(d.to_site_id))) docs.push({ id: d.doc_no, type: 'Challan not signed', what: `${Math.round(N(d.in_transit_qty) * 1000) / 1000} not yet received`, proj: d.to_name, since: iso(d.dispatched_at || d.dc_date), days: days(d.dispatched_at || d.dc_date, t), go: `/challans/${d.dc_id}` });
  for (const x of docs) x.band = band(x.days);
  const types = ['Waiting for approval', 'Order not fully received', 'Challan not signed'];
  return { docs: docs.sort((a, b) => b.days - a.days), types, groups: BANDS.map((b, i) => ({ label: b, values: types.map((ty) => docs.filter((x) => x.type === ty && x.band === i).length) })) };
}

/** What has been bought, by category, valued at the last price paid (design: AN.categorySpend). */
async function categorySpend() {
  const rows = await many(
    `SELECT it.id, ANY_VALUE(it.name) AS name, ANY_VALUE(COALESCE(c.name, 'Other')) AS cat, SUM(m.qty) AS q
       FROM stock_movements m JOIN items it ON it.id = m.item_id LEFT JOIN item_categories c ON c.id = it.category_id
      WHERE m.kind = 'GRN' AND m.qty > 0 GROUP BY it.id`);
  const rt = await rates(rows.map((r) => r.id));
  const by = new Map();
  for (const r of rows) {
    const x = by.get(r.cat) || { cat: r.cat, v: 0, items: [] };
    x.v += N(r.q) * (rt.get(Number(r.id)) || 0); x.items.push(r.name); by.set(r.cat, x);
  }
  return [...by.values()].map((x) => ({ ...x, v: r2(x.v) })).sort((a, b) => b.v - a.v);
}

/** Value received from each supplier (design: AN.topSuppliers). */
async function topSuppliers() {
  return (await many(
    `SELECT sp.id, sp.name, COALESCE(SUM(gl.qty * pl.rate), 0) AS v
       FROM suppliers sp LEFT JOIN purchase_orders po ON po.supplier_id = sp.id AND po.status = 'APPROVED'
       LEFT JOIN goods_receipts g ON g.po_id = po.id AND g.status = 'CONFIRMED'
       LEFT JOIN goods_receipt_lines gl ON gl.grn_id = g.id LEFT JOIN purchase_order_lines pl ON pl.id = gl.po_line_id
      GROUP BY sp.id ORDER BY v DESC`)).map((r) => ({ id: r.id, name: r.name, v: r2(r.v) }));
}

/** Ordered (basic, approved orders by order date) and received (GRN value by receipt date), month by month. */
async function monthlyBuying(months) {
  const from = `${months[0].key}-01`;
  const [ord, rcv] = await Promise.all([
    many(`SELECT DATE_FORMAT(po.po_date, '%Y-%m') AS m, SUM(pl.basic) AS v FROM purchase_orders po JOIN purchase_order_lines pl ON pl.po_id = po.id
           WHERE po.status = 'APPROVED' AND po.po_date >= ? GROUP BY m`, [from]),
    many(`SELECT DATE_FORMAT(g.receipt_date, '%Y-%m') AS m, SUM(gl.qty * pl.rate) AS v FROM goods_receipts g JOIN goods_receipt_lines gl ON gl.grn_id = g.id
           JOIN purchase_order_lines pl ON pl.id = gl.po_line_id WHERE g.status = 'CONFIRMED' AND g.receipt_date >= ? GROUP BY m`, [from]),
  ]);
  const at = (rows, k) => N(rows.find((r) => r.m === k)?.v);
  return months.map((m) => ({ label: m.label, values: [Math.round(at(ord, m.key) / 1e3) / 100, Math.round(at(rcv, m.key) / 1e3) / 100] }));
}

/** Every item in hand at every place in view, and on the road, at store rates (design: AN.stockEverywhere). */
async function stockEverywhere(siteIds, seeStore) {
  const [bal, road] = await Promise.all([
    many(`SELECT b.site_id, s.name AS place, s.site_type, s.location, b.item_id, b.item_code, b.item_name, b.uom, b.qty, b.last_moved,
                 c.name AS cat
            FROM v_stock_balance b JOIN sites s ON s.id = b.site_id JOIN items it ON it.id = b.item_id
            LEFT JOIN item_categories c ON c.id = it.category_id
           WHERE b.qty > 0.0005 AND ((s.site_type = 'STORE' AND ?) OR (s.site_type = 'SITE' AND s.id IN (?)))`, [seeStore ? 1 : 0, IN(siteIds)]),
    many(`SELECT dc.id, dc.doc_no, dc.dc_date, dc.to_site_id, ts.name AS to_name, l.item_id, l.item_code, l.item_name, l.uom, l.in_transit_qty AS qty,
                 c.name AS cat
            FROM v_dc_line_status l JOIN delivery_challans dc ON dc.id = l.dc_id JOIN sites ts ON ts.id = dc.to_site_id
            JOIN items it ON it.id = l.item_id LEFT JOIN item_categories c ON c.id = it.category_id
           WHERE dc.status IN ('DISPATCHED','PART_ACK') AND l.in_transit_qty > 0.0005 AND (? OR dc.to_site_id IN (?))`, [seeStore ? 1 : 0, IN(siteIds)]),
  ]);
  const rt = await rates([...bal.map((b) => b.item_id), ...road.map((r) => r.item_id)]);
  const rows = bal.map((b) => ({ kind: b.site_type === 'STORE' ? 'store' : 'site', placeId: b.site_id, where: b.place, location: b.location, itemId: b.item_id, code: b.item_code, name: b.item_name, uom: b.uom, cat: b.cat,
    q: N(b.qty), val: r2(N(b.qty) * (rt.get(Number(b.item_id)) || 0)), last: iso(b.last_moved) }))
    .concat(road.map((r) => ({ kind: 'road', placeId: null, dcId: r.id, dcNo: r.doc_no, toName: r.to_name, where: `On the road · ${r.doc_no} to ${r.to_name}`, itemId: r.item_id, code: r.item_code, name: r.item_name, uom: r.uom, cat: r.cat,
      q: N(r.qty), val: r2(N(r.qty) * (rt.get(Number(r.item_id)) || 0)), last: iso(r.dc_date) })));
  return rows;
}

module.exports = { N, r2, iso, today, days, rates, poScope, prnFlow, wip, waiting, spine, stuck, ageing, BANDS, categorySpend, topSuppliers, monthlyBuying, stockEverywhere };
