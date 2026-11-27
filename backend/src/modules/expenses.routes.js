'use strict';
const router = require('express').Router();
const { z } = require('zod');
const { many, one, run, tx } = require('../config/db');
const { validate, wrap } = require('../middleware/validate');
const { nextDocNo } = require('../lib/docNo');
const { normKey } = require('../lib/normKey');
const { log } = require('../lib/audit');
const { conflict, notFound, badRequest } = require('../lib/errors');

/**
 * Money a site spends that never touches a shelf.
 *
 * A quantity of cable can be checked against a shelf. A claim for
 * ₹4,000 of transport can only be checked by somebody who knows
 * whether that lorry ran — so an expense is claimed at site and
 * decided elsewhere, and until it is decided it is not a cost.
 *
 * Partial approval is the normal case. ₹4,000 asked and ₹3,200
 * allowed is one document carrying both numbers, not a rejection
 * followed by a fresh claim. The approved figure is the only one that
 * ever reaches a report; the claimed figure stays so that anybody can
 * ask later how much of what sites asked for was granted.
 *
 * A claim passes three desks: level 1 the site's General Manager,
 * level 2 Accounts, level 3 Management (migrations 043, 049). It stays
 * SUBMITTED throughout and `level` says which desk has it; it is a cost
 * only once Management has decided. Each desk may approve it in full or
 * for a different amount (never above the claim), refuse it, or send it
 * back, and anyone on the way may comment. Serial: a desk sees it only
 * once the desk below has approved it.
 */

const money = (n) => Math.round(Number(n) * 100) / 100;
const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const EDITABLE = ['DRAFT', 'RETURNED'];
const MAX_PHOTOS = 6;

/* A photo of the bill, as the screen made it: a data URL, shrunk first. */
const photo = z.object({
  name: z.string().trim().min(1).max(160),
  type: z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  src: z.string().max(2.2e6, 'That file is too large. Take a photo of the bill instead.')
    .regex(/^data:(image\/(jpeg|png|webp)|application\/pdf);base64,/, 'Not a photo or a PDF'),
  at: DATE.optional(),
});

async function savePhotos(conn, expenseId, list, user) {
  await run(`DELETE FROM site_expense_photos WHERE expense_id = ?`, [expenseId], conn);
  for (const [i, x] of list.entries()) {
    await run(
      `INSERT INTO site_expense_photos (expense_id, sort_no, name, mime, data, added_on, added_by)
       VALUES (?, ?, ?, ?, ?, COALESCE(?, CURDATE()), ?)`,
      [expenseId, i, x.name, x.type, x.src, x.at || null, user?.id || null], conn);
  }
}
const photoCount = async (id, conn) =>
  Number((await one(`SELECT COUNT(*) AS n FROM site_expense_photos WHERE expense_id = ?`, [id], conn)).n);
const NO_PHOTO = 'Attach a photo of the bill — a claim cannot be sent without one';

async function requireExpense(id, conn) {
  const e = await one(`SELECT * FROM site_expenses WHERE id = ?`, [id], conn);
  if (!e) throw notFound('No such expense');
  return e;
}

/* ==================================================================
   Categories. A list that grows without a migration.
   ================================================================== */
router.get('/categories', wrap(async (_req, res) => {
  res.json(await many(
    `SELECT c.id, c.name, c.kind, c.sort_no,
            (SELECT COUNT(*) FROM site_expenses e WHERE e.category_id = c.id) AS used
       FROM expense_categories c WHERE c.is_active = 1
      ORDER BY c.kind DESC, c.sort_no, c.name`));
}));

router.post('/categories',
  validate(z.object({ name: z.string().trim().min(2).max(80) })),
  wrap(async (req, res) => {
    const key = normKey(req.body.name);
    const dup = await one(`SELECT id, name FROM expense_categories WHERE norm_key = ?`, [key]);
    if (dup) throw conflict(`Already on the list as "${dup.name}"`, { id: dup.id });
    const r = await run(
      `INSERT INTO expense_categories (name, norm_key, sort_no) VALUES (?, ?, 500)`,
      [req.body.name, key]);
    res.status(201).json({ id: r.insertId, name: req.body.name });
  })
);

/* ==================================================================
   Claiming
   ================================================================== */
const expenseBody = z.object({
  siteId: z.coerce.number().int().positive(),
  categoryId: z.coerce.number().int().positive(),
  spentOn: DATE,
  description: z.string().trim().min(3, 'Say what it was for').max(400),
  paidTo: z.string().trim().max(160).optional(),
  billNo: z.string().trim().max(64).optional(),
  amount: z.coerce.number().positive('An amount is needed'),
  note: z.string().trim().max(400).optional(),
  photos: z.array(photo).max(MAX_PHOTOS, `Attach up to ${MAX_PHOTOS} photos`).optional(),
  send: z.coerce.boolean().default(false),
});

router.post('/', validate(expenseBody), wrap(async (req, res) => {
  const b = req.body;
  const site = await one(
    `SELECT id, name, branch_id FROM sites WHERE id = ?`, [b.siteId]);
  if (!site) throw notFound('No such site');
  if (b.spentOn > new Date().toISOString().slice(0, 10)) throw badRequest('The spent-on date cannot be in the future');
  if (b.send && !(b.photos || []).length) throw badRequest(NO_PHOTO);

  const out = await tx(async (conn) => {
    const docNo = await nextDocNo(conn, 'EXP', b.spentOn);
    const r = await run(
      `INSERT INTO site_expenses
         (doc_no, site_id, branch_id, category_id, spent_on, description, paid_to,
          bill_no, claimed_amount, status, note, raised_by, submitted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, IF(?, NOW(), NULL))`,
      [docNo, site.id, site.branch_id, b.categoryId, b.spentOn, b.description,
       b.paidTo || null, b.billNo || null, b.amount, b.send ? 'SUBMITTED' : 'DRAFT',
       b.note || null, req.user?.id || null, Boolean(b.send)], conn);
    if (b.photos?.length) await savePhotos(conn, r.insertId, b.photos, req.user);
    if (b.send) await run(`UPDATE site_expenses SET level = ? WHERE id = ?`, [await startLevel(site.id, conn), r.insertId], conn);

    if (b.send) {
      await run(
        `INSERT INTO site_expense_events (expense_id, action, amount, user_id)
         VALUES (?, 'SUBMITTED', ?, ?)`,
        [r.insertId, b.amount, req.user?.id || null], conn);
    }
    await log(conn, {
      entity: 'EXP', entityId: r.insertId, docNo,
      action: b.send ? 'Claimed and sent' : 'Drafted',
      detail: `${site.name} · ₹${money(b.amount)} · ${b.description}`,
      user: req.user,
    });
    return { id: r.insertId, docNo, status: b.send ? 'SUBMITTED' : 'DRAFT' };
  });
  res.status(201).json(out);
}));

router.put('/:id', validate(expenseBody.partial().omit({ siteId: true, send: true })),
  wrap(async (req, res) => {
    const e = await requireExpense(req.params.id);
    if (!EDITABLE.includes(e.status)) {
      throw conflict(e.status === 'SUBMITTED'
        ? 'This claim is waiting to be decided — pull it back first'
        : `This claim is ${e.status.toLowerCase()} and cannot be changed`);
    }
    const b = req.body;
    await tx(async (conn) => {
      await run(
        `UPDATE site_expenses SET
           category_id = COALESCE(?, category_id),
           spent_on = COALESCE(?, spent_on),
           description = COALESCE(?, description),
           paid_to = ?, bill_no = ?,
           claimed_amount = COALESCE(?, claimed_amount),
           note = ?
         WHERE id = ?`,
        [b.categoryId ?? null, b.spentOn ?? null, b.description ?? null,
         b.paidTo ?? e.paid_to, b.billNo ?? e.bill_no, b.amount ?? null,
         b.note ?? e.note, e.id], conn);
      if (b.photos) await savePhotos(conn, e.id, b.photos, req.user);
      await log(conn, { entity: 'EXP', entityId: e.id, docNo: e.doc_no, action: 'Changed',
        detail: `₹${money(b.amount ?? e.claimed_amount)}`, user: req.user });
      await run(
        `INSERT INTO site_expense_events (expense_id, action, amount, user_id)
         VALUES (?, 'EDITED', ?, ?)`,
        [e.id, b.amount ?? e.claimed_amount, req.user?.id || null], conn);
    });
    res.json({ ok: true });
  })
);

router.post('/:id/submit', wrap(async (req, res) => {
  const e = await requireExpense(req.params.id);
  if (!EDITABLE.includes(e.status)) {
    throw conflict(`This claim is already ${e.status.toLowerCase()}`);
  }
  if (!(await photoCount(e.id))) throw badRequest(NO_PHOTO);
  await tx(async (conn) => {
    await run(
      `UPDATE site_expenses SET status = 'SUBMITTED', submitted_at = NOW(), level = ?,
              level1_by = NULL, level1_at = NULL, level1_amount = NULL, level1_note = NULL,
              level2_by = NULL, level2_at = NULL, level2_amount = NULL, level2_note = NULL WHERE id = ?`,
      [await startLevel(e.site_id, conn), e.id], conn);
    await run(
      `INSERT INTO site_expense_events (expense_id, action, amount, user_id)
       VALUES (?, 'SUBMITTED', ?, ?)`,
      [e.id, e.claimed_amount, req.user?.id || null], conn);
    await log(conn, { entity: 'EXP', entityId: e.id, docNo: e.doc_no,
      action: 'Sent for approval', detail: `₹${money(e.claimed_amount)}`, user: req.user });
  });
  res.json({ ok: true, status: 'SUBMITTED' });
}));

/** Pulling a claim back out of the queue before anyone has decided. */
router.post('/:id/withdraw', wrap(async (req, res) => {
  const e = await requireExpense(req.params.id);
  if (e.status !== 'SUBMITTED') throw conflict('Only a claim waiting to be decided can be pulled back');
  await tx(async (conn) => {
    await run(`UPDATE site_expenses SET status = 'DRAFT', submitted_at = NULL, level = 1,
                      level1_by = NULL, level1_at = NULL, level1_amount = NULL, level1_note = NULL,
                      level2_by = NULL, level2_at = NULL, level2_amount = NULL, level2_note = NULL WHERE id = ?`,
      [e.id], conn);
    await run(
      `INSERT INTO site_expense_events (expense_id, action, user_id) VALUES (?, 'WITHDRAWN', ?)`,
      [e.id, req.user?.id || null], conn);
    await log(conn, { entity: 'EXP', entityId: e.id, docNo: e.doc_no, action: 'Pulled back',
      detail: `₹${money(e.claimed_amount)}`, user: req.user });
  });
  res.json({ ok: true, status: 'DRAFT' });
}));

/* ==================================================================
   Deciding: the GM, then Accounts, then Management (migration 049)
   ================================================================== */
const LEVELS = 3;
const DESK = { 1: 'the site’s General Manager', 2: 'Accounts', 3: 'Management' };
const NEXT = { 1: 'Accounts', 2: 'Management' };

/** What the claim carries into this desk: the last figure allowed on the way, else what was claimed. */
const incoming = (e) => Number(e.level2_amount ?? e.level1_amount ?? e.claimed_amount);

/**
 * May this person decide this claim, and does their decision settle it?
 * Serial: level 1 the site's GM, level 2 Accounts, level 3 Management; a
 * desk sees the claim only once the desk below has approved it. A
 * Management person who is the site's GM signs level 1 as its GM, and it
 * still goes to Accounts before it comes back to Management.
 */
async function deskFor(e, user) {
  const level = Number(e.level || 1);
  if (!user) return { level, may: true, settles: level >= LEVELS };
  const site = await one(`SELECT gm_user_id FROM sites WHERE id = ?`, [e.site_id]);
  const gm = Number(site?.gm_user_id || 0);
  const may = level === 1 ? (gm ? gm === Number(user.id) : user.department === 'Management')
    : level === 2 ? user.department === 'Accounts'
      : user.department === 'Management';
  return { level, may, settles: level >= LEVELS };
}
const startLevel = async (siteId, conn) =>
  ((await one(`SELECT gm_user_id FROM sites WHERE id = ?`, [siteId], conn))?.gm_user_id ? 1 : 2);

router.post('/:id/decide',
  validate(z.object({
    action: z.enum(['APPROVED', 'REJECTED', 'RETURNED']),
    // what this desk allows. Left out on an approval, it is what the claim
    // came in with; given, it may be less (or more, up to what was claimed)
    amount: z.coerce.number().min(0).optional(),
    note: z.string().trim().max(400).optional(),
  })),
  wrap(async (req, res) => {
    const e = await requireExpense(req.params.id);
    if (e.status !== 'SUBMITTED') {
      throw conflict(e.status === 'DRAFT'
        ? 'This claim has not been sent for approval yet'
        : `This claim is already ${e.status.toLowerCase()}`);
    }
    const desk = await deskFor(e, req.user);
    const level = desk.level;
    if (!desk.may) {
      throw conflict(`This claim is with ${DESK[level]} (level ${level} of ${LEVELS}): the GM, then Accounts, then Management`);
    }

    const claimed = Number(e.claimed_amount);
    const came = incoming(e);
    let approved = null;
    if (req.body.action === 'APPROVED') {
      approved = req.body.amount == null ? came : money(req.body.amount);
      if (approved > claimed + 0.004) {
        throw badRequest(
          `The site asked for ₹${money(claimed)}, so ₹${money(approved)} cannot be `
          + 'approved. Cutting a claim down is an approval; adding to it is a new claim.',
          { claimed });
      }
      if (approved <= 0) throw badRequest('Approving nothing is a rejection — say so, and give a reason');
    }

    // a claim that is cut, raised again, sent back or refused needs a reason:
    // the site, and the desks after this one, are going to ask
    const changed = req.body.action === 'APPROVED' && Math.abs(approved - came) > 0.004;
    const cut = req.body.action === 'APPROVED' && approved < claimed - 0.004;
    if ((req.body.action !== 'APPROVED' || changed) && !req.body.note) {
      throw badRequest(
        req.body.action === 'REJECTED' ? 'Say why it is refused'
          : req.body.action === 'RETURNED' ? 'Say what the site has to fix'
            : approved < came ? 'Say why it is cut down' : 'Say why it is raised back');
    }
    const who = { 1: 'the GM', 2: 'Accounts', 3: 'Management' }[level];

    // approved at the GM's or Accounts' desk: on to the next, not yet a cost
    if (req.body.action === 'APPROVED' && !desk.settles) {
      const col = level === 1 ? 'level1' : 'level2';
      await tx(async (conn) => {
        await run(
          `UPDATE site_expenses SET level = ?, ${col}_by = ?, ${col}_at = NOW(), ${col}_amount = ?, ${col}_note = ?
            WHERE id = ?`, [level + 1, req.user.id, approved, req.body.note || null, e.id], conn);
        await run(
          `INSERT INTO site_expense_events (expense_id, action, amount, user_id, note)
           VALUES (?, ?, ?, ?, ?)`, [e.id, `LEVEL${level}`, approved, req.user.id, req.body.note || null], conn);
        await log(conn, { entity: 'EXP', entityId: e.id, docNo: e.doc_no,
          action: `${cut ? 'Part approved' : 'Approved'} by ${who} (level ${level} of ${LEVELS})`,
          detail: `₹${money(claimed)} claimed, ₹${money(approved)} allowed · on to ${NEXT[level]}`,
          user: req.user });
      });
      return res.json({ ok: true, status: 'SUBMITTED', level: level + 1, levels: LEVELS, done: false,
        claimed, allowed: approved, approved: null, cost: 0, disallowed: 0, next: NEXT[level] });
    }

    const status = req.body.action;
    // approved as it came, without a word: the reason the desk before gave for its figure stands
    const why = req.body.note || (req.body.action === 'APPROVED' && !changed ? (e.level2_note || e.level1_note || null) : null);
    await tx(async (conn) => {
      await run(
        `UPDATE site_expenses
            SET status = ?, approved_amount = ?, decided_by = ?, decided_at = NOW(),
                decision_note = ?
          WHERE id = ?`,
        [status,
         req.body.action === 'APPROVED' ? approved : req.body.action === 'REJECTED' ? 0 : null,
         req.user?.id || null, why, e.id], conn);
      await run(
        `INSERT INTO site_expense_events (expense_id, action, amount, user_id, note)
         VALUES (?, ?, ?, ?, ?)`,
        [e.id, req.body.action, approved, req.user?.id || null, req.body.note || null], conn);
      await log(conn, {
        entity: 'EXP', entityId: e.id, docNo: e.doc_no,
        action: `${cut ? 'Part approved' : req.body.action === 'APPROVED' ? 'Approved'
          : req.body.action === 'REJECTED' ? 'Refused' : 'Sent back'} by ${who}`,
        detail: cut ? `₹${money(claimed)} claimed, ₹${money(approved)} allowed` : `₹${money(claimed)}`,
        user: req.user,
      });
    });

    const v = await one(`SELECT * FROM v_site_expense WHERE expense_id = ?`, [e.id]);
    res.json({
      ok: true, done: true, level, levels: LEVELS,
      status: v.status,
      outcome: v.outcome,
      claimed: Number(v.claimed_amount),
      approved: v.approved_amount == null ? null : Number(v.approved_amount),
      cost: Number(v.cost_amount),
      disallowed: Number(v.disallowed_amount),
    });
  })
);

/** A comment on a claim, without deciding it: the site, the GM, Accounts and Management talk on the claim. */
router.post('/:id/comment',
  validate(z.object({ note: z.string().trim().min(2, 'Write the comment').max(400) })),
  wrap(async (req, res) => {
    const e = await requireExpense(req.params.id);
    if (e.status === 'DRAFT' && Number(e.raised_by) !== Number(req.user?.id)) throw conflict('This claim is still a draft');
    await tx(async (conn) => {
      await run(`INSERT INTO site_expense_events (expense_id, action, user_id, note) VALUES (?, 'COMMENT', ?, ?)`,
        [e.id, req.user?.id || null, req.body.note], conn);
      await log(conn, { entity: 'EXP', entityId: e.id, docNo: e.doc_no, action: 'Commented',
        detail: req.body.note.slice(0, 200), user: req.user });
    });
    res.status(201).json({ ok: true });
  }));

/* ==================================================================
   Reading
   ================================================================== */
router.get('/',
  validate(z.object({
    branchId: z.coerce.number().int().positive().optional(),
    siteId: z.coerce.number().int().positive().optional(),
    categoryId: z.coerce.number().int().positive().optional(),
    status: z.enum(['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'RETURNED',
      'WAITING', 'MINE', 'ALL']).default('ALL'),
    from: DATE.optional(),
    to: DATE.optional(),
    q: z.string().trim().optional(),
    sort: z.enum(['recent', 'oldest', 'largest', 'waiting']).default('recent'),
    // the site's list: somebody else's draft is theirs until they send it
    ownDrafts: z.coerce.boolean().default(false),
    limit: z.coerce.number().int().min(1).max(500).default(200),
  }), 'query'),
  wrap(async (req, res) => {
    const q = req.query;
    const where = [];
    const params = [];
    if (q.siteId) { where.push('v.site_id = ?'); params.push(q.siteId); }
    else if (q.branchId) { where.push('v.branch_id = ?'); params.push(q.branchId); }
    if (q.categoryId) { where.push('v.category_id = ?'); params.push(q.categoryId); }
    if (q.from) { where.push('v.spent_on >= ?'); params.push(q.from); }
    if (q.to) { where.push('v.spent_on <= ?'); params.push(q.to); }
    if (q.q) {
      where.push('(v.doc_no LIKE ? OR v.description LIKE ? OR v.paid_to LIKE ? OR v.bill_no LIKE ?)');
      const like = `%${q.q}%`;
      params.push(like, like, like, like);
    }
    if (q.status === 'WAITING') where.push(`v.status = 'SUBMITTED'`);
    else if (q.status === 'MINE') {
      where.push(`v.status IN ('DRAFT','RETURNED')`);
    } else if (q.status !== 'ALL') { where.push('v.status = ?'); params.push(q.status); }
    if (q.ownDrafts) {
      where.push(`(v.status <> 'DRAFT' OR EXISTS (SELECT 1 FROM site_expenses x WHERE x.id = v.expense_id AND x.raised_by = ?))`);
      params.push(req.user?.id || 0);
    }

    const order = {
      recent: 'v.spent_on DESC, v.expense_id DESC',
      oldest: 'v.spent_on ASC, v.expense_id ASC',
      largest: 'v.claimed_amount DESC',
      waiting: 'v.days_waiting DESC, v.spent_on',
    }[q.sort];

    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = await many(
      `SELECT v.*, (SELECT x.raised_by FROM site_expenses x WHERE x.id = v.expense_id) AS raised_by,
              (SELECT x.level FROM site_expenses x WHERE x.id = v.expense_id) AS level,
              (SELECT x.level1_amount FROM site_expenses x WHERE x.id = v.expense_id) AS level1_amount,
              (SELECT x.level2_amount FROM site_expenses x WHERE x.id = v.expense_id) AS level2_amount,
              (SELECT COUNT(*) FROM site_expense_photos p WHERE p.expense_id = v.expense_id) AS photo_count,
              (SELECT u.name FROM sites s JOIN users u ON u.id = s.gm_user_id WHERE s.id = v.site_id) AS gm_name
         FROM v_site_expense v ${clause} ORDER BY ${order} LIMIT ${q.limit}`, params);

    const sums = await one(
      `SELECT COUNT(*) AS claims,
              COALESCE(SUM(v.claimed_amount), 0) AS claimed,
              COALESCE(SUM(v.cost_amount), 0)    AS approved,
              COALESCE(SUM(v.disallowed_amount), 0) AS disallowed,
              COALESCE(SUM(CASE WHEN v.status = 'SUBMITTED' THEN v.claimed_amount END), 0)
                AS waiting,
              COALESCE(SUM(v.status = 'SUBMITTED'), 0) AS waiting_count
         FROM v_site_expense v ${clause}`, params);

    res.json({
      rows,
      totals: {
        claims: Number(sums.claims),
        claimed: money(sums.claimed),
        approved: money(sums.approved),
        disallowed: money(sums.disallowed),
        waiting: money(sums.waiting),
        waitingCount: Number(sums.waiting_count),
      },
    });
  })
);

router.get('/:id', wrap(async (req, res) => {
  const head = await one(
    `SELECT v.*, (SELECT u.name FROM sites s JOIN users u ON u.id = s.gm_user_id WHERE s.id = v.site_id) AS gm_name
       FROM v_site_expense v WHERE v.expense_id = ?`, [req.params.id]);
  if (!head) throw notFound('No such expense');
  const events = await many(
    `SELECT ev.id, ev.action, ev.amount, ev.note, ev.created_at, ev.created_at AS at, u.name AS by_name, u.department AS dept
       FROM site_expense_events ev LEFT JOIN users u ON u.id = ev.user_id
      WHERE ev.expense_id = ? ORDER BY ev.id`, [head.expense_id]);
  const photos = await many(
    `SELECT name, mime AS type, data AS src, added_on AS at FROM site_expense_photos
      WHERE expense_id = ? ORDER BY sort_no, id`, [head.expense_id]);
  const own = await one(
    `SELECT e.raised_by, e.level, e.level1_at, e.level1_amount, e.level1_note, u.name AS level1_by_name,
            e.level2_at, e.level2_amount, e.level2_note, u2.name AS level2_by_name
       FROM site_expenses e LEFT JOIN users u ON u.id = e.level1_by LEFT JOIN users u2 ON u2.id = e.level2_by WHERE e.id = ?`, [head.expense_id]);
  res.json({
    head: { ...head, raised_by: own.raised_by, level: Number(own.level), levels: LEVELS, level1_by_name: own.level1_by_name,
      level1_at: own.level1_at, level1_amount: own.level1_amount == null ? null : Number(own.level1_amount), level1_note: own.level1_note,
      level2_by_name: own.level2_by_name, level2_at: own.level2_at, level2_amount: own.level2_amount == null ? null : Number(own.level2_amount), level2_note: own.level2_note },
    mine: Number(own.raised_by) === Number(req.user?.id),
    photos,
    events,
    canEdit: EDITABLE.includes(head.status),
    canDecide: head.status === 'SUBMITTED' && (await deskFor({ ...head, id: head.expense_id, level: own.level }, req.user)).may,
    canComment: head.status !== 'DRAFT',
    canWithdraw: head.status === 'SUBMITTED',
  });
}));

module.exports = router;
