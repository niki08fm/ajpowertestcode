'use strict';
/**
 * Received against a line (28 Nov 2026).
 *
 * Material reaches a site as items: metres of cable, boxes, glands. The
 * client is billed by work-order line: light points, DB fixings. A line
 * takes several items for each unit of it (its BOQ components), and the
 * same item is used by many lines. This works out, for every line, how
 * many complete units the material at the site makes — what the bill
 * sheet shows as "Received", and so what can be billed.
 *
 * The order, all of it:
 *
 *   0. The pool. Every item at the site as the books have it: what came
 *      (suppliers, store challans, other sites) less what went out (to
 *      other sites, back to a store). Issues to work are not taken off:
 *      material used is still material received.
 *   1. What is billed comes first. Every raised RA bill keeps the
 *      material its quantity takes, so a billed quantity never moves.
 *      Billed past the material is named (aheadBy), never hidden.
 *   2. The best split. The rest of the pool is shared out so that the
 *      lines together make the most billing value, in complete sets
 *      only (a line counts a unit received when every item for it is
 *      there), and no line past what it indented. This is a linear
 *      programme (simplex below); lines counted in pieces are then
 *      rounded down to whole units and the room that frees is given
 *      back by value. On a tie the higher line wins, so the sheet
 *      does not jump about.
 *   3. Every item is allotted. What is left after the sets — material
 *      that cannot finish a set yet — goes to the line it brings
 *      closest to its next set ("waiting for 1 gland"), then top to
 *      bottom up to what each line indented, then to the first line
 *      that uses it. Nothing at the site is left against no line,
 *      unless no line uses that item at all (`beyond`).
 *   4. On the way: the same split with what is ordered or arranged but
 *      not yet at the site added to the pool, less what is received.
 *
 * It is worked out afresh every time it is read; nothing is stored. A
 * new delivery may move unbilled material to a line where it is worth
 * more — the billed quantities never move.
 */
const { many, one } = require('../config/db');
const { books } = require('./siteBooks');

const N = (v) => Number(v) || 0;
const r3 = (n) => Math.round(N(n) * 1000) / 1000;
const E = 1e-9;

/** Units counted in whole pieces; anything else (metres, litres, kg) may be fractional. */
const WHOLE = /^(no|nos|no's|no\.|number|numbers|set|sets|pkt|pkts|packet|roll|rolls|each|ea|pc|pcs|piece|pieces|point|points|pt|pts|lot|job|unit|units)$/i;
const isWhole = (uom) => WHOLE.test(String(uom || '').trim());

/* ------------------------------------------------------------------ the maths */

/** max c·x subject to A·x <= b, x >= 0, b >= 0. Dense tableau, Bland's rule (no cycling). */
function simplexMax(c, A, b) {
  const m = A.length; const n = c.length; const W = n + m + 1;
  const T = A.map((row, r) => { const t = new Float64Array(W); t.set(row); t[n + r] = 1; t[W - 1] = b[r]; return t; });
  const z = new Float64Array(W); for (let j = 0; j < n; j += 1) z[j] = -c[j];
  const basis = Array.from({ length: m }, (_, r) => n + r);
  for (let it = 0; it < 200000; it += 1) {
    let e = -1; for (let j = 0; j < n + m; j += 1) if (z[j] < -1e-9) { e = j; break; }
    if (e < 0) break;
    let lr = -1; let best = Infinity;
    for (let r = 0; r < m; r += 1) {
      if (T[r][e] > 1e-9) {
        const t = T[r][W - 1] / T[r][e];
        if (t < best - 1e-12 || (Math.abs(t - best) <= 1e-12 && basis[r] < basis[lr])) { best = t; lr = r; }
      }
    }
    if (lr < 0) break;   // cannot happen: every variable is bounded by its own row
    const pr = T[lr]; const pv = pr[e];
    for (let j = 0; j < W; j += 1) pr[j] /= pv;
    for (let r = 0; r < m; r += 1) {
      if (r !== lr) { const f = T[r][e]; if (Math.abs(f) > 1e-12) for (let j = 0; j < W; j += 1) T[r][j] -= f * pr[j]; }
    }
    const f = z[e]; if (Math.abs(f) > 1e-12) for (let j = 0; j < W; j += 1) z[j] -= f * pr[j];
    basis[lr] = e;
  }
  const x = new Array(n).fill(0);
  basis.forEach((v, r) => { if (v < n) x[v] = Math.max(T[r][W - 1], 0); });
  return x;
}

/** How many sets of a line the pool makes. */
const setsIn = (l, pool) => {
  let n = Infinity;
  for (const [i, q] of l.comp) n = Math.min(n, (pool.get(i) || 0) / q);
  return n === Infinity ? 0 : Math.max(n, 0);
};
const down = (l, v) => (l.whole ? Math.floor(v + 1e-7) : Math.floor(v * 1000 + 1e-6) / 1000);
const take = (l, n, pool) => { for (const [i, q] of l.comp) pool.set(i, (pool.get(i) || 0) - n * q); };

/**
 * The best split of a pool between lines, in complete sets.
 * lines: [{ key, weight, need, whole, comp: [[itemId, qtyPerUnit]] }] in sheet order.
 * Returns Map key -> sets, and takes them out of `pool`.
 */
function bestSplit(lines, pool) {
  const open = lines.filter((l) => l.need > E && l.comp.length);
  const got = new Map(lines.map((l) => [l.key, 0]));
  if (!open.length) return got;
  const items = [...new Set(open.flatMap((l) => l.comp.map(([i]) => i)))];
  const col = new Map(open.map((l, k) => [l, k]));
  // value per set; a hair more for lines higher up, so equal choices keep the sheet's order
  const c = open.map((l, k) => Math.max(l.weight, 0.01) * (1 + 1e-6 * (open.length - k)));
  const A = []; const b = [];
  for (const i of items) {
    const row = new Array(open.length).fill(0);
    for (const l of open) { const q = l.comp.find(([x]) => x === i); if (q) row[col.get(l)] = q[1]; }
    A.push(row); b.push(Math.max(pool.get(i) || 0, 0));
  }
  open.forEach((l, k) => { const row = new Array(open.length).fill(0); row[k] = 1; A.push(row); b.push(l.need); });
  const x = simplexMax(c, A, b);
  open.forEach((l, k) => {
    const n = Math.min(down(l, x[k]), down(l, setsIn(l, pool)));
    if (n > E) { got.set(l.key, n); take(l, n, pool); }
  });
  // rounding whole lines down frees room: give it back, most valuable first, then top to bottom
  for (let again = true; again;) {
    again = false;
    for (const l of [...open].sort((p, q) => q.weight - p.weight)) {
      const n = down(l, Math.min(l.need - got.get(l.key), setsIn(l, pool)));
      if (n > E) { got.set(l.key, got.get(l.key) + n); take(l, n, pool); again = true; }
    }
  }
  return got;
}

/**
 * The whole fill for one site, from plain numbers (no database), so it
 * can be tested on its own.
 *
 * lines: [{ key, weight, indented, billed, whole, comp: [[itemId, qtyPerUnit]] }] in sheet order
 * pool:  Map itemId -> qty at the site
 * onWay: Map itemId -> qty ordered or arranged, not yet at the site
 */
function fill(lines, pool0, onWay0 = new Map()) {
  const pool = new Map(pool0);
  const out = new Map(lines.map((l) => [l.key, { backed: 0, aheadBy: 0, sets: 0, onWay: 0, allot: new Map(), waiting: [] }]));

  // 1. billed first: each line keeps what its raised bills take
  for (const l of lines) {
    if (!l.comp.length || l.billed <= E) continue;
    const o = out.get(l.key);
    const n = Math.min(l.billed, setsIn(l, pool));
    o.backed = r3(n); o.aheadBy = r3(l.billed - n);
    take(l, n, pool);
  }

  // 2. the best split of what is left, up to what each line indented
  const need = (l) => Math.max(l.indented - Math.max(l.billed, out.get(l.key).backed), 0);
  const asked = lines.map((l) => ({ ...l, need: need(l) }));
  const before = new Map(pool);
  const got = bestSplit(asked, pool);
  for (const l of lines) {
    const o = out.get(l.key);
    o.sets = r3(got.get(l.key) || 0);
    for (const [i, q] of l.comp) o.allot.set(i, (o.backed + o.sets) * q);
  }

  // 3. every item allotted: what cannot finish a set yet
  const usesOf = new Map();
  for (const l of lines) for (const [i] of l.comp) { if (!usesOf.has(i)) usesOf.set(i, []); usesOf.get(i).push(l); }
  const room = (l, i, q) => Math.max(need(l) - out.get(l.key).sets, 0) * q - ((out.get(l.key).allot.get(i) || 0) - (out.get(l.key).backed + out.get(l.key).sets) * q);
  // closeness: of the items a line's next set takes, how many the leftovers could cover in full
  const close = (l) => {
    if (need(l) - out.get(l.key).sets <= E) return -1;
    let have = 0;
    for (const [i, q] of l.comp) if ((pool.get(i) || 0) >= q - E) have += 1;
    return have / l.comp.length;
  };
  const order = lines.map((l, k) => ({ l, k, s: close(l) })).filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.k - b.k).map((x) => x.l);
  const park = (l, i, q, cap) => {
    const left = pool.get(i) || 0; const t = Math.min(left, cap);
    if (t > E) { const o = out.get(l.key); o.allot.set(i, (o.allot.get(i) || 0) + t); pool.set(i, left - t); }
  };
  for (const l of order) for (const [i, q] of l.comp) park(l, i, q, room(l, i, q));          // best fit
  for (const l of lines) for (const [i, q] of l.comp) park(l, i, q, room(l, i, q));          // then top to bottom
  const beyond = [];
  for (const [i, left] of pool) {                                                             // then the first line that uses it
    if (left <= E) continue;
    const first = (usesOf.get(i) || [])[0];
    if (first) { const o = out.get(first.key); o.allot.set(i, (o.allot.get(i) || 0) + left); pool.set(i, 0); }
    else beyond.push({ itemId: i, qty: r3(left) });
  }
  // what each part-filled line waits for, to finish its next set
  for (const l of lines) {
    const o = out.get(l.key);
    const done = o.backed + o.sets;
    const extra = l.comp.map(([i, q]) => [i, q, (o.allot.get(i) || 0) - done * q]);
    if (!extra.some(([, , x]) => x > E) || need(l) - o.sets <= E) continue;
    o.waiting = extra.filter(([, q, x]) => x < q - E).map(([i, q, x]) => ({ itemId: i, qty: r3(q - Math.max(x, 0)) }));
  }

  // 4. on the way: the split again with what is coming, less what is here
  if ([...onWay0.values()].some((v) => v > E)) {
    const more = new Map(before);
    for (const [i, v] of onWay0) more.set(i, (more.get(i) || 0) + v);
    const later = bestSplit(asked, more);
    for (const l of lines) { const o = out.get(l.key); o.onWay = r3(Math.max((later.get(l.key) || 0) - o.sets, 0)); }
  }
  for (const o of out.values()) for (const [i, v] of o.allot) o.allot.set(i, r3(v));
  return { lines: out, beyond };
}

/* ------------------------------------------------------------------ one site, from the database */

/**
 * The line fill for a site's work order, ready for the bill sheet.
 * Returns Map woLineId -> { received, backed, aheadBy, onWay, noMaterial,
 * items: [{ itemId, code, name, uom, perUnit, indented, allotted, inSets, waiting }] },
 * and `beyond` (items at the site that no line uses).
 */
async function forSite(siteId, conn) {
  const wo = await one(`SELECT id FROM work_orders WHERE site_id = ?`, [siteId], conn);
  if (!wo) return null;
  const [wl, comps, billed, bk, way] = await Promise.all([
    many(`SELECT wo_line_id, sno, uom, rate, indented_qty FROM v_billing_line WHERE work_order_id = ? ORDER BY sno`, [wo.id], conn),
    many(`SELECT s.wo_line_id, s.item_id, s.item_code, s.item_name, s.uom,
                 SUM(s.item_qty) AS per_unit, SUM(s.approved_qty) AS indented
            FROM v_boq_line_status s
           WHERE s.site_id = ? AND s.item_qty > 0
           GROUP BY s.wo_line_id, s.item_id, s.item_code, s.item_name, s.uom`, [siteId], conn),
    many(`SELECT bl.wo_line_id, SUM(bl.qty) AS qty FROM bills b JOIN bill_lines bl ON bl.bill_id = b.id
           WHERE b.site_id = ? AND b.status = 'RAISED' GROUP BY bl.wo_line_id`, [siteId], conn),
    books(siteId, conn),
    many(`SELECT f.item_id, SUM(GREATEST(f.indented_qty - f.to_decide_qty - f.at_site_qty, 0)) AS q
            FROM v_indent_item_flow f JOIN indents i ON i.id = f.indent_id
           WHERE i.site_id = ? AND i.status = 'APPROVED' GROUP BY f.item_id`, [siteId], conn),
  ]);
  const byLine = new Map();
  for (const c of comps) {
    const k = Number(c.wo_line_id);
    if (!byLine.has(k)) byLine.set(k, []);
    byLine.get(k).push(c);
  }
  const billedOf = new Map(billed.map((b) => [Number(b.wo_line_id), N(b.qty)]));
  // lines in the sheet's order: 1, 2, 2a, 10 — as people number them
  const ordered = [...wl].sort((a, b) => String(a.sno).localeCompare(String(b.sno), undefined, { numeric: true }));
  const lines = ordered.map((l) => ({
    key: Number(l.wo_line_id), weight: N(l.rate), indented: N(l.indented_qty), billed: billedOf.get(Number(l.wo_line_id)) || 0,
    whole: isWhole(l.uom), comp: (byLine.get(Number(l.wo_line_id)) || []).map((c) => [Number(c.item_id), N(c.per_unit)]),
  }));
  const pool = new Map(bk.map((x) => [x.itemId, r3(x.received + x.fromSites - x.toSites - x.toStore)]));
  const onWay = new Map(way.map((w) => [Number(w.item_id), N(w.q)]));
  const f = fill(lines, pool, onWay);

  const names = new Map(comps.map((c) => [Number(c.item_id), { code: c.item_code, name: c.item_name, uom: c.uom }]));
  const res = new Map();
  for (const l of lines) {
    const o = f.lines.get(l.key);
    const received = l.comp.length ? r3(o.backed + o.sets) : null;
    res.set(l.key, {
      received, backed: o.backed, aheadBy: o.aheadBy, onWay: l.comp.length ? o.onWay : null, noMaterial: !l.comp.length,
      waiting: o.waiting.map((w) => ({ ...w, ...names.get(w.itemId) })),
      items: (byLine.get(l.key) || []).map((c) => {
        const i = Number(c.item_id); const q = N(c.per_unit);
        return { itemId: i, code: c.item_code, name: c.item_name, uom: c.uom, perUnit: r3(q), indented: r3(c.indented),
          allotted: r3(o.allot.get(i) || 0), inSets: r3((o.backed + o.sets) * q),
          waiting: r3(o.waiting.find((w) => w.itemId === i)?.qty || 0) };
      }),
    });
  }
  let beyond = [];
  if (f.beyond.length) {
    const it = await many(`SELECT i.id, i.code, i.name, u.code AS uom FROM items i LEFT JOIN uoms u ON u.id = i.uom_id WHERE i.id IN (?)`, [f.beyond.map((b) => b.itemId)], conn);
    beyond = f.beyond.map((b) => ({ ...b, ...(it.find((x) => Number(x.id) === b.itemId) || {}) }));
  }
  return { lines: res, beyond };
}

module.exports = { fill, bestSplit, forSite, isWhole, simplexMax };
