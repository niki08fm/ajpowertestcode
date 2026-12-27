'use strict';
const router = require('express').Router();
const { z } = require('zod');
const { many, one, run, tx } = require('../config/db');
const { validate, wrap } = require('../middleware/validate');
const { normKey, sortKey } = require('../lib/normKey');
const { nextSiteCode } = require('../lib/docNo');
const { log } = require('../lib/audit');
const { conflict, notFound, badRequest, forbidden } = require('../lib/errors');
const { skipMissing } = require('../lib/approvals');
const { ROLES } = require('../lib/access');

/**
 * Sites and stores are two different things and get two endpoints.
 *
 *   A SITE  is a project: client, project engineer (head), project
 *           manager, storekeeper, GM, team, dates, a work order and
 *           a BOQ.
 *   A STORE is a branch warehouse: none of that.
 *
 * They were one screen in the old system and every column was half
 * empty, which is why they are split here at the schema.
 */

const SELECT = `
  SELECT s.id, s.code, s.name, s.site_type, s.status, s.location, s.billing_address,
         s.start_date, s.target_completion, s.created_at,
         b.id AS branch_id, b.code AS branch_code, b.name AS branch_name,
         c.id AS client_id, c.name AS client_name,
         hu.id AS head_id, hu.name AS head_name,
         pu.id AS pm_id, pu.name AS pm_name,
         ku.id AS keeper_id, ku.name AS keeper_name,
         gu.id AS gm_id, gu.name AS gm_name,
         wo.id AS wo_id, wo.doc_no AS wo_doc_no, wo.client_wo_no,
         wv.wo_value, wv.line_count AS wo_line_count,
         bq.id AS boq_id, bq.doc_no AS boq_doc_no,
         vb.state AS boq_state, vb.prepared_count, vb.wo_line_count AS boq_wo_lines,
         vb.over_line_count, vb.worst_over_pct,
         (SELECT COUNT(*) FROM site_team st WHERE st.site_id = s.id) AS team_count
    FROM sites s
    JOIN branches b ON b.id = s.branch_id
    LEFT JOIN clients c ON c.id = s.client_id
    LEFT JOIN users hu  ON hu.id = s.head_user_id
    LEFT JOIN users pu  ON pu.id = s.pm_user_id
    LEFT JOIN users ku  ON ku.id = s.keeper_user_id
    LEFT JOIN users gu  ON gu.id = s.gm_user_id
    LEFT JOIN work_orders wo ON wo.site_id = s.id
    LEFT JOIN v_work_order_value wv ON wv.work_order_id = wo.id
    LEFT JOIN boqs bq ON bq.site_id = s.id
    LEFT JOIN v_boq_status vb ON vb.boq_id = bq.id`;

const shape = (r) => ({
  id: r.id, code: r.code, name: r.name, type: r.site_type, status: r.status,
  location: r.location, billingAddress: r.billing_address,
  startDate: r.start_date, targetCompletion: r.target_completion,
  branch: { id: r.branch_id, code: r.branch_code, name: r.branch_name },
  client: r.client_id ? { id: r.client_id, name: r.client_name } : null,
  // the project engineer: still `head` in the schema and on the wire
  head: r.head_id ? { id: r.head_id, name: r.head_name } : null,
  pm: r.pm_id ? { id: r.pm_id, name: r.pm_name } : null,
  keeper: r.keeper_id ? { id: r.keeper_id, name: r.keeper_name } : null,
  gm: r.gm_id ? { id: r.gm_id, name: r.gm_name } : null,
  teamCount: r.team_count,
  workOrder: r.wo_id
    ? { id: r.wo_id, docNo: r.wo_doc_no, clientWoNo: r.client_wo_no, value: r.wo_value, lineCount: r.wo_line_count }
    : null,
  boq: r.boq_id
    ? { id: r.boq_id, docNo: r.boq_doc_no, state: r.boq_state,
        prepared: r.prepared_count, ofLines: r.boq_wo_lines,
        overLines: r.over_line_count, worstOverPct: r.worst_over_pct }
    : null,
});

/* ------------------------------------------------------------ sites */
router.get('/',
  validate(z.object({
    branchId: z.coerce.number().int().positive().optional(),
    includeClosed: z.coerce.boolean().default(false),
  }), 'query'),
  wrap(async (req, res) => {
    const where = [`s.site_type = 'SITE'`];
    const params = [];
    if (req.query.branchId) { where.push('s.branch_id = ?'); params.push(req.query.branchId); }
    if (!req.query.includeClosed) where.push(`s.status <> 'CLOSED'`);
    const rows = await many(`${SELECT} WHERE ${where.join(' AND ')} ORDER BY s.name`, params);
    res.json(rows.map(shape));
  })
);

/**
 * The site page (design/prototype: Site): where the site stands, the
 * material flow from estimate to bill, the BOQ's approval, and how many
 * PRNs, amendments, BOQ changes and log entries there are. Money only
 * for the logins that see contract values; everyone else gets shares.
 */
const SEES_CONTRACT = [ROLES.MANAGEMENT, ROLES.GM, ROLES.PLANNING, ROLES.BILLING];
router.get('/:id/overview', wrap(async (req, res) => {
  const site = await one(
    `SELECT s.id, wo.id AS wo_id, b.id AS boq_id, b.status AS boq_status, v.state AS boq_state,
            v.prepared_count, v.wo_line_count, v.over_line_count, v.worst_over_pct
       FROM sites s
       LEFT JOIN work_orders wo ON wo.site_id = s.id
       LEFT JOIN boqs b ON b.work_order_id = wo.id
       LEFT JOIN v_boq_status v ON v.boq_id = b.id
      WHERE s.id = ? AND s.site_type = 'SITE'`, [req.params.id]);
  if (!site) throw notFound('No such site');
  const sid = Number(site.id);
  const N = (x) => Number(x) || 0;
  const [money, flow, cons, draft, counts] = await Promise.all([
    one(`SELECT SUM(original_value) AS contract, SUM(contract_value) AS est,
                SUM(LEAST(indented_qty, boq_qty) * rate) AS ind, SUM(billed_value) AS billed
           FROM v_billing_line WHERE site_id = ?`, [sid]),
    one(`SELECT SUM(f.indented_qty) AS indented, SUM(f.at_site_qty) AS at_site,
                SUM(LEAST(f.indented_qty, f.committed_qty + f.from_stock_qty)) AS arranged,
                SUM(LEAST(f.indented_qty, f.in_transit_qty + f.at_site_qty)) AS sent,
                SUM(f.to_decide_qty) AS to_decide, SUM(f.in_transit_qty) AS in_transit
           FROM v_indent_item_flow f JOIN indents i ON i.id = f.indent_id
          WHERE i.site_id = ? AND i.status = 'APPROVED' AND i.kind = 'DEMAND'`, [sid]),
    one(`SELECT SUM(consumed_qty) AS consumed FROM v_site_consumption WHERE site_id = ?`, [sid]),
    one(`SELECT id, JSON_LENGTH(lines_json) AS n, updated_at FROM work_order_drafts WHERE site_id = ? ORDER BY id DESC LIMIT 1`, [sid]),
    one(`SELECT
           (SELECT COUNT(*) FROM indents WHERE site_id = ? AND kind IN ('DEMAND', 'CONSUMABLE') AND status <> 'DRAFT') AS prns,
           (SELECT COUNT(*) FROM indents WHERE site_id = ? AND kind IN ('DEMAND', 'CONSUMABLE') AND status IN ('SUBMITTED','RETURNED')) AS prns_waiting,
           (SELECT COUNT(*) FROM bills WHERE site_id = ? AND status = 'RAISED') AS bills,
           (SELECT COUNT(*) FROM boq_amendments WHERE boq_id = ?) AS amendments,
           (SELECT COUNT(*) FROM audit_log WHERE entity = 'BOQ' AND entity_id = ?) AS boq_changes`,
    [sid, sid, sid, site.boq_id || 0, site.boq_id || 0]),
  ]);
  const approval = site.boq_id ? await require('../lib/approvals').trail('BOQ', site.boq_id, req.user?.id) : null;
  const stage = !site.wo_id ? 'NOWO' : !site.boq_id ? 'NOBOQ'
    : site.boq_state === 'AMENDMENT_DUE' ? 'AMEND'
      : site.boq_status === 'LOCKED' ? 'LOCKED'
        : site.boq_status === 'SUBMITTED' ? 'SUBMITTED'
          : approval?.status === 'RETURNED' ? 'RETURNED' : 'DRAFT';
  // received and consumed follow the PRNs' quantities; their value is the
  // indented value in the same proportion
  const ind = N(money?.ind);
  const rxShare = N(flow?.indented) ? Math.min(1, N(flow.at_site) / N(flow.indented)) : 0;
  const consShare = N(flow?.at_site) ? Math.min(1, N(cons?.consumed) / N(flow.at_site)) : 0;
  const rx = ind * rxShare; const consumed = rx * consShare;
  const sees = SEES_CONTRACT.includes(req.user?.department);
  const v = (x) => (sees ? Math.round(x * 100) / 100 : null);
  const returned = approval?.events?.filter((e) => e.action === 'RETURNED').pop() || null;
  res.json({
    stage,
    boq: site.boq_id ? {
      id: site.boq_id, status: site.boq_status, prepared: N(site.prepared_count), ofLines: N(site.wo_line_count),
      overLines: N(site.over_line_count), worstOverPct: N(site.worst_over_pct),
    } : null,
    approval: approval ? {
      status: approval.status, level: approval.level, levels: approval.levels, waitingOnNames: approval.waitingOnNames,
      returned: returned ? { by: returned.by, at: returned.at, note: returned.note } : null,
    } : null,
    draft: draft ? { id: draft.id, lines: N(draft.n), at: draft.updated_at } : null,
    seesMoney: sees,
    money: { contract: v(N(money?.contract)), est: v(N(money?.est)), ind: v(ind), rx: v(rx), consumed: v(consumed), billed: v(N(money?.billed)) },
    // shares, for every login
    pct: {
      ind: N(money?.est) ? Math.round((ind / N(money.est)) * 100) : 0,
      rx: Math.round(rxShare * 100),
      consumed: Math.round(consShare * 100),
      billed: ind ? Math.round((N(money?.billed) / ind) * 100) : 0,
    },
    counts: { prns: N(counts.prns), amendments: N(counts.amendments), boqChanges: N(counts.boq_changes) },
    // each department's share of the work, for the site page's progress list (quantities of the approved PRNs)
    dept: {
      prnsWaiting: N(counts.prns_waiting),
      bills: N(counts.bills),
      arranged: N(flow?.indented) ? Math.round(Math.min(1, N(flow.arranged) / N(flow.indented)) * 100) : 0,
      sent: N(flow?.indented) ? Math.round(Math.min(1, N(flow.sent) / N(flow.indented)) * 100) : 0,
      toDecide: Math.round(N(flow?.to_decide) * 1000) / 1000,
      inTransit: Math.round(N(flow?.in_transit) * 1000) / 1000,
    },
  });
}));

/** Everything that happened on a site, newest first, from the audit log. */
router.get('/:id/log', wrap(async (req, res) => {
  const sid = Number(req.params.id);
  const rows = await many(
    `SELECT a.id, a.entity, a.doc_no, a.action, a.detail, a.created_at, u.name AS by_name
       FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
      WHERE (a.entity = 'SITE' AND a.entity_id = ?)
         OR (a.entity IN ('WO', 'WO_DRAFT') AND a.entity_id IN (SELECT id FROM work_orders WHERE site_id = ?))
         OR (a.entity = 'BOQ' AND a.entity_id IN (SELECT id FROM boqs WHERE site_id = ?))
         OR (a.entity IN ('INDENT', 'PRN') AND a.entity_id IN (SELECT id FROM indents WHERE site_id = ?))
         OR (a.entity = 'DC' AND a.entity_id IN (SELECT id FROM delivery_challans WHERE to_site_id = ?))
         OR (a.entity = 'EXP' AND a.entity_id IN (SELECT id FROM site_expenses WHERE site_id = ?))
         OR (a.entity = 'RA' AND a.entity_id IN (SELECT id FROM bills WHERE site_id = ?))
         OR (a.entity = 'TR' AND a.entity_id IN (SELECT id FROM transfer_requests WHERE to_site_id = ? OR from_site_id = ?))
         OR (a.entity = 'CON' AND a.entity_id IN (SELECT id FROM consumptions WHERE site_id = ?))
         OR (a.entity = 'RET' AND a.entity_id IN (SELECT id FROM stock_returns WHERE site_id = ?))
      ORDER BY a.created_at DESC, a.id DESC LIMIT 500`,
    [sid, sid, sid, sid, sid, sid, sid, sid, sid, sid, sid]);
  const AREA = { SITE: 'Site', WO: 'Site', WO_DRAFT: 'Site', BOQ: 'BOQ', INDENT: 'PRN', PRN: 'PRN', DC: 'Delivery', EXP: 'Expense', RA: 'Billing', TR: 'Transfer', CON: 'Site', RET: 'Site' };
  res.json(rows.map((r) => ({ id: r.id, area: AREA[r.entity] || 'Site', doc: r.doc_no, what: r.action, note: r.detail, by: r.by_name, at: r.created_at })));
}));

router.get('/:id', wrap(async (req, res) => {
  const r = await one(`${SELECT} WHERE s.id = ?`, [req.params.id]);
  if (!r) throw notFound('No such site');
  const team = await many(
    `SELECT u.id, u.name, u.department FROM site_team st
       JOIN users u ON u.id = st.user_id WHERE st.site_id = ? ORDER BY u.name`,
    [req.params.id]
  );
  res.json({ ...shape(r), team });
}));

const siteFields = z.object({
  name: z.string().trim().min(3).max(180),
  branchId: z.coerce.number().int().positive(),
  clientId: z.coerce.number().int().positive(),
  headUserId: z.coerce.number().int().positive(),
  // null: the project has none, and its approvals skip that level
  pmUserId: z.coerce.number().int().positive().nullable().optional(),
  keeperUserId: z.coerce.number().int().positive(),
  gmUserId: z.coerce.number().int().positive().nullable(),
  location: z.string().trim().max(300).optional(),
  billingAddress: z.string().trim().max(500).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  targetCompletion: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  team: z.array(z.coerce.number().int().positive()).max(30).default([]),
});
// .refine returns an effects wrapper with no .partial(), so keep the plain
// object around for PATCH and add the rule on top of it for POST
const datesMakeSense = (v) =>
  !v.startDate || !v.targetCompletion || v.targetCompletion >= v.startDate;
const DATE_MSG = { message: 'Completion cannot be before the start date', path: ['targetCompletion'] };
const siteBody = siteFields.refine(datesMakeSense, DATE_MSG);
// an edit says why, and the reason goes into the site's audit trail
const sitePatch = siteFields.partial()
  .extend({ reason: z.string().trim().max(300).optional() })
  .refine(datesMakeSense, DATE_MSG);

/**
 * A project manager signs the site's PRNs, and only a Project Manager
 * login may sign them (lib/access.js) — so anybody else named here
 * would leave the site's PRNs with nobody able to approve them.
 */
async function mustBeProjectManager(userId) {
  if (!userId) return;
  const u = await one(`SELECT name, department FROM users WHERE id = ? AND is_active = 1`, [userId]);
  if (!u) throw badRequest('That project manager has no active login');
  if (u.department !== ROLES.PM) {
    throw badRequest(`${u.name} is a ${u.department} login — the project manager has to be a Project Manager login`);
  }
}

router.post('/', validate(siteBody), wrap(async (req, res) => {
  const b = req.body;
  const key = normKey(b.name);
  const clash = await one(`SELECT id, code, name FROM sites WHERE norm_key = ?`, [key]);
  if (clash) throw conflict(`Already on the list as ${clash.code} — ${clash.name}`, { siteId: clash.id });

  const client = await one(`SELECT id FROM clients WHERE id = ? AND branch_id = ?`, [b.clientId, b.branchId]);
  if (!client) throw badRequest('That client is not in that branch');
  await mustBeProjectManager(b.pmUserId);

  const out = await tx(async (conn) => {
    const code = await nextSiteCode(conn, 'SITE');
    const r = await run(
      `INSERT INTO sites (code, name, norm_key, sort_key, site_type, branch_id, client_id,
                          head_user_id, pm_user_id, keeper_user_id, gm_user_id, location, billing_address,
                          start_date, target_completion, created_by)
       VALUES (?, ?, ?, ?, 'SITE', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [code, b.name, key, sortKey(b.name), b.branchId, b.clientId, b.headUserId, b.pmUserId || null,
       b.keeperUserId, b.gmUserId || null, b.location || null, b.billingAddress || null, b.startDate || null,
       b.targetCompletion || null, req.user?.id || null], conn
    );
    for (const uid of new Set(b.team)) {
      if ([b.headUserId, b.pmUserId, b.keeperUserId, b.gmUserId].includes(uid)) continue;
      await run(`INSERT IGNORE INTO site_team (site_id, user_id) VALUES (?, ?)`, [r.insertId, uid], conn);
    }
    await log(conn, { entity: 'SITE', entityId: r.insertId, docNo: code, action: 'Created', detail: b.name, user: req.user });
    return { id: r.insertId, code };
  });
  res.status(201).json({ ...out, name: b.name });
}));

router.patch('/:id', validate(sitePatch), wrap(async (req, res) => {
  const b = req.body;
  const site = await one(`SELECT * FROM sites WHERE id = ? AND site_type = 'SITE'`, [req.params.id]);
  if (!site) throw notFound('No such site');
  if (b.name) {
    const clash = await one(`SELECT id, code FROM sites WHERE norm_key = ? AND id <> ?`, [normKey(b.name), site.id]);
    if (clash) throw conflict(`Already on the list as ${clash.code}`);
  }
  await mustBeProjectManager(b.pmUserId);
  if (b.gmUserId !== undefined && Number(b.gmUserId || 0) !== Number(site.gm_user_id || 0) && req.user?.department === ROLES.GM) {
    throw forbidden('Only Planning can change the GM');
  }
  await tx(async (conn) => {
    await run(
      `UPDATE sites SET name = COALESCE(?, name), norm_key = COALESCE(?, norm_key), sort_key = COALESCE(?, sort_key),
              client_id = COALESCE(?, client_id), head_user_id = COALESCE(?, head_user_id),
              pm_user_id = IF(?, ?, pm_user_id),
              keeper_user_id = COALESCE(?, keeper_user_id), gm_user_id = IF(?, ?, gm_user_id),
              location = COALESCE(?, location),
              billing_address = COALESCE(?, billing_address), start_date = COALESCE(?, start_date),
              target_completion = COALESCE(?, target_completion)
        WHERE id = ?`,
      [b.name ?? null, b.name ? normKey(b.name) : null, b.name ? sortKey(b.name) : null,
       b.clientId ?? null, b.headUserId ?? null, b.pmUserId === undefined ? 0 : 1, b.pmUserId ?? null, b.keeperUserId ?? null, b.gmUserId === undefined ? 0 : 1, b.gmUserId ?? null, b.location ?? null,
       b.billingAddress ?? null, b.startDate ?? null, b.targetCompletion ?? null, site.id], conn
    );
    if (b.pmUserId === null || b.gmUserId === null) await skipMissing(conn, site.id);
    if (b.team) {
      await run(`DELETE FROM site_team WHERE site_id = ?`, [site.id], conn);
      for (const uid of new Set(b.team)) {
        await run(`INSERT IGNORE INTO site_team (site_id, user_id) VALUES (?, ?)`, [site.id, uid], conn);
      }
    }
    await log(conn, { entity: 'SITE', entityId: site.id, docNo: site.code, action: 'Edited',
      detail: `${b.name || site.name}${b.reason ? ` · ${b.reason}` : ''}`, user: req.user });
  });
  res.json({ ok: true });
}));

/* ----------------------------------------------------------- stores */
router.get('/stores/list',
  validate(z.object({ branchId: z.coerce.number().int().positive().optional() }), 'query'),
  wrap(async (req, res) => {
    const rows = await many(
      `${SELECT} WHERE s.site_type = 'STORE' ${req.query.branchId ? 'AND s.branch_id = ?' : ''} ORDER BY s.name`,
      req.query.branchId ? [req.query.branchId] : []
    );
    // how many items each store holds, from the ledger
    const held = await many(
      `SELECT site_id, COUNT(*) AS n FROM (
         SELECT site_id, item_id, SUM(qty) AS q FROM stock_movements
          WHERE site_id IN (?) GROUP BY site_id, item_id HAVING q > 0.0005) x
        GROUP BY site_id`, [rows.length ? rows.map((r) => r.id) : [0]]);
    const H = new Map(held.map((h) => [Number(h.site_id), Number(h.n)]));
    const ids = rows.length ? rows.map((r) => r.id) : [0];
    // what it holds, by category; the sites it has sent to or is told to
    // send to; and the PRNs it still has material to send for
    const [cats, served, toSend] = await Promise.all([
      many(`SELECT x.site_id, COALESCE(c.name, 'Other') AS cat, COUNT(*) AS n FROM (
              SELECT site_id, item_id, SUM(qty) AS q FROM stock_movements
               WHERE site_id IN (?) GROUP BY site_id, item_id HAVING q > 0.0005) x
              JOIN items i ON i.id = x.item_id LEFT JOIN item_categories c ON c.id = i.category_id
             GROUP BY x.site_id, c.name ORDER BY n DESC`, [ids]),
      many(`SELECT DISTINCT y.store_id, s.id, s.name, (b.status = 'LOCKED') AS live FROM (
              SELECT from_site_id AS store_id, to_site_id AS site_id FROM delivery_challans WHERE from_site_id IN (?)
              UNION SELECT store_id, site_id FROM dispatch_instructions WHERE store_id IN (?)) y
              JOIN sites s ON s.id = y.site_id AND s.site_type = 'SITE'
              LEFT JOIN work_orders w ON w.site_id = s.id LEFT JOIN boqs b ON b.work_order_id = w.id
             ORDER BY s.name`, [ids, ids]),
      many(`SELECT store_id, COUNT(DISTINCT indent_id) AS n FROM v_instruction_status
             WHERE store_id IN (?) AND qty - COALESCE(dispatched_qty, 0) > 0.0005 GROUP BY store_id`, [ids]),
    ]);
    const by = (list, id) => list.filter((x) => Number(x.site_id ?? x.store_id) === Number(id));
    const T = new Map(toSend.map((t) => [Number(t.store_id), Number(t.n)]));
    res.json(rows.map((r) => ({
      ...shape(r), stockLines: H.get(Number(r.id)) || 0,
      byCategory: by(cats, r.id).map((c) => ({ name: c.cat, n: Number(c.n) })),
      sites: served.filter((x) => Number(x.store_id) === Number(r.id)).map((x) => ({ id: x.id, name: x.name, live: !!Number(x.live) })),
      prnsToSend: T.get(Number(r.id)) || 0,
    })));
  })
);

router.post('/stores',
  validate(z.object({
    name: z.string().trim().min(3).max(180),
    branchId: z.coerce.number().int().positive(),
    keeperUserId: z.coerce.number().int().positive().optional(),
    location: z.string().trim().max(300).optional(),
  })),
  wrap(async (req, res) => {
    const b = req.body;
    const key = normKey(b.name);
    const clash = await one(`SELECT id, code, name FROM sites WHERE norm_key = ?`, [key]);
    if (clash) throw conflict(`Already on the list as ${clash.code} — ${clash.name}`);
    const out = await tx(async (conn) => {
      const code = await nextSiteCode(conn, 'STORE');
      const r = await run(
        `INSERT INTO sites (code, name, norm_key, sort_key, site_type, branch_id, keeper_user_id, location, created_by)
         VALUES (?, ?, ?, ?, 'STORE', ?, ?, ?, ?)`,
        [code, b.name, key, sortKey(b.name), b.branchId, b.keeperUserId || null, b.location || null,
         req.user?.id || null], conn
      );
      await log(conn, { entity: 'STORE', entityId: r.insertId, docNo: code, action: 'Created', detail: b.name, user: req.user });
      return { id: r.insertId, code };
    });
    res.status(201).json({ ...out, name: b.name });
  })
);

/* Editing a store: its name, branch, store keeper and where it is (Planning keeps the store list).
   The branch of a store that already holds stock stays as it is. */
router.patch('/stores/:id',
  validate(z.object({
    name: z.string().trim().min(3).max(180).optional(),
    branchId: z.coerce.number().int().positive().optional(),
    keeperUserId: z.coerce.number().int().positive().nullable().optional(),
    location: z.string().trim().max(300).optional().or(z.literal('')),
  })),
  wrap(async (req, res) => {
    const b = req.body;
    const st = await one(`SELECT * FROM sites WHERE id = ? AND site_type = 'STORE'`, [req.params.id]);
    if (!st) throw notFound('No such store');
    if (b.name) {
      const clash = await one(`SELECT id, code, name FROM sites WHERE norm_key = ? AND id <> ?`, [normKey(b.name), st.id]);
      if (clash) throw conflict(`Already on the list as ${clash.code} — ${clash.name}`);
    }
    if (b.branchId && b.branchId !== st.branch_id) {
      const held = await one(`SELECT COUNT(*) AS n FROM stock_movements WHERE site_id = ?`, [st.id]);
      if (Number(held.n) > 0) throw conflict(`${st.name} already has stock movements, so its branch cannot be changed.`);
      const br = await one(`SELECT id FROM branches WHERE id = ?`, [b.branchId]);
      if (!br) throw badRequest('No such branch');
    }
    if (b.keeperUserId) {
      const u = await one(`SELECT id FROM users WHERE id = ?`, [b.keeperUserId]);
      if (!u) throw badRequest('No such person');
    }
    await tx(async (conn) => {
      await run(
        `UPDATE sites SET name = COALESCE(?, name), norm_key = COALESCE(?, norm_key), sort_key = COALESCE(?, sort_key),
                branch_id = COALESCE(?, branch_id), keeper_user_id = ?, location = ?
          WHERE id = ?`,
        [b.name ?? null, b.name ? normKey(b.name) : null, b.name ? sortKey(b.name) : null, b.branchId ?? null,
         b.keeperUserId === undefined ? st.keeper_user_id : b.keeperUserId,
         b.location === undefined ? st.location : (b.location || null), st.id], conn);
      await log(conn, { entity: 'STORE', entityId: st.id, docNo: st.code, action: 'Edited', detail: b.name || st.name, user: req.user });
    });
    res.json({ ok: true, id: st.id });
  })
);

module.exports = router;
