'use strict';
/**
 * Procurement, the way an online order works (design/prototype: screens-proc.js).
 *
 *   GET  /procure/counts                 the menu's numbers: PRNs to decide, cart, orders, short
 *   GET  /procure/home                   the desk: cues, short in the store, orders in flight, numbers
 *   GET  /procure/prns                   to decide (with the suggestion), store requests, decided · on the way
 *   GET  /procure/prns/:id               one PRN, line by line;  POST /procure/prns/:id/decide
 *   POST /procure/prns/suggested         use the suggestion on one PRN, or on every PRN
 *   POST /procure/store-requests/:id/cart · /close
 *   GET  /procure/cart                   what to buy, item by item;  PUT /cart/part · POST /cart/to-store
 *   GET  /procure/checkout               compare quotes, choose delivery, review
 *   POST /procure/orders                 send an order request for approval (rates, then orders)
 *   POST /procure/orders/:id/place       an approved comparison without a plan: choose delivery and place
 *   POST /procure/orders/:id/cancel      a request that was sent back
 *   GET  /procure/orders · /orders/:key  every order from the moment it is sent
 *   GET  /procure/stock · /stock/:itemId where every item lies: each store, each site, on the road
 */
const router = require('express').Router();
const { z } = require('zod');
const { many, one, run, tx } = require('../config/db');
const { validate, wrap } = require('../middleware/validate');
const { nextDocNo } = require('../lib/docNo');
const { log } = require('../lib/audit');
const chain = require('../lib/approvals');
const { instruct, centralStoreOf, freeStock, activeStores } = require('../lib/dispatch');
const { badRequest, conflict, notFound, forbidden } = require('../lib/errors');
const { COMPANY, DEFAULT_TERMS, termsFor } = require('../lib/company');
const P = require('../lib/procure');
const { scopeOf } = require('../lib/access');

const { N, r3, iso, today, keyOf } = P;
const branchQ = z.object({ branchId: z.coerce.number().int().positive().optional() });
const mustBuy = (req) => {
  if (req.user && req.user.department !== 'Procurement') throw forbidden('Only Procurement decides, buys and orders');
};
const plural = (n, one1, many1 = `${one1}s`) => `${n} ${n === 1 ? one1 : many1}`;
const fmtQ = (n) => String(r3(n));

/* ============================================================ shared reads */
async function storeRowsFor(branchId) {
  // the central stores' rows, as the store screens show them (short, enough, covered)
  const stores = await many(
    `SELECT id, name, code, branch_id, location FROM sites WHERE site_type = 'STORE' AND status = 'ACTIVE' ${branchId ? 'AND branch_id = ?' : ''}
      ORDER BY is_central DESC, id`, branchId ? [branchId] : []);
  const central = new Map();
  for (const s of stores) if (!central.has(s.branch_id)) central.set(s.branch_id, s);
  const { stockRows } = require('./storeops.routes');
  const out = [];
  for (const s of central.values()) {
    for (const r of await stockRows(s)) out.push({ ...r, storeId: s.id, branchId: s.branch_id });
  }
  return out;
}

/** The PRN fill: from the store, bought, from a site; at site or on its way (ERP.prnFill). */
async function fills(lines) {
  if (!lines.length) return new Map();
  const ids = [...new Set(lines.map((l) => l.indentId))];
  const [acked, paid] = await Promise.all([
    many(`SELECT dli.indent_id, dl.item_id, fs.site_type,
                 SUM(CASE WHEN dl.qty > 0 THEN dls.acked_qty * (dli.qty / dl.qty) ELSE 0 END) AS acked
            FROM dc_line_indents dli
            JOIN delivery_challan_lines dl ON dl.id = dli.dc_line_id
            JOIN delivery_challans dc ON dc.id = dl.dc_id
            JOIN sites fs ON fs.id = dc.from_site_id
            JOIN v_dc_line_status dls ON dls.dc_line_id = dl.id
           WHERE dli.indent_id IN (?) AND dc.status IN ('DISPATCHED','PART_ACK','ACKNOWLEDGED')
           GROUP BY dli.indent_id, dl.item_id, fs.site_type`, [ids]),
    P.lastPaid(null, lines.map((l) => l.itemId)),
  ]);
  const ak = (i, it, t) => N(acked.find((a) => a.indent_id === i && a.item_id === it && a.site_type === t)?.acked);
  const byPrn = new Map();
  for (const l of lines) {
    const viaStore = ak(l.indentId, l.itemId, 'STORE'); const viaSite = ak(l.indentId, l.itemId, 'SITE');
    const direct = Math.max(0, r3(l.atSite - viaStore - viaSite));
    const stock = l.fromStock; const bought = l.committed; const xfer = l.xfer;
    const dStock = Math.min(stock, viaStore);
    const dBought = Math.min(bought, direct + Math.max(0, viaStore - dStock));
    const dXfer = Math.min(xfer, viaSite);
    const x = { itemId: l.itemId, code: l.code, name: l.name, uom: l.uom, asked: l.asked, stock, bought, xfer, cart: l.cart, toDecide: l.toDecide,
      dStock, dBought, dXfer, got: r3(dStock + dBought + dXfer), rate: paid.get(l.itemId)?.rate || 1 };
    if (!byPrn.has(l.indentId)) byPrn.set(l.indentId, []);
    byPrn.get(l.indentId).push(x);
  }
  const out = new Map();
  for (const [id, ls] of byPrn) {
    const sum = (k) => ls.reduce((a, x) => a + x[k] * x.rate, 0);
    const tot = sum('asked') || 1; const pct = {};
    ['stock', 'bought', 'xfer', 'cart', 'toDecide', 'dStock', 'dBought', 'dXfer', 'got'].forEach((k) => { pct[k] = sum(k) / tot * 100; });
    out.set(id, { lines: ls.map(({ rate, ...x }) => x), pct,
      decided: ls.every((x) => x.toDecide < 0.0005 && x.cart < 0.0005), atSite: ls.every((x) => x.got >= x.asked - 0.0005) });
  }
  return out;
}

/** Open store requests, line by line, with where each line stands. */
async function storeRequests(branchId) {
  const reqs = await many(
    `SELECT r.*, u.name AS raised_by_name, s.name AS store_name FROM store_requests r
       LEFT JOIN users u ON u.id = r.raised_by JOIN sites s ON s.id = r.store_id
      WHERE r.status = 'OPEN' ${branchId ? 'AND r.branch_id = ?' : ''} ORDER BY r.needed_by IS NULL, r.needed_by, r.id`, branchId ? [branchId] : []);
  const lines = await P.srLines(null, reqs.map((r) => r.id));
  const shelf = new Map();
  for (const b of [...new Set(reqs.map((r) => r.branch_id))]) {
    const st = await centralStoreOf(null, b);
    const items = [...new Set(lines.filter((l) => l.branchId === b).map((l) => l.itemId))];
    if (st && items.length) {
      const f = await freeStock(null, st.id, items);
      for (const [id, v] of f) shelf.set(`${b}:${id}`, v);
    }
  }
  return reqs.map((r) => {
    const ls = lines.filter((l) => l.requestId === r.id).map((l) => ({ ...l, on: shelf.get(`${r.branch_id}:${l.itemId}`)?.shelf || 0, free: shelf.get(`${r.branch_id}:${l.itemId}`)?.free || 0 }));
    return { id: r.id, docNo: r.doc_no, store: r.store_name, storeId: r.store_id, date: iso(r.raised_on), need: iso(r.needed_by), forWhom: r.for_whom, note: r.note,
      by: r.raised_by_name, status: r.status, st: P.srState(r, ls), lines: ls };
  });
}

/* ============================================================ counts and home */
async function counts(branchId) {
  const [lines, srs, groups, reqs, back, rows, loss] = await Promise.all([
    P.prnLines(null, { branchId }), storeRequests(branchId), P.cartGroups(null, { branchId }), P.openRequests(null, { branchId }),
    many(`SELECT COUNT(*) AS n FROM purchase_orders WHERE status = 'RETURNED' ${branchId ? 'AND branch_id = ?' : ''}`, branchId ? [branchId] : []),
    storeRowsFor(branchId),
    many(`SELECT COUNT(*) AS n FROM stock_loss_notes WHERE status = 'PENDING' AND level = 1 ${branchId ? 'AND branch_id = ?' : ''}`, branchId ? [branchId] : []),
  ]);
  const lock = P.lockedBy(reqs);
  return {
    dec: new Set(lines.filter((l) => l.toDecide > 0.0005).map((l) => l.indentId)).size + srs.filter((q) => q.lines.some((l) => l.left > 0.0005)).length,
    cart: groups.filter((g) => g.total - (lock.get(g.key)?.qty || 0) > 0.0005).length,
    ord: reqs.filter((r) => r.status === 'RETURNED' || r.status === 'APPROVED').length + N(back[0]?.n),
    short: rows.filter((r) => r.st.k === 'short').length,
    lossb: N(loss[0]?.n),
  };
}

router.get('/counts', validate(branchQ, 'query'), wrap(async (req, res) => {
  res.json(await counts(req.query.branchId));
}));

/**
 * PRNs the project manager or the GM has approved and Management has not
 * yet: Procurement sees them coming and can ask for the signature. A
 * project with neither has only Management's to wait for.
 */
async function underApproval(branchId) {
  const [rows, mg] = await Promise.all([
    many(`SELECT i.id, i.doc_no, i.kind, i.needed_by, i.indent_date, s.name AS site, u.name AS by_name, l1.name AS signed_by, ac.level1_at,
                 (SELECT COUNT(DISTINCT il.item_id) FROM indent_lines il WHERE il.indent_id = i.id) AS items,
                 GREATEST(0, FLOOR(TIMESTAMPDIFF(HOUR, ac.waiting_since, NOW()) / 24)) AS days
            FROM approval_chains ac JOIN indents i ON i.id = ac.doc_id JOIN sites s ON s.id = i.site_id
            LEFT JOIN users u ON u.id = i.raised_by LEFT JOIN users l1 ON l1.id = ac.level1_by
           WHERE ac.doc_type = 'PRN' AND ac.status = 'PENDING' AND i.status = 'SUBMITTED'
             AND (ac.level = 2 OR (ac.levels = 1 AND ac.pm_first = 0)) ${branchId ? 'AND i.branch_id = ?' : ''}
           ORDER BY ac.waiting_since, i.id`, branchId ? [branchId] : []),
    many(`SELECT name FROM users WHERE department = 'Management' AND is_active = 1 ORDER BY id`),
  ]);
  const who = mg.map((u) => u.name).join(' or ') || 'Management';
  return rows.map((r) => ({ id: r.id, docNo: r.doc_no, consumable: r.kind === 'CONSUMABLE', site: r.site, by: r.by_name, raised: iso(r.indent_date), need: iso(r.needed_by),
    items: N(r.items), signedBy: r.signed_by || null, signedOn: iso(r.level1_at), days: N(r.days), with: who }));
}

router.get('/home', validate(branchQ, 'query'), wrap(async (req, res) => {
  const b = req.query.branchId;
  const [appr, lines, groups, rows, late, wait, month, inflight] = await Promise.all([
    underApproval(b), P.prnLines(null, { branchId: b }), P.cartGroups(null, { branchId: b }), storeRowsFor(b),
    many(`SELECT COUNT(*) AS n FROM v_po_status v WHERE v.status = 'APPROVED' AND v.expected_date < CURDATE() AND v.pending_qty > 0.0005 ${b ? 'AND v.branch_id = ?' : ''}`, b ? [b] : []),
    many(`SELECT (SELECT COUNT(*) FROM purchase_orders WHERE status = 'SUBMITTED' ${b ? 'AND branch_id = ?' : ''})
               AS n`, b ? [b] : []),
    many(`SELECT COALESCE(SUM(v.po_value), 0) AS v FROM v_po_status v WHERE v.status = 'APPROVED'
             AND DATE_FORMAT(v.po_date, '%Y-%m') = DATE_FORMAT(CURDATE(), '%Y-%m') ${b ? 'AND v.branch_id = ?' : ''}`, b ? [b] : []),
    many(`SELECT v.po_id, v.doc_no, v.supplier_name, v.deliver_to_name, v.po_value, v.expected_date, v.status, v.ordered_qty, v.received_qty
            FROM v_po_status v WHERE v.status IN ('SUBMITTED','APPROVED') ${b ? 'AND v.branch_id = ?' : ''}
           ORDER BY v.po_date DESC, v.po_id DESC LIMIT 5`, b ? [b] : []),
  ]);
  const td = lines.filter((l) => l.toDecide > 0.0005);
  const t = today();
  res.json({
    underApproval: appr, toDecide: td.length, prns: new Set(td.map((l) => l.indentId)).size, cart: groups.length,
    short: rows.filter((r) => r.st.k === 'short').map(({ value, ...r }) => r).sort((a, c) => a.after - c.after),
    stockCheck: rows.filter((r) => r.need > 0.0005).map(({ value, ...r }) => r),
    late: N(late[0]?.n), wait: N(wait[0]?.n), month: N(month[0]?.v),
    orders: inflight.map((o) => ({ id: o.po_id, docNo: o.doc_no, supplier: o.supplier_name, to: o.deliver_to_name, value: N(o.po_value),
      due: iso(o.expected_date), late: o.status === 'APPROVED' && iso(o.expected_date) < t && N(o.received_qty) < N(o.ordered_qty) - 0.0005,
      status: o.status, pct: N(o.ordered_qty) ? Math.round(Math.min(N(o.received_qty), N(o.ordered_qty)) / N(o.ordered_qty) * 100) : 0 })),
  });
}));

/* ============================================================ PRNs */
router.get('/prns', validate(branchQ, 'query'), wrap(async (req, res) => {
  const b = req.query.branchId;
  const lines = await P.prnLines(null, { branchId: b });
  const { byPrn } = await P.suggestions(null, lines);
  const prns = new Map();
  for (const l of lines) if (!prns.has(l.indentId)) prns.set(l.indentId, { id: l.indentId, docNo: l.docNo, siteId: l.siteId, site: l.site, need: l.need, raised: l.raised, by: l.by, n: 0 });
  for (const l of lines) prns.get(l.indentId).n += 1;
  const todo = [...byPrn.entries()].map(([id, ls]) => ({ prn: prns.get(id), lines: ls, done: prns.get(id).n - ls.length }));
  const undecided = new Set(byPrn.keys());
  const rest = lines.filter((l) => !undecided.has(l.indentId));
  const f = await fills(rest);
  const prog = [...f.entries()].filter(([, x]) => !x.atSite).map(([id, x]) => ({ prn: prns.get(id), fill: x }))
    .sort((a, c) => ((a.prn.need || '9') < (c.prn.need || '9') ? -1 : 1));
  res.json({ todo, appr: await underApproval(b), sr: (await storeRequests(b)).filter((q) => q.st.k !== 'done'), prog });
}));

router.get('/prns/:id', wrap(async (req, res) => {
  const id = N(req.params.id);
  const prn = await one(
    `SELECT i.id, i.doc_no, i.status, i.needed_by, i.indent_date, i.branch_id, i.site_id, s.name AS site, u.name AS by_name,
            u1.name AS l1, u2.name AS l2
       FROM indents i JOIN sites s ON s.id = i.site_id LEFT JOIN users u ON u.id = i.raised_by
       LEFT JOIN approval_chains ac ON ac.doc_type = 'PRN' AND ac.doc_id = i.id
       LEFT JOIN users u1 ON u1.id = ac.level1_by LEFT JOIN users u2 ON u2.id = ac.level2_by
      WHERE i.id = ?`, [id]);
  if (!prn) throw notFound('No such PRN');
  const all = await P.prnLines(null, { branchId: prn.branch_id });
  const { byPrn } = await P.suggestions(null, all);
  const mine = byPrn.get(id) || [];
  // every central store, and what each has free of these items (6 Dec 2026): Procurement chooses which sends
  const own = await centralStoreOf(null, prn.branch_id);
  const stores = await activeStores(null);
  const freeBy = new Map();
  for (const st of stores) freeBy.set(st.id, await freeStock(null, st.id, mine.map((l) => l.itemId)));
  const [paid, spare] = await Promise.all([
    P.lastPaid(null, mine.map((l) => l.itemId)),
    mine.length ? many(
      `SELECT b.site_id, s.name, b.item_id, b.qty FROM v_stock_balance b JOIN sites s ON s.id = b.site_id
        WHERE s.site_type = 'SITE' AND s.branch_id = ? AND s.id <> ? AND b.item_id IN (?) AND b.qty > 0.0005 ORDER BY b.qty DESC`,
      [prn.branch_id, prn.site_id, mine.map((l) => l.itemId)]) : [],
  ]);
  res.json({
    prn: { id: prn.id, docNo: prn.doc_no, status: prn.status, need: iso(prn.needed_by), raised: iso(prn.indent_date), siteId: prn.site_id, site: prn.site, by: prn.by_name,
      approvedBy: [prn.l1, prn.l2].filter(Boolean) },
    stores: stores.map((st) => ({ id: st.id, name: st.name, code: st.code, branch: st.branch, own: Number(st.id) === Number(own?.id) })),
    lines: mine.map((l) => ({ ...l, last: paid.get(l.itemId)?.rate || 0,
      at: stores.map((st) => ({ storeId: st.id, free: freeBy.get(st.id).get(l.itemId)?.free || 0, shelf: freeBy.get(st.id).get(l.itemId)?.shelf || 0 })),
      sites: spare.filter((x) => x.item_id === l.itemId).map((x) => ({ siteId: x.site_id, name: x.name, holds: N(x.qty) })) })),
  });
}));

const decideBody = z.object({
  lines: z.array(z.object({
    itemId: z.coerce.number().int().positive(),
    store: z.coerce.number().min(0).default(0),
    // or from named stores: how much each central store sends
    from: z.array(z.object({ storeId: z.coerce.number().int().positive(), qty: z.coerce.number().min(0) })).max(20).optional(),
    buy: z.coerce.number().min(0).default(0),
    xferFrom: z.coerce.number().int().positive().nullish(),
    xferQty: z.coerce.number().min(0).default(0),
  })).min(1).max(300),
});

/** One PRN decided: store sends (an instruction), buy (the cart), ask a site (a transfer request). */
async function decideOne(conn, indentId, dec, user) {
  const prn = await one(`SELECT i.*, s.name AS site_name FROM indents i JOIN sites s ON s.id = i.site_id WHERE i.id = ? FOR UPDATE`, [indentId], conn);
  if (!prn) throw notFound('No such PRN');
  if (prn.status !== 'APPROVED') throw conflict(`${prn.doc_no} is not approved`);
  const lines = await P.prnLines(conn, { indentId });
  const toStore = []; const a = []; const b = []; const x = [];
  const asks = new Map();
  for (const d of dec) {
    const l = lines.find((y) => y.itemId === d.itemId);
    if (!l) throw badRequest(`That item is not on ${prn.doc_no}`);
    const xq = d.xferFrom ? r3(d.xferQty) : 0;
    const from = (d.from || []).filter((f) => N(f.qty) > 0.0005);
    const fromQty = r3(from.reduce((t, f) => t + N(f.qty), 0));
    const sum = r3(N(d.store) + fromQty + N(d.buy) + xq);
    if (sum > l.toDecide + 0.0005) throw conflict(`${l.code} — ${l.name}: only ${fmtQ(l.toDecide)} ${l.uom} is still to decide`, { itemId: l.itemId, available: l.toDecide });
    if (N(d.store) > 0.0005) { toStore.push({ indentId, itemId: l.itemId, qty: r3(d.store) }); a.push(`${fmtQ(d.store)} ${l.uom} ${l.name}`); }
    for (const f of from) {
      const st = await one(`SELECT name FROM sites WHERE id = ? AND site_type = 'STORE' AND status = 'ACTIVE'`, [f.storeId], conn);
      if (!st) throw badRequest('Choose one of the central stores to send from');
      toStore.push({ indentId, itemId: l.itemId, qty: r3(f.qty), storeId: f.storeId });
      a.push(`${fmtQ(f.qty)} ${l.uom} ${l.name} from ${st.name}`);
    }
    if (N(d.buy) > 0.0005) {
      await P.cartEntry(conn, { branchId: prn.branch_id, indentId, itemId: l.itemId, makeId: l.makeId, qty: d.buy, reason: 'DECIDED', user });
      b.push(`${fmtQ(d.buy)} ${l.uom} ${l.name}`);
    }
    if (xq > 0.0005) {
      if (!asks.has(d.xferFrom)) asks.set(d.xferFrom, []);
      asks.get(d.xferFrom).push({ l, qty: xq });
    }
  }
  if (toStore.length) await instruct(conn, toStore, user);
  for (const [from, ls] of asks) {
    const site = await one(`SELECT * FROM sites WHERE id = ? AND site_type = 'SITE'`, [from], conn);
    if (!site || site.id === prn.site_id || site.branch_id !== prn.branch_id) throw badRequest('Choose another site in the same branch to ask');
    for (const y of ls) {
      const h = await one(`SELECT qty FROM v_stock_balance WHERE site_id = ? AND item_id = ?`, [from, y.l.itemId], conn);
      if (y.qty > N(h?.qty) + 0.0005) throw conflict(`${site.name} holds only ${fmtQ(N(h?.qty))} ${y.l.uom} of ${y.l.name}`);
    }
    const store = await centralStoreOf(conn, prn.branch_id);
    const docNo = await nextDocNo(conn, 'TR', today());
    const r = await run(
      `INSERT INTO transfer_requests (doc_no, branch_id, store_id, from_site_id, to_site_id, indent_id, request_date, needed_by, status, note, raised_by)
       VALUES (?, ?, ?, ?, ?, ?, CURDATE(), ?, 'SUBMITTED', ?, ?)`,
      [docNo, prn.branch_id, store.id, from, prn.site_id, prn.id, prn.needed_by || null, `Asked by Procurement for ${prn.doc_no}`, user?.id || null], conn);
    for (const y of ls) {
      const it = await one(`SELECT uom_id FROM items WHERE id = ?`, [y.l.itemId], conn);
      await run(`INSERT INTO transfer_request_lines (tr_id, item_id, make_id, uom_id, qty) VALUES (?, ?, ?, ?, ?)`,
        [r.insertId, y.l.itemId, y.l.makeId || null, it.uom_id, y.qty], conn);
    }
    await run(`INSERT INTO tr_events (tr_id, action, user_id) VALUES (?, 'RAISED', ?)`, [r.insertId, user?.id || null], conn);
    await log(conn, { entity: 'TR', entityId: r.insertId, docNo, action: 'Raised', detail: `${site.name} to send to ${prn.site_name} against ${prn.doc_no}`, user });
    x.push(`${docNo} to ${site.name}`);
  }
  if (!a.length && !b.length && !x.length) throw badRequest('Nothing to confirm');
  const msg = `${prn.doc_no}: ${[a.length ? `store sends ${a.join(', ')}` : '', b.length ? `added to the cart ${b.join(', ')}` : '', x.length ? `asked ${x.join(', ')}` : ''].filter(Boolean).join(' · ')}.`;
  await log(conn, { entity: 'PRN', entityId: prn.id, docNo: prn.doc_no, action: 'Decided', detail: msg, user });
  return msg;
}

router.post('/prns/:id/decide', validate(decideBody), wrap(async (req, res) => {
  mustBuy(req);
  const message = await tx((conn) => decideOne(conn, N(req.params.id), req.body.lines, req.user), { readCommitted: true });
  res.json({ ok: true, message });
}));

/** Use the suggestion: one PRN, or every PRN still to decide (soonest needed first). */
router.post('/prns/suggested', validate(z.object({ indentId: z.coerce.number().int().positive().optional(), branchId: z.coerce.number().int().positive().optional() })), wrap(async (req, res) => {
  mustBuy(req);
  const out = await tx(async (conn) => {
    const lines = await P.prnLines(conn, { branchId: req.body.branchId });
    const { byPrn } = await P.suggestions(conn, lines);
    const ids = req.body.indentId ? [req.body.indentId] : [...byPrn.keys()];
    if (req.body.indentId && !byPrn.has(req.body.indentId)) throw badRequest('This PRN has nothing left to decide');
    const msgs = [];
    for (const id of ids) {
      // worked out again for each PRN: the one before may have taken the free stock
      const now = await P.prnLines(conn, { branchId: req.body.branchId });
      const sg = (await P.suggestions(conn, now)).byPrn.get(id);
      if (!sg) continue;
      msgs.push(await decideOne(conn, id, sg.map((x) => ({ itemId: x.itemId, store: x.store, buy: x.buy })), req.user));
    }
    return msgs;
  }, { readCommitted: true });
  res.json({ ok: true, n: out.length, message: req.body.indentId ? out[0] : `${plural(out.length, 'PRN')} decided as suggested.` });
}));

/* ============================================================ store requests */
router.post('/store-requests/:id/cart', validate(z.object({ qtys: z.record(z.coerce.number().min(0)).optional() })), wrap(async (req, res) => {
  mustBuy(req);
  const message = await tx(async (conn) => {
    const r = await one(`SELECT * FROM store_requests WHERE id = ? FOR UPDATE`, [req.params.id], conn);
    if (!r) throw notFound('No such store indent');
    if (r.status !== 'OPEN') throw conflict(`${r.doc_no} is closed`);
    const ls = await P.srLines(conn, [r.id]);
    let n = 0;
    for (const l of ls) {
      const v = req.body.qtys && req.body.qtys[l.lineId] != null ? N(req.body.qtys[l.lineId]) : l.left;
      if (v > l.left + 0.0005) throw conflict(`${l.name}: only ${fmtQ(l.left)} ${l.uom} is still to decide`);
      if (v > 0.0005) { await P.cartEntry(conn, { branchId: r.branch_id, srLineId: l.lineId, itemId: l.itemId, makeId: l.makeId, qty: v, reason: 'DECIDED', user: req.user }); n += 1; }
    }
    if (!n) throw badRequest(`Nothing left to add from ${r.doc_no}`);
    await log(conn, { entity: 'SRQ', entityId: r.id, docNo: r.doc_no, action: 'Added to the cart', user: req.user });
    return `${r.doc_no}: ${plural(n, 'item')} added to the cart. They will be delivered to the central store.`;
  });
  res.json({ ok: true, message });
}));

router.post('/store-requests/:id/close', validate(z.object({ note: z.string().trim().min(2, 'Say why — the store sees it').max(400) })), wrap(async (req, res) => {
  mustBuy(req);
  await tx(async (conn) => {
    const r = await one(`SELECT * FROM store_requests WHERE id = ? FOR UPDATE`, [req.params.id], conn);
    if (!r) throw notFound('No such store indent');
    if (r.status !== 'OPEN') throw conflict(`${r.doc_no} is already closed`);
    const ls = await P.srLines(conn, [r.id]);
    if (ls.some((l) => l.ord + l.rcv > 0.0005)) throw conflict('Part of it is on an order already. It closes itself when that arrives.');
    for (const l of ls) if (l.cart > 0.0005) await P.cartEntry(conn, { branchId: r.branch_id, srLineId: l.lineId, itemId: l.itemId, makeId: l.makeId, qty: -l.cart, reason: 'CLOSED', user: req.user });
    await run(`UPDATE store_requests SET status = 'CLOSED', close_note = ? WHERE id = ?`, [req.body.note, r.id], conn);
    await log(conn, { entity: 'SRQ', entityId: r.id, docNo: r.doc_no, action: 'Closed by Procurement', detail: req.body.note, user: req.user });
  });
  res.json({ ok: true });
}));

/* ============================================================ the cart */
async function cartView(branchId) {
  const [groups, reqs] = await Promise.all([P.cartGroups(null, { branchId }), P.openRequests(null, { branchId })]);
  const lock = P.lockedBy(reqs);
  const paid = await P.lastPaid(null, groups.map((g) => g.itemId));
  const at = await P.freeAt(null, groups.map((g) => ({ branchId: g.branchId, itemId: g.itemId })));
  return {
    groups: groups.map((g) => {
      const lk = lock.get(g.key);
      const locked = Math.min(lk?.qty || 0, g.total);
      return { ...g, locked, lockedBy: lk?.by || [], avail: r3(Math.max(0, g.total - locked)), last: paid.get(g.itemId)?.rate || 0,
        gst: paid.get(g.itemId)?.gst || 18, free: at.get(g.branchId)?.free.get(g.itemId) || 0 };
    }),
    reqs,
    branches: [...new Set(groups.map((g) => g.branchId))].length,
  };
}

router.get('/cart', validate(branchQ, 'query'), wrap(async (req, res) => {
  res.json(await cartView(req.query.branchId));
}));

router.put('/cart/part', validate(z.object({
  indentId: z.coerce.number().int().positive().optional(),
  srLineId: z.coerce.number().int().positive().optional(),
  itemId: z.coerce.number().int().positive(),
  qty: z.coerce.number().min(0),
})), wrap(async (req, res) => {
  mustBuy(req);
  const b = req.body;
  if (!b.indentId === !b.srLineId) throw badRequest('Name the PRN or the store indent line');
  const message = await tx(async (conn) => {
    if (b.indentId) {
      const l = (await P.prnLines(conn, { indentId: b.indentId })).find((x) => x.itemId === b.itemId);
      if (!l) throw badRequest('That item is not on that PRN');
      const max = r3(l.cart + l.toDecide);
      if (b.qty > max + 0.0005) throw conflict(`At most ${fmtQ(max)} ${l.uom} can be bought for ${l.docNo}`);
      await P.cartEntry(conn, { branchId: l.branchId, indentId: b.indentId, itemId: b.itemId, makeId: l.makeId, qty: r3(b.qty - l.cart), reason: 'SET', user: req.user });
      return `${l.docNo}: ${b.qty > 0.0005 ? 'cart quantity changed.' : 'taken out of the cart. It is back with you to decide.'}`;
    }
    const sl = await one(`SELECT l.request_id FROM store_request_lines l WHERE l.id = ?`, [b.srLineId], conn);
    if (!sl) throw notFound('No such store indent line');
    const r = await one(`SELECT * FROM store_requests WHERE id = ?`, [sl.request_id], conn);
    const l = (await P.srLines(conn, [r.id])).find((x) => x.lineId === b.srLineId);
    const max = r3(l.cart + l.left);
    if (b.qty > max + 0.0005) throw conflict(`At most ${fmtQ(max)} ${l.uom} can be bought for ${r.doc_no}`);
    await P.cartEntry(conn, { branchId: r.branch_id, srLineId: b.srLineId, itemId: l.itemId, makeId: l.makeId, qty: r3(b.qty - l.cart), reason: 'SET', user: req.user });
    return `${r.doc_no}: ${b.qty > 0.0005 ? 'cart quantity changed.' : 'taken out of the cart. It is back with you to decide.'}`;
  });
  res.json({ ok: true, message });
}));

/** The store has it free after all: send that much of a PRN's cart line from the store instead. */
router.post('/cart/to-store', validate(z.object({ indentId: z.coerce.number().int().positive(), itemId: z.coerce.number().int().positive() })), wrap(async (req, res) => {
  mustBuy(req);
  const message = await tx(async (conn) => {
    const l = (await P.prnLines(conn, { indentId: req.body.indentId })).find((x) => x.itemId === req.body.itemId);
    if (!l || l.cart < 0.0005) throw badRequest('That line is not in the cart');
    const at = await P.freeAt(conn, [l]);
    const n = r3(Math.min(l.cart, at.get(l.branchId)?.free.get(l.itemId) || 0));
    if (n < 0.0005) throw conflict('Nothing of this item is free in the store');
    await P.cartEntry(conn, { branchId: l.branchId, indentId: l.indentId, itemId: l.itemId, makeId: l.makeId, qty: -n, reason: 'TO_STORE', user: req.user });
    await instruct(conn, [{ indentId: l.indentId, itemId: l.itemId, qty: n }], req.user);
    return `${fmtQ(n)} ${l.uom} ${l.name} for ${l.docNo} will come from the store.`;
  }, { readCommitted: true });
  res.json({ ok: true, message });
}));

/* ============================================================ checkout */
async function cmpOut(id) {
  const c = await one(`SELECT c.*, sp.name AS chosen_name FROM comparisons c LEFT JOIN suppliers sp ON sp.id = c.chosen_supplier_id WHERE c.id = ?`, [id]);
  if (!c) throw notFound('No such order request');
  const [items, sups, quotes, ev] = await Promise.all([
    many(`SELECT ci.id, ci.item_id, ci.make_id, ci.qty FROM comparison_items ci WHERE ci.comparison_id = ?`, [id]),
    many(`SELECT cs.* FROM comparison_suppliers cs WHERE cs.comparison_id = ? ORDER BY cs.id`, [id]),
    many(`SELECT q.* FROM comparison_quotes q JOIN comparison_suppliers cs ON cs.id = q.comparison_supplier_id WHERE cs.comparison_id = ?`, [id]),
    many(`SELECT e.note, u.name FROM approval_chain_events e JOIN approval_chains ac ON ac.id = e.chain_id LEFT JOIN users u ON u.id = e.user_id
           WHERE ac.doc_type = 'COMPARISON' AND ac.doc_id = ? AND e.action = 'RETURNED' ORDER BY e.id DESC LIMIT 1`, [id]),
  ]);
  const plan = typeof c.plan_json === 'string' ? JSON.parse(c.plan_json) : c.plan_json;
  const k = (it) => keyOf(c.branch_id, it.item_id, it.make_id);
  return {
    id: c.id, docNo: c.doc_no, branchId: c.branch_id, status: c.status === 'DRAFT' && plan ? 'RETURNED' : c.status, chosen: c.chosen_supplier_id,
    chosenName: c.chosen_name, reason: c.decided_note || '', plan, returnNote: ev[0]?.note || '', returnedBy: ev[0]?.name || '',
    items: items.map((it) => ({ key: k(it), itemId: it.item_id, makeId: it.make_id, qty: N(it.qty) })),
    sups: sups.map((s) => ({ supplierId: s.supplier_id, disc: N(s.discount_pct), freight: N(s.freight), freightGst: N(s.freight_gst), credit: N(s.credit_days), days: N(s.delivery_days) || 7,
      rates: Object.fromEntries(items.map((it) => [k(it), N(quotes.find((q) => q.comparison_item_id === it.id && q.comparison_supplier_id === s.id)?.rate) || null]).filter(([, v]) => v != null)) })),
  };
}

router.get('/checkout', validate(z.object({
  keys: z.string().max(4000).optional(),
  cmp: z.coerce.number().int().positive().optional(),
}), 'query'), wrap(async (req, res) => {
  const old = req.query.cmp ? await cmpOut(req.query.cmp) : null;
  const keys = old ? old.items.map((x) => x.key) : (req.query.keys || '').split(',').filter(Boolean);
  const branchId = old ? old.branchId : Number(keys[0]?.split(':')[0]) || null;
  if (keys.some((k) => Number(k.split(':')[0]) !== branchId)) throw badRequest('One order is one branch — order each branch on its own');
  const cart = await cartView(branchId);
  const groups = cart.groups.filter((g) => keys.includes(g.key));
  const meta = keys.length ? await many(
    `SELECT it.id, it.code, it.name, u.code AS uom, it.gst_rate FROM items it JOIN uoms u ON u.id = it.uom_id WHERE it.id IN (?)`,
    [[...new Set(keys.map((k) => Number(k.split(':')[1])))]]) : [];
  const makes = keys.length ? await many(`SELECT id, name FROM makes WHERE id IN (?)`, [[0, ...new Set(keys.map((k) => Number(k.split(':')[2])).filter(Boolean))]]) : [];
  const paid = await P.lastPaid(null, meta.map((m) => m.id));
  const items = keys.map((k) => {
    const [, itemId, makeId] = k.split(':').map(Number);
    const m = meta.find((x) => x.id === itemId) || {};
    const g = groups.find((x) => x.key === k);
    const o = old?.items.find((x) => x.key === k);
    return { key: k, itemId, makeId: makeId || null, code: m.code, name: m.name, uom: m.uom, make: makes.find((x) => x.id === makeId)?.name || null,
      qty: o ? o.qty : g ? g.avail : 0, last: paid.get(itemId)?.rate || 0, gst: old?.plan?.gst?.[k] ?? (N(m.gst_rate) || 18) };
  }).filter((x) => x.qty > 0.0005 || old);
  const serving = branchId ? await centralStoreOf(null, branchId) : null;
  const store = serving ? await one(`SELECT id, name, location FROM sites WHERE id = ?`, [serving.id]) : null;
  const siteIds = [...new Set(groups.flatMap((g) => g.parts.filter((p) => p.siteId).map((p) => p.siteId)))];
  const sites = siteIds.length ? await many(`SELECT s.id, s.name, s.location, u.name AS gm FROM sites s LEFT JOIN users u ON u.id = s.gm_user_id WHERE s.id IN (?)`, [siteIds]) : [];
  const suppliers = await many(`SELECT id, code, name, gstin, address, terms_days FROM suppliers WHERE status = 'ACTIVE' ORDER BY name`);
  // the terms the order will carry: as last written on this request, or the house defaults ({days}: the chosen supplier's credit)
  res.json({ old, branchId, items, groups, store, sites, terms: old?.plan?.terms || DEFAULT_TERMS, suppliers: suppliers.map((s) => ({ id: s.id, code: s.code, name: s.name, gstin: s.gstin,
    city: (s.address || '').split(',').map((x) => x.trim()).filter(Boolean).pop() || '', credit: N(s.terms_days) || 30 })) });
}));

/** The order's terms and conditions: numbered by their order, each a heading and its text. */
const TERMS = z.array(z.object({ title: z.string().trim().min(1, 'Give each term a heading').max(80), text: z.string().trim().min(1, 'Write each term').max(800) })).min(1, 'An order needs its terms and conditions').max(30);

const orderBody = z.object({
  cmpId: z.coerce.number().int().positive().optional(),
  items: z.array(z.object({ key: z.string().regex(/^\d+:\d+:\d+$/), qty: z.coerce.number().min(0) })).min(1).max(300),
  sups: z.array(z.object({
    supplierId: z.coerce.number().int().positive(),
    disc: z.coerce.number().min(0).max(100).default(0),
    freight: z.coerce.number().min(0).default(0),
    freightGst: z.coerce.number().min(0).max(99.99).default(0),
    credit: z.coerce.number().int().min(0).max(365).default(30),
    days: z.coerce.number().int().min(0).max(365).default(7),
    rates: z.record(z.coerce.number().min(0)).default({}),
  })).min(1).max(20),
  chosen: z.coerce.number().int().positive(),
  reason: z.string().trim().max(400).optional(),
  direct: z.record(z.boolean()).default({}),
  gst: z.record(z.coerce.number().min(0).max(28)).default({}),
  notes: z.string().trim().max(500).optional(),
  terms: TERMS.optional(),
});

const landed = (items, s) => {
  let basic = 0; let quoted = 0;
  for (const it of items) { const r = N(s.rates[it.key]); if (r > 0) { basic += r * it.qty; quoted += 1; } }
  const v = basic * (1 - N(s.disc) / 100) + N(s.freight);
  return { landed: Math.round(v * 100) / 100, quoted, complete: quoted === items.length };
};

/** Place the order: one purchase order per delivery address, each sent to be signed. The comparison is kept with it and needs no approval. */
router.post('/orders', validate(orderBody), wrap(async (req, res) => {
  mustBuy(req);
  const b = req.body;
  const items = b.items.filter((x) => x.qty > 0.0005).map((x) => ({ ...x, qty: r3(x.qty) }));
  if (!items.length) throw badRequest('Nothing to order — every quantity is 0');
  const branchId = Number(items[0].key.split(':')[0]);
  if (items.some((x) => Number(x.key.split(':')[0]) !== branchId)) throw badRequest('One order is one branch — order each branch on its own');
  const sups = b.sups.filter((s, i, a) => a.findIndex((y) => y.supplierId === s.supplierId) === i);
  const ch = sups.find((s) => s.supplierId === b.chosen);
  if (!ch) throw badRequest('Choose the supplier to order from');
  const names = new Map((await many(`SELECT id, name FROM suppliers WHERE id IN (?)`, [sups.map((s) => s.supplierId)])).map((s) => [s.id, s.name]));
  if (names.size !== sups.length) throw badRequest('One of those suppliers does not exist');
  if (!landed(items, ch).complete) throw badRequest(`${names.get(ch.supplierId)} has not quoted every item`);
  let best = null;
  for (const s of sups) { const l = landed(items, s); if (l.complete && (!best || l.landed < best.l)) best = { id: s.supplierId, l: l.landed }; }
  if (best && best.id !== ch.supplierId && !(b.reason || '').trim()) throw badRequest(`Say why ${names.get(ch.supplierId)} over ${names.get(best.id)}, which lands cheaper`);
  const out = await tx(async (conn) => {
    let c;
    if (b.cmpId) {
      c = await one(`SELECT * FROM comparisons WHERE id = ? FOR UPDATE`, [b.cmpId], conn);
      if (!c || c.status !== 'DRAFT' || !c.plan_json) throw conflict(`${c ? c.doc_no : 'This request'} cannot be changed now`);
      if (c.branch_id !== branchId) throw badRequest('That request is for another branch');
      await run(`DELETE FROM comparison_items WHERE comparison_id = ?`, [c.id], conn);
      await run(`DELETE FROM comparison_suppliers WHERE comparison_id = ?`, [c.id], conn);
      await run(`DELETE FROM comparison_indents WHERE comparison_id = ?`, [c.id], conn);
    } else {
      const docNo = await nextDocNo(conn, 'CMP');
      const r = await run(`INSERT INTO comparisons (doc_no, branch_id, title, created_by) VALUES (?, ?, ?, ?)`,
        [docNo, branchId, 'Order request', req.user?.id || null], conn);
      c = { id: r.insertId, doc_no: docNo, branch_id: branchId };
    }
    const ci = new Map();
    for (const it of items) {
      const [, itemId, makeId] = it.key.split(':').map(Number);
      const r = await run(`INSERT INTO comparison_items (comparison_id, item_id, make_id, qty) VALUES (?, ?, ?, ?)`, [c.id, itemId, makeId || null, it.qty], conn);
      ci.set(it.key, r.insertId);
    }
    for (const s of sups) {
      const r = await run(
        `INSERT INTO comparison_suppliers (comparison_id, supplier_id, discount_pct, freight, freight_gst, credit_days, delivery_days, delivery_destination, quote_date)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'STORE', CURDATE())`, [c.id, s.supplierId, s.disc, s.freight, s.freightGst, s.credit, s.days], conn);
      for (const it of items) {
        const v = N(s.rates[it.key]);
        if (v > 0) await run(`INSERT INTO comparison_quotes (comparison_item_id, comparison_supplier_id, rate) VALUES (?, ?, ?)`, [ci.get(it.key), r.insertId, v], conn);
      }
    }
    // which PRNs the order answers, from the cart
    const groups = await P.cartGroups(conn, { branchId });
    const prnIds = [...new Set(groups.filter((g) => ci.has(g.key)).flatMap((g) => g.parts.filter((p) => p.indentId).map((p) => p.indentId)))];
    for (const id of prnIds) await run(`INSERT IGNORE INTO comparison_indents (comparison_id, indent_id) VALUES (?, ?)`, [c.id, id], conn);
    const gst = {};
    for (const it of items) gst[it.key] = b.gst[it.key] != null ? N(b.gst[it.key]) : 18;
    const plan = { direct: Object.fromEntries(Object.entries(b.direct).filter(([, v]) => v)), gst, notes: b.notes || '', days: ch.days, terms: b.terms || termsFor(ch.credit) };
    await run(`UPDATE comparisons SET status = 'APPROVED', chosen_supplier_id = ?, decided_note = ?, decided_at = NOW(), plan_json = ? WHERE id = ?`,
      [ch.supplierId, (b.reason || '').trim() || null, JSON.stringify(plan), c.id], conn);
    // one Management sent back before comparisons stopped needing approval
    await run(`UPDATE approval_chains SET status = 'CLOSED' WHERE doc_type = 'COMPARISON' AND doc_id = ? AND status <> 'APPROVED'`, [c.id], conn);
    const placed = await P.placeOrders(conn, c.id, req.user);
    await log(conn, { entity: 'COMPARISON', entityId: c.id, docNo: c.doc_no, action: 'Ordered',
      detail: `${names.get(ch.supplierId)} · ${plural(items.length, 'item')} · ${placed.map((p) => p.docNo).join(', ')}`, user: req.user });
    return { id: c.id, docNo: c.doc_no, supplier: names.get(ch.supplierId), placed };
  });
  res.status(201).json({ ...out, message: `${out.placed.map((p) => p.docNo).join(' and ')} to ${out.supplier} sent for approval.` });
}));

/** A comparison approved before it carried a delivery plan: choose the delivery now and place the orders. */
router.post('/orders/:id/place', validate(z.object({
  direct: z.record(z.boolean()).default({}),
  gst: z.record(z.coerce.number().min(0).max(28)).default({}),
  freightGst: z.coerce.number().min(0).max(99.99).optional(),
  notes: z.string().trim().max(500).optional(),
  terms: TERMS.optional(),
})), wrap(async (req, res) => {
  mustBuy(req);
  const out = await tx(async (conn) => {
    const c = await one(`SELECT * FROM comparisons WHERE id = ? FOR UPDATE`, [req.params.id], conn);
    if (!c || c.status !== 'APPROVED') throw conflict('This comparison cannot be ordered now');
    const used = await one(`SELECT id FROM purchase_orders WHERE comparison_id = ? AND status <> 'CANCELLED'`, [c.id], conn);
    if (used) throw conflict('An order has already been placed from this comparison');
    const cs = await one(`SELECT delivery_days, credit_days FROM comparison_suppliers WHERE comparison_id = ? AND supplier_id = ?`, [c.id, c.chosen_supplier_id], conn);
    const plan = { direct: Object.fromEntries(Object.entries(req.body.direct).filter(([, v]) => v)), gst: req.body.gst, notes: req.body.notes || '', days: N(cs?.delivery_days) || 7,
      terms: req.body.terms || termsFor(cs?.credit_days) };
    await run(`UPDATE comparisons SET plan_json = ? WHERE id = ?`, [JSON.stringify(plan), c.id], conn);
    if (req.body.freightGst != null) await run(`UPDATE comparison_suppliers SET freight_gst = ? WHERE comparison_id = ? AND supplier_id = ?`, [req.body.freightGst, c.id, c.chosen_supplier_id], conn);
    const placed = await P.placeOrders(conn, c.id, req.user);
    await log(conn, { entity: 'COMPARISON', entityId: c.id, docNo: c.doc_no, action: 'Ordered', detail: placed.map((p) => p.docNo).join(', '), user: req.user });
    return placed;
  });
  res.json({ ok: true, placed: out, message: `${out.map((p) => p.docNo).join(' and ')} placed.` });
}));

router.post('/orders/:id/cancel', wrap(async (req, res) => {
  mustBuy(req);
  const c = await one(`SELECT * FROM comparisons WHERE id = ?`, [req.params.id]);
  if (!c || c.status !== 'DRAFT' || !c.plan_json) throw conflict('Only a request that was sent back can be cancelled');
  await tx(async (conn) => {
    await run(`UPDATE comparisons SET status = 'CANCELLED' WHERE id = ?`, [c.id], conn);
    await log(conn, { entity: 'COMPARISON', entityId: c.id, docNo: c.doc_no, action: 'Cancelled', user: req.user });
  });
  res.json({ ok: true, message: `${c.doc_no} cancelled. Its items are free in the cart again.` });
}));

/* ============================================================ orders */
const STAGE = {
  rates: ['Rates with Management', 'info'], back: ['Sent back', 'stopped'], toorder: ['Ready to place', 'attention'], draft: ['Draft · not sent', 'neutral'],
  order: ['Order waiting for signature', 'info'], placed: ['Placed · nothing delivered yet', 'info'], part: ['Partly delivered', 'attention'], done: ['Delivered', 'done'],
};
const GROUP = { rates: 'wait', order: 'wait', back: 'you', toorder: 'you', draft: 'you', placed: 'way', part: 'way', done: 'done' };

/** Every order: order requests still with the rates, and the orders placed from them (one per address). */
async function orderList({ branchId, siteIds, key } = {}) {
  const b = branchId;
  const [reqs, pos] = await Promise.all([
    P.openRequests(null, { branchId: b }),
    many(`SELECT v.*, po.comparison_id, po.created_by, po.notes, u.name AS by_name, c.doc_no AS cmp_no, c.plan_json, d.location AS deliver_to_location
            FROM v_po_status v JOIN purchase_orders po ON po.id = v.po_id LEFT JOIN users u ON u.id = po.created_by
            LEFT JOIN comparisons c ON c.id = po.comparison_id JOIN sites d ON d.id = v.deliver_to_id
           WHERE po.status <> 'CANCELLED' ${b ? 'AND po.branch_id = ?' : ''} ORDER BY po.po_date DESC, po.id DESC`, b ? [b] : []),
  ]);
  const lines = pos.length ? await many(`SELECT * FROM v_po_line_status WHERE po_id IN (?) ORDER BY item_name`, [pos.map((p) => p.po_id)]) : [];
  const out = [];
  for (const r of reqs) {
    if (r.status === 'APPROVED' && !r.plan && !r.items.length) continue;
    out.push({ key: `C${r.id}`, cmp: { id: r.id, docNo: r.docNo, status: r.status, plan: r.plan }, pos: [], supplier: r.supplier, date: r.on,
      stage: r.status === 'RETURNED' ? 'back' : r.status === 'APPROVED' ? 'toorder' : 'rates', items: r.items.map((x) => ({ itemId: x.itemId, code: x.code, name: x.name, uom: x.uom, qty: x.qty })) });
  }
  const byGroup = new Map();
  for (const p of pos) {
    const k = p.comparison_id ? `C${p.comparison_id}` : `P${p.po_id}`;
    if (!byGroup.has(k)) byGroup.set(k, []);
    byGroup.get(k).push(p);
  }
  const t = today();
  for (const [k, ps] of byGroup) {
    const mine = ps.map((p) => {
      const ls = lines.filter((l) => l.po_id === p.po_id).map((l) => ({ itemId: l.item_id, code: l.item_code, name: l.item_name, uom: l.uom, make: l.make_name,
        qty: N(l.ordered_qty), rcv: N(l.received_qty), rate: N(l.rate), gst: N(l.gst_rate), total: N(l.total) }));
      const o = ls.reduce((a, l) => a + l.qty * (l.rate || 1), 0); const rv = ls.reduce((a, l) => a + Math.min(l.rcv, l.qty) * (l.rate || 1), 0);
      return { id: p.po_id, docNo: p.doc_no, status: p.status, placeId: p.deliver_to_id, place: p.deliver_to_name, placeKind: p.deliver_to_type, location: p.deliver_to_location,
        date: iso(p.po_date), expected: iso(p.expected_date), value: N(p.po_value), freight: N(p.freight), freightGst: N(p.freight_gst), by: p.by_name, notes: p.notes, lines: ls,
        pct: o ? Math.round(rv / o * 100) : 0, full: ls.every((l) => l.rcv >= l.qty - 0.0005), none: ls.every((l) => l.rcv < 0.0005),
        late: p.status === 'APPROVED' && iso(p.expected_date) < t && !ls.every((l) => l.rcv >= l.qty - 0.0005) };
    });
    const st = mine.some((p) => p.status === 'RETURNED') ? 'back' : mine.some((p) => p.status === 'SUBMITTED') ? 'order' : mine.some((p) => p.status === 'DRAFT') ? 'draft'
      : mine.every((p) => p.full) ? 'done' : mine.every((p) => p.none) ? 'placed' : 'part';
    const items = new Map();
    for (const p of mine) for (const l of p.lines) { const e = items.get(l.itemId) || { itemId: l.itemId, code: l.code, name: l.name, uom: l.uom, qty: 0 }; e.qty = r3(e.qty + l.qty); items.set(l.itemId, e); }
    const first = ps[ps.length - 1];
    out.push({ key: k, cmp: first.comparison_id ? { id: first.comparison_id, docNo: first.cmp_no } : null, pos: mine, supplier: first.supplier_name, supplierId: first.supplier_id,
      date: iso(first.po_date), stage: st, items: [...items.values()] });
  }
  let list = out;
  if (siteIds) list = list.filter((o) => o.pos.length && o.pos.some((p) => siteIds.has(p.placeId)));
  if (key) list = list.filter((o) => o.key === key);
  for (const o of list) {
    o.group = GROUP[o.stage]; o.tag = STAGE[o.stage];
    o.value = o.pos.length ? o.pos.reduce((a, p) => a + p.value, 0) : 0;
    if (!o.pos.length && o.cmp) {
      const c = await one(`SELECT v.landed FROM comparisons c JOIN v_comparison_supplier v ON v.comparison_id = c.id AND v.supplier_id = c.chosen_supplier_id WHERE c.id = ?`, [o.cmp.id]);
      o.value = N(c?.landed);
    }
    // the steps: sent, rates approved, order approved, delivered
    const cmpTrail = o.cmp ? await chain.trail('COMPARISON', o.cmp.id) : null;
    const poTrails = await Promise.all(o.pos.map((p) => chain.trail('PO', p.id)));
    o.pos.forEach((p, i) => { p.approval = poTrails[i]; });
    const steps = [{ k: 'sent', l: 'Sent', at: o.date, st: 'done' }];
    if (o.cmp && cmpTrail) {
      const ok = cmpTrail.status === 'APPROVED';
      steps.push({ k: 'rates', l: 'Rates approved', at: ok ? iso(cmpTrail.events.filter((e) => e.action === 'APPROVED').pop()?.at) : '',
        st: ok ? 'done' : cmpTrail.status === 'RETURNED' ? 'bad' : 'now', who: cmpTrail.status === 'PENDING' ? cmpTrail.waitingOnNames.join(' or ') : cmpTrail.status === 'RETURNED' ? 'sent back' : '' });
      if (cmpTrail.status === 'RETURNED') o.returnNote = cmpTrail.events.filter((e) => e.action === 'RETURNED').pop()?.note || '';
      o.cmp.trail = cmpTrail;
    }
    const pend = o.pos.find((p) => p.status === 'SUBMITTED');
    const back = o.pos.find((p) => p.status === 'RETURNED');
    if (back) o.returnNote = back.approval?.events.filter((e) => e.action === 'RETURNED').pop()?.note || '';
    const allOk = o.pos.length && o.pos.every((p) => p.status === 'APPROVED');
    steps.push({ k: 'order', l: 'Order approved', at: allOk ? iso(o.pos.map((p) => p.approval?.events.filter((e) => e.action === 'APPROVED').pop()?.at).filter(Boolean).sort().pop()) : '',
      st: allOk ? 'done' : back ? 'bad' : pend ? 'now' : o.stage === 'toorder' ? 'now' : 'todo',
      who: pend ? (pend.approval?.waitingOnNames || []).join(' or ') : o.stage === 'toorder' ? 'you place it' : '' });
    const o2 = o.pos.reduce((a, p) => a + p.lines.reduce((x, l) => x + l.qty * (l.rate || 1), 0), 0);
    const r2 = o.pos.reduce((a, p) => a + p.lines.reduce((x, l) => x + Math.min(l.rcv, l.qty) * (l.rate || 1), 0), 0);
    o.pct = o2 ? Math.round(r2 / o2 * 100) : 0;
    const full = allOk && o.pos.every((p) => p.full);
    const expected = o.pos.map((p) => p.expected).filter(Boolean).sort()[0] || null;
    o.expected = expected;
    o.late = allOk && !full && expected && expected < t ? Math.round((new Date(t) - new Date(expected)) / 864e5) : 0;
    steps.push({ k: 'del', l: allOk && !full && o.pct > 0 ? `Delivered ${o.pct}%` : 'Delivered', at: '', st: full ? 'done' : allOk ? 'now' : 'todo',
      who: allOk && !full ? (o.late ? `${o.late} days late` : expected ? `due ${dm(expected)}` : '') : '' });
    o.steps = steps;
    o.who = o.stage === 'rates' ? `With ${cmpTrail?.waitingOnNames.join(' or ') || 'Management'} to approve the rates`
      : o.stage === 'order' ? `With ${(pend?.approval?.waitingOnNames || []).join(' or ') || 'nobody active'} to sign · level ${pend?.approval?.level} of ${pend?.approval?.levels}`
        : o.stage === 'back' ? `Sent back${o.returnNote ? `: ${o.returnNote}` : ''} · with Procurement`
          : o.stage === 'toorder' ? 'Procurement chooses delivery and places it'
            : o.stage === 'draft' ? 'Not sent yet'
              : full ? 'Delivered in full' : `${o.pct ? `With the supplier · ${o.pct}% delivered` : 'With the supplier · nothing delivered yet'}${o.late ? ` · ${o.late} days late` : expected ? ` · due ${dm(expected)}` : ''}`;
    o.to = o.pos.length ? o.pos.map((p) => p.place).join(' + ') : '';
  }
  return list;
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dm = (d) => { const x = iso(d); return x ? `${Number(x.slice(8, 10))} ${MON[Number(x.slice(5, 7)) - 1]}` : ''; };

/**
 * One order's story, oldest first: every signature on the rates and on the
 * order, every delivery, and what it is waiting for now. One person signing
 * both levels at once is told as one entry.
 */
function orderHistory(o, grns) {
  const out = [];
  const tell = (trail, what, sub) => {
    if (!trail) return;
    const ev = trail.events || [];
    ev.forEach((e, i) => {
      const prev = ev[i - 1];
      if (e.action === 'APPROVED' && prev && prev.action === 'APPROVED' && prev.by === e.by && e.level === prev.level + 1) {
        const last = out[out.length - 1]; last.title = `${what} approved`; last.sub = `${sub ? `${sub} · ` : ''}both levels, signed by one person`; last.at = e.at; return;
      }
      const final = e.action === 'APPROVED' && e.level >= trail.levels;
      out.push({ at: e.at, kind: e.action === 'SUBMITTED' ? 'sent' : e.action === 'RETURNED' ? 'back' : 'ok', by: e.by || '', note: e.note || '',
        title: e.action === 'SUBMITTED' ? `${what} sent for approval` : e.action === 'RETURNED' ? `${what} sent back` : final ? `${what} approved` : `${what} signed at level ${e.level} of ${trail.levels}`,
        sub: e.action === 'APPROVED' && final && trail.levels > 1 ? `${sub ? `${sub} · ` : ''}level ${e.level} of ${trail.levels}, the last signature` : sub || '' });
    });
  };
  if (o.cmp) tell(o.cmp.trail, 'Rates', o.cmp.docNo);
  for (const p of o.pos) tell(p.approval, o.pos.length > 1 ? `Order for ${p.place}` : 'Order', p.docNo);
  for (const g of grns) out.push({ at: g.created_at || g.receipt_date, kind: 'in', by: g.by_name || '', note: '', title: `Delivery received at ${g.place}`, sub: `${g.doc_no} · ${g.what}`, go: `/grns/${g.id}` });
  out.sort((a, b) => new Date(a.at) - new Date(b.at));
  const done = o.stage === 'done';
  out.push({ at: null, kind: done ? 'done' : 'next', by: '', note: '', title: done ? 'Delivered in full' : 'Now', sub: done ? '' : o.who });
  return out;
}

router.get('/orders', validate(branchQ, 'query'), wrap(async (req, res) => {
  const scope = req.user ? (await scopeOf(req.user)).siteIds : null;
  res.json(await orderList({ branchId: req.query.branchId, siteIds: scope }));
}));

router.get('/orders/:key', wrap(async (req, res) => {
  const [o] = await orderList({ key: req.params.key });
  if (!o) throw notFound('No such order');
  const grns = o.pos.length ? await many(
    `SELECT g.id, g.doc_no, g.receipt_date, g.created_at, g.po_id, g.received_at, s.name AS place, u.name AS by_name,
            GROUP_CONCAT(CONCAT(TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM FORMAT(gl.qty, 3))), ' ', un.code, ' ', it.name) SEPARATOR ', ') AS what
       FROM goods_receipts g JOIN sites s ON s.id = g.received_at LEFT JOIN users u ON u.id = g.received_by
       JOIN goods_receipt_lines gl ON gl.grn_id = g.id JOIN purchase_order_lines pol ON pol.id = gl.po_line_id
       JOIN items it ON it.id = pol.item_id JOIN uoms un ON un.id = it.uom_id
      WHERE g.po_id IN (?) AND g.status = 'CONFIRMED' GROUP BY g.id ORDER BY g.receipt_date, g.id`, [o.pos.map((p) => p.id)]) : [];
  const sup = o.supplierId || o.cmp ? await one(
    `SELECT sp.name, sp.gstin, sp.address, cs.credit_days, cs.delivery_days, cs.discount_pct
       FROM suppliers sp LEFT JOIN comparisons c ON c.id = ? LEFT JOIN comparison_suppliers cs ON cs.comparison_id = c.id AND cs.supplier_id = sp.id
      WHERE sp.id = COALESCE(?, c.chosen_supplier_id)`, [o.cmp?.id || 0, o.supplierId || null]) : null;
  // the PRNs this order supplies, with how much of each is on it and how far each PRN has got
  const prns = o.pos.length ? await many(
    `SELECT i.id, i.doc_no, s.name AS site, u.name AS by_name, i.indent_date, i.needed_by, SUM(pli.qty) AS on_order,
            vp.indented_qty, vp.at_site_qty, vp.stage
       FROM po_line_indents pli JOIN purchase_order_lines pl ON pl.id = pli.po_line_id
       JOIN indents i ON i.id = pli.indent_id JOIN sites s ON s.id = i.site_id LEFT JOIN users u ON u.id = i.raised_by
       LEFT JOIN v_indent_pipeline vp ON vp.indent_id = i.id
      WHERE pl.po_id IN (?) GROUP BY i.id ORDER BY i.needed_by IS NULL, i.needed_by, i.doc_no`, [o.pos.map((p) => p.id)]) : [];
  res.json({ ...o, supplierInfo: sup, prns: prns.map((x) => ({ id: x.id, docNo: x.doc_no, site: x.site, by: x.by_name, raised: iso(x.indent_date), need: iso(x.needed_by),
    onOrder: Number(x.on_order), asked: Number(x.indented_qty) || 0, atSite: Number(x.at_site_qty) || 0, stage: x.stage })),
    history: orderHistory(o, grns), grns: grns.map((g) => ({ id: g.id, docNo: g.doc_no, date: iso(g.receipt_date), poId: g.po_id, placeId: g.received_at, place: g.place, by: g.by_name, what: g.what })) });
}));

/**
 * The purchase order paper (28 Nov 2026): everything the PDF prints, for
 * one order — every location's purchase order from one request to one
 * supplier. The letterhead and Bill to are the branch's; Ship to is each
 * location's; the terms are the ones written on the order. Received and
 * pending are there for the status paper.
 */
router.get('/orders/:key/paper', wrap(async (req, res) => {
  if (req.user && !['Procurement', 'Management', 'General Manager', 'Accounts'].includes(req.user.department)) throw forbidden('A purchase order carries rates');
  const m = /^([CP])(\d+)$/.exec(req.params.key);
  if (!m) throw notFound('No such order');
  const pos = await many(
    `SELECT po.id, po.doc_no, po.status, po.po_date, po.expected_date, po.freight, po.freight_gst, po.notes, po.terms_json, po.branch_id, po.supplier_id, po.comparison_id,
            s.id AS place_id, s.name AS place, s.site_type, s.location, s.billing_address, c.doc_no AS cmp_no,
            COALESCE(hu.name, ku.name) AS contact, COALESCE(hu.phone, ku.phone) AS contact_phone
       FROM purchase_orders po JOIN sites s ON s.id = po.deliver_to_id LEFT JOIN comparisons c ON c.id = po.comparison_id
       LEFT JOIN users hu ON hu.id = s.head_user_id LEFT JOIN users ku ON ku.id = s.keeper_user_id
      WHERE ${m[1] === 'C' ? 'po.comparison_id = ?' : 'po.id = ?'} AND po.status <> 'CANCELLED'
      ORDER BY s.site_type = 'STORE', s.name, po.id`, [Number(m[2])]);
  if (!pos.length) throw notFound('This order has no purchase order yet — Procurement has not placed it');
  const f = pos[0];
  const [lines, sup, br, cs] = await Promise.all([
    many(`SELECT * FROM v_po_line_status WHERE po_id IN (?) ORDER BY po_line_id`, [pos.map((p) => p.id)]),
    one(`SELECT id, code, name, gstin, address, contact_name, contact_phone, email, terms_days FROM suppliers WHERE id = ?`, [f.supplier_id]),
    one(`SELECT id, code, name, gstin, address, contact_name, contact_phone, email FROM branches WHERE id = ?`, [f.branch_id]),
    f.comparison_id ? one(`SELECT discount_pct, credit_days, delivery_days FROM comparison_suppliers WHERE comparison_id = ? AND supplier_id = ?`, [f.comparison_id, f.supplier_id]) : null,
  ]);
  const line = (l) => ({ itemId: l.item_id, code: l.item_code, name: l.item_name, make: l.make_name || null, uom: l.uom, qty: r3(l.ordered_qty), rate: N(l.rate),
    gstRate: N(l.gst_rate), basic: N(l.basic), gst: N(l.gst_amt), total: N(l.total), received: r3(l.received_qty), pending: r3(l.pending_qty) });
  const terms = (typeof f.terms_json === 'string' ? JSON.parse(f.terms_json) : f.terms_json) || termsFor(cs?.credit_days || sup.terms_days);
  const places = pos.map((p) => ({ poId: p.id, docNo: p.doc_no, status: p.status, date: iso(p.po_date), due: iso(p.expected_date), freight: N(p.freight), freightGst: N(p.freight_gst),
    place: { id: p.place_id, name: p.place, store: p.site_type === 'STORE', address: p.billing_address || p.location || '', contact: p.contact, phone: p.contact_phone },
    lines: lines.filter((l) => l.po_id === p.id).map(line) }));
  // the whole order, item by item, across every location
  const sum = new Map();
  for (const p of places) for (const l of p.lines) {
    const k = `${l.itemId}|${l.make || ''}|${l.rate}|${l.gstRate}`;
    const x = sum.get(k) || { ...l, qty: 0, basic: 0, gst: 0, total: 0, received: 0, pending: 0, places: 0 };
    for (const f2 of ['qty', 'basic', 'gst', 'total', 'received', 'pending']) x[f2] = Math.round((x[f2] + l[f2]) * 1000) / 1000;
    x.places += 1; sum.set(k, x);
  }
  res.json({
    company: COMPANY,
    branch: br,
    supplier: { ...sup, address: sup.address || '' },
    order: { key: req.params.key, no: f.cmp_no || f.doc_no, cmpNo: f.cmp_no || null, docNos: pos.map((p) => p.doc_no), date: iso(pos.reduce((a, p) => (iso(p.po_date) < a ? iso(p.po_date) : a), iso(f.po_date))),
      approved: pos.every((p) => p.status === 'APPROVED'), discount: N(cs?.discount_pct), credit: N(cs?.credit_days) || N(sup.terms_days) || 30, notes: f.notes || '' },
    summary: [...sum.values()], places, terms,
  });
}));

/* ============================================================ suppliers */
/** Supplier performance: approved orders, value, and how often each delivered on time. */
router.get('/suppliers', wrap(async (req, res) => {
  const [sups, pos] = await Promise.all([
    many(`SELECT id, code, name, gstin, address, contact_name, contact_phone, terms_days, status FROM suppliers ORDER BY sort_key`),
    many(`SELECT v.po_id, v.supplier_id, v.po_value, v.expected_date, v.pending_qty,
                 (SELECT MAX(g.receipt_date) FROM goods_receipts g WHERE g.po_id = v.po_id AND g.status = 'CONFIRMED') AS last_in
            FROM v_po_status v JOIN purchase_orders po ON po.id = v.po_id WHERE v.status = 'APPROVED'`),
  ]);
  const t = today();
  res.json(sups.map((s) => {
    const ps = pos.filter((p) => p.supplier_id === s.id);
    const done = ps.filter((p) => N(p.pending_qty) <= 0.0005);
    const late = ps.filter((p) => (N(p.pending_qty) <= 0.0005 ? p.expected_date && iso(p.last_in) > iso(p.expected_date) : p.expected_date && iso(p.expected_date) < t));
    return { id: s.id, code: s.code, name: s.name, gstin: s.gstin, city: (s.address || '').split(',').map((x) => x.trim()).filter(Boolean).pop() || '',
      contact: s.contact_name, phone: s.contact_phone, terms: N(s.terms_days), status: s.status,
      n: ps.length, value: ps.reduce((a, p) => a + N(p.po_value), 0), late: late.length, open: ps.length - done.length,
      ontime: ps.length ? Math.round(((ps.length - late.length) / ps.length) * 100) : 0 };
  }));
}));

/* ============================================================ stock everywhere */
/**
 * Every store and site, every item, and what lies where right now; on
 * the road is what is on a challan not yet received. Quantities only.
 */
async function stockMap(branchId) {
  const [places, bal, road, items] = await Promise.all([
    many(`SELECT s.id, s.name, s.code, s.site_type, s.location, b.name AS branch FROM sites s JOIN branches b ON b.id = s.branch_id
           WHERE s.status = 'ACTIVE' ${branchId ? 'AND s.branch_id = ?' : ''} ORDER BY s.site_type = 'STORE' DESC, s.is_central DESC, s.name`, branchId ? [branchId] : []),
    many(`SELECT b.site_id, b.item_id, b.qty FROM v_stock_balance b JOIN sites s ON s.id = b.site_id
           WHERE b.qty > 0.0005 ${branchId ? 'AND s.branch_id = ?' : ''}`, branchId ? [branchId] : []),
    many(`SELECT dc.id, dc.doc_no, dc.status, dc.dc_date, dc.from_site_id, dc.to_site_id, fs.name AS from_name, ts.name AS to_name, l.item_id, SUM(l.in_transit_qty) AS q
            FROM v_dc_line_status l JOIN delivery_challans dc ON dc.id = l.dc_id JOIN sites fs ON fs.id = dc.from_site_id JOIN sites ts ON ts.id = dc.to_site_id
           WHERE dc.status IN ('DISPATCHED','PART_ACK') AND l.in_transit_qty > 0.0005 ${branchId ? 'AND dc.branch_id = ?' : ''}
           GROUP BY dc.id, l.item_id`, branchId ? [branchId] : []),
    many(`SELECT it.id, it.code, it.name, u.code AS uom, c.name AS category,
                 (SELECT mk.name FROM item_makes im JOIN makes mk ON mk.id = im.make_id WHERE im.item_id = it.id ORDER BY im.make_id LIMIT 1) AS make
            FROM items it JOIN uoms u ON u.id = it.uom_id LEFT JOIN item_categories c ON c.id = it.category_id
           WHERE it.status = 'ACTIVE' ORDER BY it.name`),
  ]);
  return { places, bal, road, items };
}

router.get('/stock', validate(branchQ, 'query'), wrap(async (req, res) => {
  const m = await stockMap(req.query.branchId);
  const rows = await storeRowsFor(req.query.branchId);
  const st = new Map(); for (const r of rows) if (!st.has(r.itemId) || r.st.k === 'short') st.set(r.itemId, r.st);
  const dcs = new Map(); for (const r of m.road) if (!dcs.has(r.id)) dcs.set(r.id, { id: r.id, docNo: r.doc_no, status: r.status, date: iso(r.dc_date), from: r.from_name, to: r.to_name });
  res.json({
    places: m.places.map((p) => ({ id: p.id, name: p.name, code: p.code, kind: p.site_type === 'STORE' ? 'store' : 'site', location: p.location, branch: p.branch })),
    road: [...dcs.values()],
    items: m.items.map((it) => {
      const at = m.bal.filter((b) => b.item_id === it.id).map((b) => ({ placeId: b.site_id, q: N(b.qty) }));
      const rd = m.road.filter((r) => r.item_id === it.id).reduce((a, r) => a + N(r.q), 0);
      return { itemId: it.id, code: it.code, name: it.name, uom: it.uom, cat: it.category, make: it.make, at, road: r3(rd), st: st.get(it.id) || { k: 'idle', label: 'No open PRN needs it', tone: 'neutral' } };
    }),
    cats: [...new Set(m.items.map((i) => i.category).filter(Boolean))].sort(),
  });
}));

router.get('/stock/:itemId', validate(branchQ, 'query'), wrap(async (req, res) => {
  const itemId = N(req.params.itemId);
  const it = await one(`SELECT it.id, it.code, it.name, u.code AS uom, c.name AS category,
      (SELECT mk.name FROM item_makes im JOIN makes mk ON mk.id = im.make_id WHERE im.item_id = it.id ORDER BY im.make_id LIMIT 1) AS make
      FROM items it JOIN uoms u ON u.id = it.uom_id LEFT JOIN item_categories c ON c.id = it.category_id WHERE it.id = ?`, [itemId]);
  if (!it) throw notFound('No such item');
  const m = await stockMap(req.query.branchId);
  const rows = (await storeRowsFor(req.query.branchId)).filter((r) => r.itemId === itemId);
  const row = rows.find((r) => r.st.k === 'short') || rows[0] || { on: 0, aside: 0, rev: 0, free: 0, need: 0, order: 0, st: { k: 'idle', label: 'No open PRN needs it', tone: 'neutral' } };
  const at = new Map(m.bal.filter((b) => b.item_id === itemId).map((b) => [b.site_id, N(b.qty)]));
  res.json({
    item: { id: it.id, code: it.code, name: it.name, uom: it.uom, cat: it.category, make: it.make },
    row: { on: row.on, aside: row.aside, rev: row.rev, free: row.free, need: row.need, order: row.order, st: row.st, storeId: row.storeId || null },
    places: m.places.map((p) => ({ id: p.id, name: p.name, kind: p.site_type === 'STORE' ? 'store' : 'site', location: p.location, q: at.get(p.id) || 0 })),
    road: m.road.filter((r) => r.item_id === itemId).map((r) => ({ id: r.id, docNo: r.doc_no, status: r.status, date: iso(r.dc_date), from: r.from_name, to: r.to_name, q: N(r.q) })),
  });
}));

module.exports = router;
module.exports.counts = counts;
module.exports.storeRowsFor = storeRowsFor;
