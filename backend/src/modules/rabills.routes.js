'use strict';
/**
 * RA bills, prepared by the site (28 Nov 2026).
 *
 *   SITE ──send──▶ BILLING ──approve──▶ GM ──approve──▶ MANAGEMENT ──approve──▶ raised
 *        ◀─back───          ◀──back───     ◀──back────
 *
 * The site team prepares the next RA bill on the bill sheet: every line
 * with its contract, what is indented, what is on the way, what has been
 * received (complete sets, from lib/lineFill.js), the previous RA bill,
 * billed till date and left to bill — and "Bill now", filled with left to
 * bill, which they change where they want. Billing checks it: changes
 * quantities, sends it back to the site, or approves it to the GM. The
 * GM and Management do the same; Management's approval raises it (a
 * Management person may sign both levels at once, as on every bill).
 *
 * Everyone writes their own quantity, kept apart (bill_step_qty), so the
 * paper shows what each step put on every line. Every save that changes
 * a quantity, every send-back with its note, every approval is history
 * (bill_events). The site sees quantities only; money is Billing's, the
 * GM's and Management's.
 *
 *   GET  /rabills                    bills of the sites this login sees
 *   GET  /rabills/sheet/:siteId      the sheet for the site's open bill, or a new one
 *   GET  /rabills/:id                one bill, as its sheet
 *   POST /rabills                    prepare the next RA bill { siteId, lines? }
 *   PUT  /rabills/:id/lines          save my quantities { lines: [{ woLineId, qty }] }
 *   POST /rabills/:id/send           the site sends it to Billing
 *   POST /rabills/:id/approve        Billing, the GM, Management { both?, note? }
 *   POST /rabills/:id/back           one step back { note }
 *   DELETE /rabills/:id              a draft, by whoever has it
 *
 * There is no ceiling: a line may be billed past what is received, the
 * indent or the contract — flagged as it is typed, never refused.
 */
const router = require('express').Router();
const { z } = require('zod');
const { many, one, run, tx } = require('../config/db');
const { validate, wrap } = require('../middleware/validate');
const { nextDocNo } = require('../lib/docNo');
const { log } = require('../lib/audit');
const { conflict, notFound, badRequest, forbidden } = require('../lib/errors');
const chain = require('../lib/approvals');
const lineFill = require('../lib/lineFill');
const mg = require('../lib/mgmt');

const N = (v) => Number(v) || 0;
const r3 = (n) => Math.round(N(n) * 1000) / 1000;
const r2 = (n) => Math.round(N(n) * 100) / 100;
const ID = z.coerce.number().int().positive();
const E = 0.0005;
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

const SITE_SIDE = ['Site', 'Project Manager'];
const MONEY = ['Billing', 'General Manager', 'Management'];
const STEP_NAME = { SITE: 'Site', BILLING: 'Billing', GM: 'GM', MGMT: 'Management', DONE: 'Raised' };

/* ------------------------------------------------------------------ where a bill is, and who may act */

async function stageOf(bill, conn) {
  if (bill.status === 'RAISED') return 'DONE';
  if (bill.status === 'CANCELLED') return 'CANCELLED';
  if (bill.status === 'SUBMITTED') {
    const c = await one(`SELECT level, levels FROM approval_chains WHERE doc_type = 'BILL' AND doc_id = ?`, [bill.id], conn);
    // a project with no GM: Management's is the only signature
    return Number(c?.level) === 2 || Number(c?.levels) === 1 ? 'MGMT' : 'GM';
  }
  return bill.desk || 'BILLING';
}

const onSite = (req, siteId) => !req.access?.siteIds || req.access.siteIds.has(Number(siteId));

/** May this login act on the bill at this step? */
async function mayAct(req, bill, stage, conn) {
  const role = req.user?.department;
  if (!req.user) return true;   // AUTH=off, the test suites
  if (stage === 'SITE') return SITE_SIDE.includes(role) && onSite(req, bill.site_id) && !req.access?.keeperOnly;
  if (stage === 'BILLING') return role === 'Billing';
  if (stage === 'GM' || stage === 'MGMT') {
    const c = await one(`SELECT * FROM approval_chains WHERE doc_type = 'BILL' AND doc_id = ?`, [bill.id], conn);
    return chain.canSign(c, req.user.id);
  }
  return false;
}

async function requireBill(id, req, conn) {
  const b = await one(`SELECT * FROM bills WHERE id = ?`, [id], conn);
  if (!b || !onSite(req, b.site_id)) throw notFound('No such bill');
  return b;
}

async function event(conn, billId, { action, step = null, toStep = null, note = null, user, lines = [] }) {
  const ev = await run(
    `INSERT INTO bill_events (bill_id, action, step, to_step, note, user_id) VALUES (?, ?, ?, ?, ?, ?)`,
    [billId, action, step, toStep, note, user?.id || null], conn);
  for (const l of lines) {
    await run(`INSERT INTO bill_event_lines (event_id, wo_line_id, from_qty, to_qty) VALUES (?, ?, ?, ?)`,
      [ev.insertId, l.woLineId, l.from, l.to], conn);
  }
  return ev.insertId;
}

/* ------------------------------------------------------------------ the sheet */

/** Left to bill on a line: what is received (or, with no material behind it, the contract) less billed till date. */
const leftOf = (l) => r3((l.noMaterial ? l.contract : l.rec) - l.till);

async function sheetFor(req, siteId, billId) {
  const site = await one(
    `SELECT s.id, s.name, s.code, s.branch_id, c.name AS client, wo.id AS wo_id, wo.doc_no AS wo_no, wo.client_wo_no,
            pu.name AS pm, gu.name AS gm
       FROM sites s LEFT JOIN clients c ON c.id = s.client_id LEFT JOIN work_orders wo ON wo.site_id = s.id
       LEFT JOIN users pu ON pu.id = s.pm_user_id LEFT JOIN users gu ON gu.id = s.gm_user_id
      WHERE s.id = ?`, [siteId]);
  if (!site || !onSite(req, siteId)) throw notFound('No such site, or not one of yours');
  if (!site.wo_id) throw badRequest(`${site.name} has no work order, so there is nothing to bill against`);

  const bills = await many(
    `SELECT id, doc_no, ra_no, status, desk, bill_date, created_at FROM bills WHERE site_id = ? AND status <> 'CANCELLED' ORDER BY ra_no`, [siteId]);
  const bill = billId ? bills.find((b) => Number(b.id) === Number(billId)) || null
    : bills.find((b) => b.status === 'DRAFT' || b.status === 'SUBMITTED') || null;
  if (billId && !bill) throw notFound('No such bill');
  const raised = bills.filter((b) => b.status === 'RAISED' && (!bill || b.ra_no < bill.ra_no));
  const prev = raised[raised.length - 1] || null;
  const ra = bill ? bill.ra_no : bills.reduce((m, b) => Math.max(m, Number(b.ra_no)), 0) + 1;

  const ids = [...raised.map((b) => b.id), bill?.id].filter(Boolean);
  const [wl, bl, marks, fl] = await Promise.all([
    many(`SELECT wo_line_id, sno, description, uom, rate, boq_qty, indented_qty FROM v_billing_line WHERE work_order_id = ?`, [site.wo_id]),
    ids.length ? many(`SELECT bill_id, wo_line_id, SUM(qty) AS qty FROM bill_lines WHERE bill_id IN (?) GROUP BY bill_id, wo_line_id`, [ids]) : [],
    bill ? many(`SELECT wo_line_id, step, qty FROM bill_step_qty WHERE bill_id = ?`, [bill.id]) : [],
    lineFill.forSite(siteId),
  ]);
  const qOf = (b, wid) => (b ? N(bl.find((x) => Number(x.bill_id) === Number(b.id) && Number(x.wo_line_id) === Number(wid))?.qty) : 0);
  const money = !req.user || MONEY.includes(req.user.department);
  const lines = wl.sort((a, b) => String(a.sno).localeCompare(String(b.sno), undefined, { numeric: true })).map((l) => {
    const wid = Number(l.wo_line_id); const f = fl.lines.get(wid) || {};
    const till = r3(raised.reduce((t, b) => t + qOf(b, wid), 0));
    const m = {}; for (const x of marks) if (Number(x.wo_line_id) === wid) m[x.step] = r3(x.qty);
    const line = {
      woLineId: wid, ln: l.sno, desc: l.description, unit: l.uom, contract: r3(l.boq_qty), ind: r3(l.indented_qty),
      onWay: f.onWay ?? null, rec: f.received ?? null, noMaterial: !!f.noMaterial, aheadBy: f.aheadBy || 0,
      waiting: f.waiting || [], items: f.items || [],
      prev: r3(qOf(prev, wid)), till, cur: r3(qOf(bill, wid)), marks: m,
    };
    line.left = leftOf(line);
    if (money) line.rate = N(l.rate);
    return line;
  });

  let stage = null; let can = { edit: false, send: false, approve: false, back: false, both: false, remove: false };
  let trail = null;
  if (bill) {
    const b = await one(`SELECT * FROM bills WHERE id = ?`, [bill.id]);
    stage = await stageOf(b);
    const act = await mayAct(req, b, stage);
    trail = await chain.trail('BILL', bill.id, req.user?.id);
    can = {
      edit: act && !['DONE', 'CANCELLED'].includes(stage),
      send: act && stage === 'SITE',
      approve: act && ['BILLING', 'GM', 'MGMT'].includes(stage),
      back: act && (stage === 'GM' || stage === 'MGMT' || (stage === 'BILLING' && !!b.prepared_by)),
      both: act && stage === 'GM' && !!trail?.canBoth,
      // a bill that has been through approval once is kept for its history
      remove: act && (stage === 'SITE' || stage === 'BILLING') && b.status === 'DRAFT' && !trail,
    };
  } else {
    const role = req.user?.department;
    const open = bills.find((b) => b.status === 'DRAFT' || b.status === 'SUBMITTED');
    can.prepare = !open && (!req.user || role === 'Billing' || (SITE_SIDE.includes(role) && !req.access?.keeperOnly));
  }

  const history = bill ? await historyOf(bill.id) : [];
  const steps = ['SITE', 'BILLING', 'GM', 'MGMT'].filter((s) => marks.some((x) => x.step === s));
  const value = money ? r2(lines.reduce((t, l) => t + l.cur * (l.rate || 0), 0)) : undefined;
  return {
    project: { id: site.id, name: site.name, client: site.client, woNo: site.client_wo_no || site.wo_no, pm: site.pm, gm: site.gm },
    ra, prev: prev ? { id: prev.id, docNo: prev.doc_no, ra: prev.ra_no } : null,
    bill: bill ? { id: bill.id, docNo: bill.doc_no, ra: bill.ra_no, status: bill.status, date: bill.bill_date, value } : null,
    stage, stageName: stage ? STEP_NAME[stage] : null, can, money, steps, lines, beyond: fl.beyond, history, trail,
    lastBack: history.filter((h) => h.action === 'SENT_BACK').slice(-1)[0] || null,
  };
}

async function historyOf(billId) {
  const ev = await many(
    `SELECT e.id, e.action, e.step, e.to_step, e.note, e.created_at, u.name AS by_name, u.department
       FROM bill_events e LEFT JOIN users u ON u.id = e.user_id WHERE e.bill_id = ? ORDER BY e.id`, [billId]);
  const ls = ev.length ? await many(
    `SELECT el.event_id, el.wo_line_id, el.from_qty, el.to_qty, w.sno, w.description, u.code AS uom
       FROM bill_event_lines el JOIN work_order_lines w ON w.id = el.wo_line_id JOIN uoms u ON u.id = w.uom_id
      WHERE el.event_id IN (?) ORDER BY w.sno`, [ev.map((e) => e.id)]) : [];
  return ev.map((e) => ({
    id: e.id, action: e.action, step: e.step, toStep: e.to_step, note: e.note, at: e.created_at, by: e.by_name, dept: e.department,
    lines: ls.filter((l) => l.event_id === e.id).map((l) => ({ woLineId: l.wo_line_id, ln: l.sno, desc: l.description, unit: l.uom,
      from: l.from_qty == null ? null : r3(l.from_qty), to: r3(l.to_qty) })),
  }));
}

/* ------------------------------------------------------------------ reading */

router.get('/', wrap(async (req, res) => {
  const sites = await mg.sitesFor(req.user);
  if (!sites.length) return res.json({ rows: [] });
  const rows = await many(
    `SELECT b.id, b.doc_no, b.ra_no, b.site_id, s.name AS site, b.status, b.desk, b.bill_date, b.created_at,
            ac.level, (SELECT COUNT(*) FROM bill_lines bl WHERE bl.bill_id = b.id) AS line_n
       FROM bills b JOIN sites s ON s.id = b.site_id
       LEFT JOIN approval_chains ac ON ac.doc_type = 'BILL' AND ac.doc_id = b.id
      WHERE b.site_id IN (?) AND b.status <> 'CANCELLED' ORDER BY b.created_at DESC, b.id DESC`, [sites.map((s) => s.id)]);
  res.json({
    rows: rows.map((b) => {
      const stage = b.status === 'RAISED' ? 'DONE' : b.status === 'SUBMITTED' ? (Number(b.level) === 2 ? 'MGMT' : 'GM') : (b.desk || 'BILLING');
      return { id: b.id, docNo: b.doc_no, ra: b.ra_no, siteId: b.site_id, site: b.site, status: b.status, stage, stageName: STEP_NAME[stage],
        date: b.bill_date, lines: Number(b.line_n) };
    }),
    sites: sites.map((s) => ({ id: s.id, name: s.name, woId: s.wo_id })),
  });
}));

router.get('/sheet/:siteId', validate(z.object({ billId: ID.optional() }), 'query'), wrap(async (req, res) => {
  res.json(await sheetFor(req, Number(req.params.siteId), req.query.billId));
}));

router.get('/:id', wrap(async (req, res) => {
  const b = await requireBill(req.params.id, req);
  res.json(await sheetFor(req, b.site_id, b.id));
}));

/* ------------------------------------------------------------------ writing */

const linesBody = z.array(z.object({ woLineId: ID, qty: z.coerce.number().min(0).max(1e9) })).max(2000);

/**
 * Save one step's quantities. Each changed line is history (from -> to);
 * the bill's own lines become these quantities, at the work order's rates.
 */
async function saveLines(conn, bill, step, lines, user) {
  const wl = await many(`SELECT id, supply_rate, inst_rate FROM work_order_lines WHERE work_order_id = ?`, [bill.work_order_id], conn);
  const ok = new Map(wl.map((w) => [Number(w.id), w]));
  const seen = new Set();
  for (const l of lines) {
    if (!ok.has(l.woLineId)) throw badRequest('One of those lines is not on this work order');
    if (seen.has(l.woLineId)) throw badRequest('The same line is on this bill twice');
    seen.add(l.woLineId);
  }
  const cur = new Map((await many(`SELECT wo_line_id, qty FROM bill_lines WHERE bill_id = ?`, [bill.id], conn)).map((x) => [Number(x.wo_line_id), r3(x.qty)]));
  const changed = [];
  for (const l of lines) {
    const to = r3(l.qty); const from = cur.has(l.woLineId) ? cur.get(l.woLineId) : 0;
    await run(
      `INSERT INTO bill_step_qty (bill_id, wo_line_id, step, qty, user_id) VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE qty = VALUES(qty), user_id = VALUES(user_id)`, [bill.id, l.woLineId, step, to, user?.id || null], conn);
    if (Math.abs(to - from) > E) changed.push({ woLineId: l.woLineId, from: cur.has(l.woLineId) ? from : null, to });
    if (to > E) {
      const w = ok.get(l.woLineId);
      if (cur.has(l.woLineId)) await run(`UPDATE bill_lines SET qty = ? WHERE bill_id = ? AND wo_line_id = ?`, [to, bill.id, l.woLineId], conn);
      else await run(`INSERT INTO bill_lines (bill_id, wo_line_id, qty, supply_rate, inst_rate) VALUES (?, ?, ?, ?, ?)`, [bill.id, l.woLineId, to, w.supply_rate, w.inst_rate], conn);
    } else if (cur.has(l.woLineId)) {
      await run(`DELETE FROM bill_lines WHERE bill_id = ? AND wo_line_id = ?`, [bill.id, l.woLineId], conn);
    }
  }
  return changed;
}

/** A step that signs without changing anything puts its name to the quantities as they stand. */
async function markAsIs(conn, bill, step, user) {
  await run(
    `INSERT IGNORE INTO bill_step_qty (bill_id, wo_line_id, step, qty, user_id)
     SELECT bill_id, wo_line_id, ?, qty, ? FROM bill_lines WHERE bill_id = ?`, [step, user?.id || null, bill.id], conn);
}

router.post('/', validate(z.object({ siteId: ID, lines: linesBody.optional() })), wrap(async (req, res) => {
  const role = req.user?.department;
  const atSite = SITE_SIDE.includes(role);
  if (req.user && !atSite && role !== 'Billing') throw forbidden('The site team or Billing prepares an RA bill');
  if (atSite && req.access?.keeperOnly) throw forbidden('A store keeper does not prepare bills');
  const site = await one(`SELECT * FROM sites WHERE id = ?`, [req.body.siteId]);
  if (!site || !onSite(req, site.id)) throw notFound('No such site');
  const wo = await one(`SELECT * FROM work_orders WHERE site_id = ?`, [site.id]);
  if (!wo) throw badRequest(`${site.name} has no work order to bill against`);
  const step = atSite ? 'SITE' : 'BILLING';

  // no quantities sent: every line starts at what is left to bill
  let lines = req.body.lines;
  if (!lines) {
    const sh = await sheetFor(req, site.id);
    lines = sh.lines.filter((l) => l.left > E).map((l) => ({ woLineId: l.woLineId, qty: l.left }));
  }

  const out = await tx(async (conn) => {
    const open = await one(`SELECT doc_no FROM bills WHERE site_id = ? AND status IN ('DRAFT','SUBMITTED') LIMIT 1 FOR UPDATE`, [site.id], conn);
    if (open) throw conflict(`${site.name} already has ${open.doc_no} open. Finish that one before the next.`);
    const raNo = Number((await one(`SELECT COALESCE(MAX(ra_no), 0) AS n FROM bills WHERE site_id = ? FOR UPDATE`, [site.id], conn)).n) + 1;
    const docNo = await nextDocNo(conn, 'RA', today());
    const r = await run(
      `INSERT INTO bills (doc_no, ra_no, site_id, branch_id, work_order_id, client_id, bill_date, status, desk, created_by, prepared_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?, ?)`,
      [docNo, raNo, site.id, site.branch_id, wo.id, site.client_id, today(), step, req.user?.id || null, atSite ? req.user?.id || null : null], conn);
    const bill = { id: r.insertId, work_order_id: wo.id };
    const first = await saveLines(conn, bill, step, lines, req.user);
    await event(conn, bill.id, { action: 'PREPARED', step, user: req.user, lines: first });
    await log(conn, { entity: 'RA', entityId: bill.id, docNo, action: 'Prepared', detail: `${site.name} · RA ${raNo} · by ${STEP_NAME[step]}`, user: req.user });
    return { id: bill.id, docNo, ra: raNo };
  });
  res.status(201).json({ ...out, message: `${out.docNo} prepared. Every line starts at what is left to bill; change what you need.` });
}));

router.put('/:id/lines', validate(z.object({ lines: linesBody.min(1) })), wrap(async (req, res) => {
  const out = await tx(async (conn) => {
    const bill = await requireBill(req.params.id, req, conn);
    const stage = await stageOf(bill, conn);
    if (!(await mayAct(req, bill, stage, conn))) throw forbidden(`This bill is with ${STEP_NAME[stage] || 'nobody'}; it is theirs to change`);
    if (['DONE', 'CANCELLED'].includes(stage)) throw conflict('This bill is raised; it is with the client');
    const changed = await saveLines(conn, bill, stage, req.body.lines, req.user);
    if (changed.length) await event(conn, bill.id, { action: 'SAVED', step: stage, user: req.user, lines: changed });
    return { changed: changed.length };
  });
  res.json({ ok: true, ...out, message: out.changed ? `Saved · ${out.changed} ${out.changed === 1 ? 'line' : 'lines'} changed` : 'Saved · nothing changed' });
}));

router.post('/:id/send', validate(z.object({ note: z.string().trim().max(500).optional() })), wrap(async (req, res) => {
  const out = await tx(async (conn) => {
    const bill = await requireBill(req.params.id, req, conn);
    const stage = await stageOf(bill, conn);
    if (stage !== 'SITE') throw conflict('This bill is not with the site');
    if (!(await mayAct(req, bill, stage, conn))) throw forbidden('This bill is the site team’s to send');
    const n = Number((await one(`SELECT COUNT(*) AS n FROM bill_lines WHERE bill_id = ?`, [bill.id], conn)).n);
    if (!n) throw badRequest('There is nothing on this bill');
    await markAsIs(conn, bill, 'SITE', req.user);
    await run(`UPDATE bills SET desk = 'BILLING' WHERE id = ?`, [bill.id], conn);
    await event(conn, bill.id, { action: 'SENT', step: 'SITE', toStep: 'BILLING', note: req.body.note || null, user: req.user });
    await log(conn, { entity: 'RA', entityId: bill.id, docNo: bill.doc_no, action: 'Sent to Billing', detail: `RA ${bill.ra_no}`, user: req.user });
    return bill;
  });
  res.json({ ok: true, stage: 'BILLING', message: `${out.doc_no} is with Billing.` });
}));

router.post('/:id/approve', validate(z.object({ both: z.boolean().optional(), note: z.string().trim().max(500).optional() })), wrap(async (req, res) => {
  const out = await tx(async (conn) => {
    const bill = await requireBill(req.params.id, req, conn);
    const stage = await stageOf(bill, conn);
    if (!['BILLING', 'GM', 'MGMT'].includes(stage)) throw conflict('This bill is not waiting for an approval');
    if (!(await mayAct(req, bill, stage, conn))) throw forbidden(`This bill is with ${STEP_NAME[stage]}; it is theirs to approve`);
    const n = Number((await one(`SELECT COUNT(*) AS n FROM bill_lines WHERE bill_id = ?`, [bill.id], conn)).n);
    if (!n) throw badRequest('There is nothing on this bill');
    await markAsIs(conn, bill, stage, req.user);
    if (stage === 'BILLING') {
      await run(`UPDATE bills SET status = 'SUBMITTED', desk = NULL WHERE id = ?`, [bill.id], conn);
      await chain.open(conn, { docType: 'BILL', docId: bill.id, docNo: bill.doc_no, branchId: bill.branch_id, siteId: bill.site_id, userId: req.user?.id, note: req.body.note });
      const to = (await one(`SELECT gm_user_id FROM sites WHERE id = ?`, [bill.site_id], conn))?.gm_user_id ? 'GM' : 'MGMT';
      await event(conn, bill.id, { action: 'APPROVED', step: 'BILLING', toStep: to, note: req.body.note || null, user: req.user });
      return { bill, to, done: false };
    }
    const st = await chain.decide(conn, { docType: 'BILL', docId: bill.id, action: 'APPROVED', userId: req.user?.id, note: req.body.note, both: !!req.body.both, enforce: !!req.user });
    if (st.both) await markAsIs(conn, bill, 'MGMT', req.user);
    await event(conn, bill.id, { action: 'APPROVED', step: stage, toStep: st.done ? 'DONE' : 'MGMT', note: req.body.note || (st.both ? 'Signed both levels' : null), user: req.user });
    if (st.done) {
      await run(`UPDATE bills SET status = 'RAISED', raised_at = NOW(), raised_by = ? WHERE id = ?`, [req.user?.id || null, bill.id], conn);
      await event(conn, bill.id, { action: 'RAISED', step: st.both ? 'MGMT' : stage, toStep: 'DONE', user: req.user });
    }
    await log(conn, { entity: 'RA', entityId: bill.id, docNo: bill.doc_no, action: st.done ? 'Raised' : `Approved by ${STEP_NAME[stage]}`, detail: `RA ${bill.ra_no}`, user: req.user });
    return { bill, to: st.done ? 'DONE' : 'MGMT', done: st.done };
  });
  const b = out.bill;
  res.json({ ok: true, stage: out.to, done: out.done,
    message: out.done ? `${b.doc_no} is raised. It is the client’s now.` : `${b.doc_no} is approved and with ${out.to === 'GM' ? 'the GM' : 'Management'}.` });
}));

router.post('/:id/back', validate(z.object({ note: z.string().trim().min(5, 'Say why it is going back').max(500) })), wrap(async (req, res) => {
  const out = await tx(async (conn) => {
    const bill = await requireBill(req.params.id, req, conn);
    const stage = await stageOf(bill, conn);
    if (!(await mayAct(req, bill, stage, conn))) throw forbidden(`This bill is with ${STEP_NAME[stage] || 'nobody'}`);
    let to;
    if (stage === 'BILLING') {
      if (!bill.prepared_by) throw conflict('Billing prepared this bill; there is no site step to send it back to');
      await run(`UPDATE bills SET desk = 'SITE' WHERE id = ?`, [bill.id], conn);
      to = 'SITE';
    } else if (stage === 'GM') {
      await chain.decide(conn, { docType: 'BILL', docId: bill.id, action: 'RETURNED', userId: req.user?.id, note: req.body.note, enforce: !!req.user });
      await run(`UPDATE bills SET status = 'DRAFT', desk = 'BILLING' WHERE id = ?`, [bill.id], conn);
      to = 'BILLING';
    } else if (stage === 'MGMT') {
      const st = await chain.stepBack(conn, { docType: 'BILL', docId: bill.id, userId: req.user?.id, note: req.body.note });
      if (st.returned) await run(`UPDATE bills SET status = 'DRAFT', desk = 'BILLING' WHERE id = ?`, [bill.id], conn);
      to = st.returned ? 'BILLING' : 'GM';
    } else throw conflict('There is no step before this one to send it back to');
    await event(conn, bill.id, { action: 'SENT_BACK', step: stage, toStep: to, note: req.body.note, user: req.user });
    await log(conn, { entity: 'RA', entityId: bill.id, docNo: bill.doc_no, action: `Sent back to ${STEP_NAME[to]}`, detail: req.body.note, user: req.user });
    return { bill, to };
  });
  res.json({ ok: true, stage: out.to, message: `${out.bill.doc_no} is back with ${out.to === 'SITE' ? 'the site' : out.to === 'GM' ? 'the GM' : 'Billing'}.` });
}));

router.delete('/:id', wrap(async (req, res) => {
  const b = await tx(async (conn) => {
    const bill = await requireBill(req.params.id, req, conn);
    const stage = await stageOf(bill, conn);
    if (bill.status !== 'DRAFT' || !['SITE', 'BILLING'].includes(stage)) throw conflict('Only a draft can be deleted');
    if (!(await mayAct(req, bill, stage, conn))) throw forbidden('This draft is not yours to delete');
    const c = await one(`SELECT id FROM approval_chains WHERE doc_type = 'BILL' AND doc_id = ?`, [bill.id], conn);
    if (c) throw conflict('This bill has been through approval once; it is kept for its history');
    await run(`DELETE FROM bills WHERE id = ?`, [bill.id], conn);
    await log(conn, { entity: 'RA', entityId: bill.id, docNo: bill.doc_no, action: 'Draft deleted', user: req.user });
    return bill;
  });
  res.json({ ok: true, message: `${b.doc_no} deleted.` });
}));

module.exports = router;
module.exports.sheetFor = sheetFor;
