'use strict';
const router = require('express').Router();
const { z } = require('zod');
const { many, one, run, tx } = require('../config/db');
const { validate, wrap } = require('../middleware/validate');
const { badRequest, conflict, forbidden, notFound } = require('../lib/errors');
const { nextDocNo } = require('../lib/docNo');
const { log } = require('../lib/audit');

/**
 * Site reconciliation and stock audit (REC) — see migration 046.
 *
 * Billing raises one for a site with a raised RA bill. Every item that
 * moved at the site is listed with the books (received, from and to
 * other sites, back to the store, used as per billing) and is counted at
 * the site against what should be there by the books:
 *
 *   should be at site = received + from other sites − to other sites
 *                       − back to the store − used as per billing
 *
 * Two checks on every item, so nothing hides behind a consumption entry:
 *   books − system  = consumed over the bill (issued more than billing used)
 *   system − counted = missing outright (not on the shelf, not recorded)
 * An item is clean only when books, system and count all agree. Anything
 * else, with its reason, goes to the PM (unless the PM counted it), the GM and
 * Management, who sign item by item: accept, and it goes on (Management's
 * acceptance writes it off: the site stock is brought to the count);
 * send back, and the site counts it again.
 */

const N = (v) => Number(v) || 0;
const r3 = (v) => Math.round(N(v) * 1000) / 1000;
const iso = (d) => (d ? (d instanceof Date ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : String(d).slice(0, 10)) : null);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const SITE_ROLES = ['Site', 'Project Manager'];
const MONEY = ['Billing', 'General Manager', 'Management', 'Procurement'];
const NEXT = { PM: 'GM', GM: 'MGMT', MGMT: 'DONE' };
const REASONS = ['DAMAGED', 'MISSING', 'USED_NOT_BILLED', 'OVER_ISSUED', 'WRONG_ENTRY', 'EXCESS', 'OTHER'];
/** What should be at the site by a line's books, in SQL and in JS. */
const SHOULD_SQL = '(l.received + l.from_sites - l.to_sites - l.to_store - l.billed_use)';
const E = 0.0005;
const EXPLAIN = 15;   // an over-consumption needs a written explanation at least this long
const clean = (counted, should, system) => Math.abs(counted - should) < E && Math.abs(counted - system) < E;
const shouldOf = (l) => r3(N(l.received) + N(l.from_sites) - N(l.to_sites) - N(l.to_store) - N(l.billed_use));

/** The books for every item at a site, now: what came, what went, what billing says was used, what the system holds. */
async function books(siteId, conn) {
  const mv = await many(
    `SELECT m.item_id,
            SUM(CASE WHEN m.kind = 'GRN' THEN m.qty
                     WHEN m.kind = 'DC_IN' AND fs.site_type = 'STORE' THEN m.qty ELSE 0 END) AS received,
            SUM(CASE WHEN m.kind = 'DC_IN' AND fs.site_type = 'SITE' THEN m.qty ELSE 0 END)   AS from_sites,
            SUM(CASE WHEN m.kind = 'DC_OUT' AND ts.site_type = 'SITE' THEN -m.qty ELSE 0 END) AS to_sites,
            SUM(CASE WHEN m.kind = 'DC_OUT' AND ts.site_type = 'STORE' THEN -m.qty ELSE 0 END) AS to_store,
            SUM(m.qty) AS system_qty
       FROM stock_movements m
       LEFT JOIN delivery_challans dc ON m.ref_type = 'DC' AND dc.id = m.ref_id
       LEFT JOIN sites fs ON fs.id = dc.from_site_id
       LEFT JOIN sites ts ON ts.id = dc.to_site_id
      WHERE m.site_id = ?
      GROUP BY m.item_id`, [siteId], conn);
  // used as per billing: every raised bill's quantity times what one unit of that work takes, from the BOQ
  const used = await many(
    `SELECT bol.item_id, SUM(bil.qty * bol.item_qty) AS used
       FROM bills b
       JOIN bill_lines bil   ON bil.bill_id = b.id
       JOIN boqs bq          ON bq.site_id = b.site_id AND bq.work_order_id = b.work_order_id
       JOIN boq_wo_lines bwl ON bwl.boq_id = bq.id AND bwl.wo_line_id = bil.wo_line_id
       JOIN boq_lines bol    ON bol.boq_wo_line_id = bwl.id
      WHERE b.site_id = ? AND b.status = 'RAISED'
      GROUP BY bol.item_id`, [siteId], conn);
  const by = new Map();
  for (const m of mv) by.set(Number(m.item_id), { itemId: Number(m.item_id), received: N(m.received), fromSites: N(m.from_sites), toSites: N(m.to_sites), toStore: N(m.to_store), billedUse: 0, system: N(m.system_qty) });
  for (const u of used) {
    const k = Number(u.item_id);
    const x = by.get(k) || { itemId: k, received: 0, fromSites: 0, toSites: 0, toStore: 0, billedUse: 0, system: 0 };
    x.billedUse = r3(u.used);
    by.set(k, x);
  }
  return [...by.values()].filter((x) => x.received || x.fromSites || x.toSites || x.toStore || x.billedUse || Math.abs(x.system) > 0.0005);
}

async function siteBalance(siteId, itemId, conn) {
  return N((await one(`SELECT COALESCE(SUM(qty), 0) AS q FROM stock_movements WHERE site_id = ? AND item_id = ?`, [siteId, itemId], conn)).q);
}

const sees = (req) => !req.user || MONEY.includes(req.user.department);
const inScope = (req, siteId) => !req.access?.siteIds || req.access.siteIds.has(Number(siteId));

/** Who may sign the items at a stage. A Management person signs at the GM's stage too, both levels in one. */
function canAct(user, site, stage) {
  if (!user) return true;   // the test suites
  if (stage === 'PM') return Number(site.pm_user_id) === Number(user.id);
  if (stage === 'GM') return Number(site.gm_user_id) === Number(user.id) || user.department === 'Management';
  if (stage === 'MGMT') return user.department === 'Management';
  return false;
}

function shapeLine(l, money) {
  const brought = r3(N(l.received) + N(l.from_sites) - N(l.to_sites) - N(l.to_store));
  const should = r3(brought - N(l.billed_use));
  const counted = l.counted_qty == null ? null : N(l.counted_qty);
  const diff = counted == null ? null : r3(counted - should);   // the count against the books
  const rate = l.rate != null ? N(l.rate) : N(l.latest_rate);
  return {
    id: l.id, item: { id: l.item_id, code: l.item_code, name: l.item_name }, uom: l.uom,
    received: N(l.received), fromSites: N(l.from_sites), toSites: N(l.to_sites), toStore: N(l.to_store),
    brought, billedUse: N(l.billed_use), shouldBe: should, system: N(l.system_qty),
    booksAgree: Math.abs(should - N(l.system_qty)) < 0.0005,
    counted, diff,
    overUse: r3(should - N(l.system_qty)),                              // issued more than billing used (+), or less (−)
    missing: counted == null ? null : r3(N(l.system_qty) - counted),   // short of the system (+), or more found (−)
    reason: l.reason, reasonNote: l.reason_note, countedBy: l.counted_by_name || null,
    stage: l.stage, round: N(l.round), backNote: l.back_note,
    adjusted: l.adjusted_qty == null ? null : N(l.adjusted_qty),
    ...(money ? { rate, value: diff == null || !rate ? null : Math.round(diff * rate * 100) / 100 } : {}),
  };
}

async function load(id, req) {
  const r = await one(
    `SELECT r.*, s.name AS site_name, s.code AS site_code, s.pm_user_id, s.gm_user_id,
            b.doc_no AS bill_no, b.bill_date, ru.name AS raised_by_name
       FROM site_recons r JOIN sites s ON s.id = r.site_id JOIN bills b ON b.id = r.bill_id
       LEFT JOIN users ru ON ru.id = r.raised_by WHERE r.id = ?`, [id]);
  if (!r) throw notFound('No such reconciliation');
  if (req && SITE_ROLES.includes(req.user?.department) && !inScope(req, r.site_id)) throw forbidden('That site is not one of yours');
  return r;
}

async function full(id, req) {
  const r = await load(id, req);
  const [ls, ev, users] = await Promise.all([
    many(`SELECT l.*, it.code AS item_code, it.name AS item_name, u.code AS uom, cu.name AS counted_by_name, b.latest_rate
            FROM site_recon_lines l JOIN items it ON it.id = l.item_id JOIN uoms u ON u.id = l.uom_id
            LEFT JOIN users cu ON cu.id = l.counted_by
            LEFT JOIN v_stock_balance b ON b.site_id = ? AND b.item_id = l.item_id
           WHERE l.recon_id = ? ORDER BY it.name`, [r.site_id, id]),
    many(`SELECT e.*, u.name AS by_name FROM site_recon_events e LEFT JOIN users u ON u.id = e.user_id WHERE e.recon_id = ? ORDER BY e.id`, [id]),
    many(`SELECT id, name FROM users WHERE id IN (?, ?)`, [r.pm_user_id || 0, r.gm_user_id || 0]),
  ]);
  const money = sees(req);
  const lines = ls.map((l) => shapeLine(l, money));
  const at = (s) => lines.filter((l) => l.stage === s).length;
  const me = req?.user;
  const site = { pm_user_id: r.pm_user_id, gm_user_id: r.gm_user_id };
  return {
    id: r.id, docNo: r.doc_no, status: r.status, dueOn: iso(r.due_on), note: r.note,
    site: { id: r.site_id, name: r.site_name, code: r.site_code },
    bill: { id: r.bill_id, docNo: r.bill_no, date: iso(r.bill_date) },
    raisedBy: r.raised_by_name, raisedOn: iso(r.created_at), closedAt: r.closed_at,
    pm: users.find((u) => Number(u.id) === Number(r.pm_user_id))?.name || null,
    gm: users.find((u) => Number(u.id) === Number(r.gm_user_id))?.name || null,
    counts: { count: at('COUNT'), pm: at('PM'), gm: at('GM'), mgmt: at('MGMT'), done: at('DONE'), items: lines.length,
      differences: lines.filter((l) => l.counted != null && !clean(l.counted, l.shouldBe, l.system)).length },
    round: lines.reduce((m, l) => Math.max(m, l.round), 1),
    money,
    // what this login may do now
    can: {
      count: r.status === 'OPEN' && at('COUNT') > 0 && (!me || (SITE_ROLES.includes(me.department) && inScope(req, r.site_id))),
      decide: r.status === 'OPEN' ? ['PM', 'GM', 'MGMT'].filter((s) => at(s) > 0 && canAct(me, site, s)) : [],
      cancel: r.status === 'OPEN' && (!me || me.department === 'Billing') && !lines.some((l) => l.adjusted != null),
    },
    lines,
    events: ev.map((e) => ({ action: e.action, stage: e.stage, round: e.round, items: e.items, by: e.by_name, note: e.note, at: e.created_at })),
  };
}

/* ------------------------------------------------------------- lists */
router.get('/',
  validate(z.object({ siteId: z.coerce.number().int().positive().optional(), branchId: z.coerce.number().int().positive().optional(),
    show: z.enum(['OPEN', 'ALL']).default('ALL') }), 'query'),
  wrap(async (req, res) => {
    const w = ['1 = 1']; const p = [];
    if (req.query.siteId) { w.push('r.site_id = ?'); p.push(req.query.siteId); }
    if (req.query.branchId) { w.push('r.branch_id = ?'); p.push(req.query.branchId); }
    if (req.query.show === 'OPEN') w.push(`r.status = 'OPEN'`);
    const rows = await many(
      `SELECT r.id, r.doc_no, r.status, r.due_on, r.created_at, r.site_id, s.name AS site_name, b.doc_no AS bill_no, ru.name AS raised_by_name,
              COUNT(l.id) AS items,
              SUM(l.stage = 'COUNT') AS at_count, SUM(l.stage = 'PM') AS at_pm, SUM(l.stage = 'GM') AS at_gm,
              SUM(l.stage = 'MGMT') AS at_mgmt, SUM(l.stage = 'DONE') AS done,
              SUM(l.counted_qty IS NOT NULL AND (ABS(l.counted_qty - ${SHOULD_SQL}) > 0.0005 OR ABS(l.counted_qty - l.system_qty) > 0.0005)) AS differences,
              MAX(l.round) AS round
         FROM site_recons r JOIN sites s ON s.id = r.site_id JOIN bills b ON b.id = r.bill_id
         LEFT JOIN users ru ON ru.id = r.raised_by LEFT JOIN site_recon_lines l ON l.recon_id = r.id
        WHERE ${w.join(' AND ')} GROUP BY r.id ORDER BY r.status = 'OPEN' DESC, r.created_at DESC`, p);
    const mine = SITE_ROLES.includes(req.user?.department) ? rows.filter((x) => inScope(req, x.site_id)) : rows;
    res.json({ rows: mine.map((x) => ({
      id: x.id, docNo: x.doc_no, status: x.status, dueOn: iso(x.due_on), raisedOn: iso(x.created_at), raisedBy: x.raised_by_name,
      site: { id: x.site_id, name: x.site_name }, bill: x.bill_no, items: N(x.items), round: N(x.round) || 1, differences: N(x.differences),
      counts: { count: N(x.at_count), pm: N(x.at_pm), gm: N(x.at_gm), mgmt: N(x.at_mgmt), done: N(x.done) },
    })) });
  }));

/** Before Billing raises one: the sites with a raised bill, and the books for one of them. */
router.get('/preview',
  validate(z.object({ siteId: z.coerce.number().int().positive().optional() }), 'query'),
  wrap(async (req, res) => {
    const sites = await many(
      `SELECT s.id, s.name, s.code, MAX(b.bill_date) AS last_bill,
              (SELECT id FROM site_recons r WHERE r.site_id = s.id AND r.status = 'OPEN' LIMIT 1) AS open_id
         FROM sites s JOIN bills b ON b.site_id = s.id AND b.status = 'RAISED'
        WHERE s.site_type = 'SITE' GROUP BY s.id ORDER BY s.name`);
    const out = { sites: sites.map((s) => ({ id: s.id, name: s.name, code: s.code, lastBill: iso(s.last_bill), openId: s.open_id || null })) };
    if (req.query.siteId) {
      const bill = await one(`SELECT id, doc_no, bill_date FROM bills WHERE site_id = ? AND status = 'RAISED' ORDER BY bill_date DESC, id DESC LIMIT 1`, [req.query.siteId]);
      const bk = await books(req.query.siteId);
      const items = bk.length ? await many(`SELECT it.id, it.code, it.name, u.code AS uom FROM items it JOIN uoms u ON u.id = it.uom_id WHERE it.id IN (?)`, [bk.map((x) => x.itemId)]) : [];
      const byId = new Map(items.map((i) => [Number(i.id), i]));
      out.bill = bill ? { id: bill.id, docNo: bill.doc_no, date: iso(bill.bill_date) } : null;
      out.lines = bk.map((x) => {
        const i = byId.get(x.itemId);
        const brought = r3(x.received + x.fromSites - x.toSites - x.toStore);
        const should = r3(brought - x.billedUse);
        return { item: { id: x.itemId, code: i?.code, name: i?.name }, uom: i?.uom, ...x, brought, shouldBe: should, booksAgree: Math.abs(should - x.system) < 0.0005 };
      }).sort((a, b) => Number(a.booksAgree) - Number(b.booksAgree) || String(a.item.name).localeCompare(String(b.item.name)));
    }
    res.json(out);
  }));

router.get('/:id', wrap(async (req, res) => res.json(await full(req.params.id, req))));

/* ---------------------------------------------------- Billing raises it */
router.post('/',
  validate(z.object({ siteId: z.coerce.number().int().positive(), dueOn: day.nullish(), note: z.string().trim().max(400).optional() })),
  wrap(async (req, res) => {
    const site = await one(`SELECT * FROM sites WHERE id = ? AND site_type = 'SITE'`, [req.body.siteId]);
    if (!site) throw badRequest('Choose a site');
    const bill = await one(`SELECT id, doc_no FROM bills WHERE site_id = ? AND status = 'RAISED' ORDER BY bill_date DESC, id DESC LIMIT 1`, [site.id]);
    if (!bill) throw conflict(`${site.name} has no raised RA bill yet. A reconciliation follows a bill.`);
    const open = await one(`SELECT doc_no FROM site_recons WHERE site_id = ? AND status = 'OPEN'`, [site.id]);
    if (open) throw conflict(`${open.doc_no} is still open for ${site.name}. Finish it first.`);
    const bk = await books(site.id);
    if (!bk.length) throw conflict(`Nothing has moved at ${site.name}: there is nothing to count.`);
    const id = await tx(async (conn) => {
      const docNo = await nextDocNo(conn, 'REC', new Date().toISOString().slice(0, 10));
      const r = await run(`INSERT INTO site_recons (doc_no, branch_id, site_id, bill_id, due_on, note, raised_by) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [docNo, site.branch_id, site.id, bill.id, req.body.dueOn || null, req.body.note || null, req.user?.id || null], conn);
      for (const x of bk) {
        const it = await one(`SELECT uom_id FROM items WHERE id = ?`, [x.itemId], conn);
        await run(
          `INSERT INTO site_recon_lines (recon_id, item_id, uom_id, received, from_sites, to_sites, to_store, billed_use, system_qty)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [r.insertId, x.itemId, it.uom_id, x.received, x.fromSites, x.toSites, x.toStore, x.billedUse, x.system], conn);
      }
      await run(`INSERT INTO site_recon_events (recon_id, action, stage, round, items, user_id, note) VALUES (?, 'RAISED', 'COUNT', 1, ?, ?, ?)`,
        [r.insertId, bk.length, req.user?.id || null, req.body.note || null], conn);
      await log(conn, { entity: 'REC', entityId: r.insertId, docNo, action: 'Raised', detail: `${site.name} · ${bk.length} items to count · after ${bill.doc_no}`, user: req.user });
      return r.insertId;
    });
    const out = await full(id, req);
    res.status(201).json({ ...out, message: `${out.docNo} sent to ${out.site.name} to count ${out.counts.items} items.` });
  }));

/* -------------------------------------------------------- the site counts */
const countBody = z.object({
  lines: z.array(z.object({
    lineId: z.coerce.number().int().positive(),
    counted: z.coerce.number().min(0).nullable(),
    reason: z.enum(REASONS).nullish(),
    note: z.string().trim().max(300).nullish(),
  })).max(2000),
});

async function saveCounts(conn, r, lines, userId) {
  for (const l of lines) {
    await run(
      `UPDATE site_recon_lines SET counted_qty = ?, reason = ?, reason_note = ?, counted_by = ?
        WHERE id = ? AND recon_id = ? AND stage = 'COUNT'`,
      [l.counted == null ? null : r3(l.counted), l.reason || null, l.note || null, userId, l.lineId, r.id], conn);
  }
}

function siteMayCount(req, r) {
  if (r.status !== 'OPEN') throw conflict(`${r.doc_no} is ${r.status.toLowerCase()}`);
  if (req.user && (!SITE_ROLES.includes(req.user.department) || !inScope(req, r.site_id))) throw forbidden('The site team counts its own stock');
}

/** Save the count as it stands (a draft). */
router.put('/:id/count', validate(countBody), wrap(async (req, res) => {
  const r = await load(req.params.id, req);
  siteMayCount(req, r);
  await tx(async (conn) => saveCounts(conn, r, req.body.lines, req.user?.id || null));
  res.json({ ok: true, message: 'Count saved. Hand it in when every item is counted.' });
}));

/** Hand the count in: what agrees with the books and the system is done; everything else, with its reason, goes to the PM (or the GM). */
router.post('/:id/submit', validate(countBody.partial()), wrap(async (req, res) => {
  const r = await load(req.params.id, req);
  siteMayCount(req, r);
  const result = await tx(async (conn) => {
    if (req.body.lines?.length) await saveCounts(conn, r, req.body.lines, req.user?.id || null);
    const ls = await many(`SELECT l.*, it.name FROM site_recon_lines l JOIN items it ON it.id = l.item_id WHERE l.recon_id = ? AND l.stage = 'COUNT'`, [r.id], conn);
    if (!ls.length) throw conflict('Nothing is waiting to be counted');
    const blank = ls.filter((l) => l.counted_qty == null);
    if (blank.length) throw badRequest(`${blank.length} ${blank.length === 1 ? 'item is' : 'items are'} not counted yet: ${blank.slice(0, 3).map((l) => l.name).join(', ')}${blank.length > 3 ? '…' : ''}`);
    // the PM checks a count, unless the PM made it, or the site has no PM
    const next = r.pm_user_id && Number(r.pm_user_id) !== Number(req.user?.id) ? 'PM' : 'GM';
    // the books and the system, taken again as the count is handed in
    const bk = new Map((await books(r.site_id, conn)).map((x) => [x.itemId, x]));
    let agree = 0; let differ = 0;
    for (const l of ls) {
      const x = bk.get(Number(l.item_id)) || { received: 0, fromSites: 0, toSites: 0, toStore: 0, billedUse: 0, system: 0 };
      const should = shouldOf({ received: x.received, from_sites: x.fromSites, to_sites: x.toSites, to_store: x.toStore, billed_use: x.billedUse });
      const counted = r3(l.counted_qty);
      await run(`UPDATE site_recon_lines SET received = ?, from_sites = ?, to_sites = ?, to_store = ?, billed_use = ?, system_qty = ? WHERE id = ?`,
        [x.received, x.fromSites, x.toSites, x.toStore, x.billedUse, r3(x.system), l.id], conn);
      if (clean(counted, should, r3(x.system))) {
        agree += 1;
        await run(`UPDATE site_recon_lines SET stage = 'DONE', reason = NULL, reason_note = NULL, done_at = NOW() WHERE id = ?`, [l.id], conn);
      } else {
        if (!l.reason) throw badRequest(`${l.name}: the books say ${should} should be at the site, the system holds ${r3(x.system)}, counted ${counted}. Give the reason.`);
        const over = r3(should - x.system);   // issued more than billing used
        if (over > E && String(l.reason_note || '').trim().length < EXPLAIN) {
          throw badRequest(`${l.name}: ${over} more was issued than billed. Write clearly why it was issued (at least ${EXPLAIN} characters).`);
        }
        differ += 1;
        await run(`UPDATE site_recon_lines SET stage = ? WHERE id = ?`, [next, l.id], conn);
      }
    }
    const round = ls.reduce((m, l) => Math.max(m, N(l.round)), 1);
    await run(`INSERT INTO site_recon_events (recon_id, action, stage, round, items, user_id, note) VALUES (?, 'SUBMITTED', ?, ?, ?, ?, ?)`,
      [r.id, differ ? next : 'DONE', round, ls.length, req.user?.id || null, `${agree} agree · ${differ} differ`], conn);
    await log(conn, { entity: 'REC', entityId: r.id, docNo: r.doc_no, action: 'Count handed in', detail: `round ${round} · ${agree} agree · ${differ} differ`, user: req.user });
    await closeIfDone(conn, r, req.user);
    return { agree, differ, next };
  });
  res.json({ ...(await full(r.id, req)),
    message: result.differ ? `Count handed in. ${result.agree} agree; ${result.differ} ${result.differ === 1 ? 'difference goes' : 'differences go'} to the ${result.next === 'PM' ? 'project manager' : 'GM'}.`
      : 'Count handed in. Every item agrees with the books and the system.' });
}));

/* ----------------------------------------- PM, GM, Management sign items */
router.post('/:id/decide',
  validate(z.object({
    stage: z.enum(['PM', 'GM', 'MGMT']),
    lines: z.array(z.object({ lineId: z.coerce.number().int().positive(), ok: z.boolean(), note: z.string().trim().max(400).nullish() })).min(1).max(2000),
  })),
  wrap(async (req, res) => {
    const r = await load(req.params.id, req);
    if (r.status !== 'OPEN') throw conflict(`${r.doc_no} is ${r.status.toLowerCase()}`);
    const { stage } = req.body;
    if (!canAct(req.user, r, stage)) throw forbidden(`These items are with the ${{ PM: 'project manager', GM: 'GM', MGMT: 'Management' }[stage]}`);
    const both = stage === 'GM' && req.user?.department === 'Management';   // a director signs both levels in one
    const out = await tx(async (conn) => {
      let ok = 0; let back = 0;
      for (const d of req.body.lines) {
        const l = await one(`SELECT l.*, it.name FROM site_recon_lines l JOIN items it ON it.id = l.item_id WHERE l.id = ? AND l.recon_id = ? FOR UPDATE`, [d.lineId, r.id], conn);
        if (!l || l.stage !== stage) continue;
        if (!d.ok) {
          if (!d.note) throw badRequest(`${l.name}: say why it goes back — the site reads it before counting again`);
          back += 1;
          await run(`UPDATE site_recon_lines SET stage = 'COUNT', round = round + 1, back_note = ?, counted_qty = NULL, reason = NULL, reason_note = NULL WHERE id = ?`,
            [d.note, l.id], conn);
          continue;
        }
        ok += 1;
        const to = both ? 'DONE' : NEXT[stage];
        if (to !== 'DONE') { await run(`UPDATE site_recon_lines SET stage = ? WHERE id = ?`, [to, l.id], conn); continue; }
        // Management accepts: write it off — the site stock, as it is now, is brought to the count
        const now = await siteBalance(r.site_id, l.item_id, conn);
        const fix = r3(N(l.counted_qty) - now);
        const rate = Math.abs(fix) > 0.0005 ? await adjust(conn, r, l.item_id, fix, req.user) : await rateAt(conn, r.site_id, l.item_id);
        await run(`UPDATE site_recon_lines SET stage = 'DONE', adjusted_qty = ?, rate = ?, done_at = NOW() WHERE id = ?`, [fix, rate, l.id], conn);
      }
      if (!ok && !back) throw conflict('None of those items is with you now');
      const notes = req.body.lines.filter((d) => !d.ok && d.note).map((d) => d.note);
      if (ok) {
        await run(`INSERT INTO site_recon_events (recon_id, action, stage, items, user_id) VALUES (?, ?, ?, ?, ?)`,
          [r.id, stage === 'MGMT' || both ? 'ACCEPTED' : `${stage}_OK`, stage, ok, req.user?.id || null], conn);
      }
      if (back) {
        await run(`INSERT INTO site_recon_events (recon_id, action, stage, items, user_id, note) VALUES (?, 'SENT_BACK', ?, ?, ?, ?)`,
          [r.id, stage, back, req.user?.id || null, notes.slice(0, 3).join(' · ').slice(0, 400)], conn);
      }
      await log(conn, { entity: 'REC', entityId: r.id, docNo: r.doc_no, action: `${{ PM: 'PM', GM: 'GM', MGMT: 'Management' }[stage]} signed`,
        detail: `${ok} accepted${stage === 'MGMT' || both ? ' and written off' : ''} · ${back} sent back`, user: req.user });
      await closeIfDone(conn, r, req.user);
      return { ok, back };
    });
    res.json({ ...(await full(r.id, req)),
      message: `${out.ok} ${out.ok === 1 ? 'item' : 'items'} ${stage === 'MGMT' || both ? 'accepted and written off' : 'passed on'}${out.back ? ` · ${out.back} sent back to the site to count again` : ''}.` });
  }));

async function rateAt(conn, siteId, itemId) {
  return N((await one(`SELECT latest_rate FROM v_stock_balance WHERE site_id = ? AND item_id = ?`, [siteId, itemId], conn))?.latest_rate);
}

/** An ADJUST movement that brings the site stock to the count, at the site's latest rate. Returns the rate. */
async function adjust(conn, r, itemId, qty, user) {
  const rate = await rateAt(conn, r.site_id, itemId);
  await run(
    `INSERT INTO stock_movements (site_id, item_id, qty, rate, kind, ref_type, ref_id, ref_no, moved_on, created_by)
     VALUES (?, ?, ?, ?, 'ADJUST', 'REC', ?, ?, CURDATE(), ?)`,
    [r.site_id, itemId, qty, rate, r.id, r.doc_no, user?.id || null], conn);
  return rate;
}

async function closeIfDone(conn, r, user) {
  const left = await one(`SELECT COUNT(*) AS n FROM site_recon_lines WHERE recon_id = ? AND stage <> 'DONE'`, [r.id], conn);
  if (N(left.n) > 0) return;
  await run(`UPDATE site_recons SET status = 'CLOSED', closed_at = NOW() WHERE id = ?`, [r.id], conn);
  await run(`INSERT INTO site_recon_events (recon_id, action, user_id) VALUES (?, 'CLOSED', ?)`, [r.id, user?.id || null], conn);
  await log(conn, { entity: 'REC', entityId: r.id, docNo: r.doc_no, action: 'Closed', detail: 'every item counted and settled', user });
}

/** Billing takes it back, before anything is written off. */
router.post('/:id/cancel', validate(z.object({ note: z.string().trim().max(400).optional() })), wrap(async (req, res) => {
  const r = await load(req.params.id, req);
  if (r.status !== 'OPEN') throw conflict(`${r.doc_no} is ${r.status.toLowerCase()}`);
  const done = await one(`SELECT COUNT(*) AS n FROM site_recon_lines WHERE recon_id = ? AND adjusted_qty IS NOT NULL`, [r.id]);
  if (N(done.n)) throw conflict('Something on it has been written off already; it can only be finished');
  await tx(async (conn) => {
    await run(`UPDATE site_recons SET status = 'CANCELLED', closed_at = NOW() WHERE id = ?`, [r.id], conn);
    await run(`INSERT INTO site_recon_events (recon_id, action, user_id, note) VALUES (?, 'CANCELLED', ?, ?)`, [r.id, req.user?.id || null, req.body.note || null], conn);
    await log(conn, { entity: 'REC', entityId: r.id, docNo: r.doc_no, action: 'Cancelled', detail: req.body.note, user: req.user });
  });
  res.json({ ok: true, message: `${r.doc_no} cancelled.` });
}));

module.exports = router;
module.exports.books = books;
