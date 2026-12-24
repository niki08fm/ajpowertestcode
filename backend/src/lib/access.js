'use strict';
const { many, one } = require('../config/db');
const { forbidden } = require('./errors');
const { ttlCache } = require('./ttlCache');

/**
 * Who may do what, all of it in one file.
 *
 * A person's role is their department. There are two kinds:
 *
 *   OVERSEERS   Management and the General Manager. They see every
 *               department's work and change none of it — they do not
 *               raise an indent or issue material. What they write is a
 *               signature. Management also makes the logins.
 *               The GM sees only the projects they are GM of.
 *
 *   DEPARTMENTS Planning, Site, Store, Procurement, Billing. Each one
 *               writes its own documents and nobody else's. A Site
 *               person sees only the sites they are on, and only a
 *               site's store keeper issues its material.
 *
 *   PROJECT     The Project Manager does what a Site login does, on the
 *   MANAGER     projects they are project manager of — and signs the
 *               PRNs raised there by anybody else (lib/approvals.js).
 *
 * Three things are enforced here, on every request:
 *
 *   1. writes — a POST/PUT/PATCH/DELETE must match a rule for the role
 *   2. sites  — a site named in the path, query or body must be one the
 *               person can see
 *   3. rows   — a list sent back to a GM or Site person drops the rows
 *               of sites they cannot see
 *
 * Reads are otherwise open to anyone signed in: the store reads indents,
 * procurement reads the store's stock, and cutting those threads would
 * break screens without protecting anything. What each login is SHOWN
 * is the sidebar's job (frontend/src/access.js), and it follows the
 * same roles.
 */

const ROLES = {
  MANAGEMENT: 'Management',
  GM: 'General Manager',
  PLANNING: 'Planning',
  SITE: 'Site',
  PM: 'Project Manager',
  STORE: 'Store',
  PROCUREMENT: 'Procurement',
  BILLING: 'Billing',
  // reads the suppliers' invoices: the items on each at the rates agreed
  ACCOUNTS: 'Accounts',
};
const ALL_ROLES = Object.values(ROLES);
const OVERSEERS = [ROLES.MANAGEMENT, ROLES.GM];

/**
 * Writes. First match wins, so the narrow rules sit above the broad
 * ones — /boq/:id/decide is a signature, the rest of /boq is Planning.
 * A write that matches nothing is refused.
 */
const WRITES = [
  // your own session and password
  [/^\/auth\//, ALL_ROLES],
  // signatures — a PRN is also its project manager's to sign
  [/^\/indents\/\d+\/decide$/, [...OVERSEERS, ROLES.PM]],
  // an expense claim passes the GM, then Accounts, then Management; anyone on the way may comment
  [/^\/expenses\/\d+\/decide$/, [...OVERSEERS, ROLES.ACCOUNTS]],
  [/^\/expenses\/\d+\/comment$/, [...OVERSEERS, ROLES.ACCOUNTS, ROLES.SITE, ROLES.PM]],
  [/^\/(boq|indents|purchase-orders|bills|expenses)\/\d+\/decide$/, OVERSEERS],
  // a work order amendment is signed like the BOQ: the site's GM, then Management
  [/^\/boq\/amendments\/\d+\/decide$/, OVERSEERS],
  [/^\/comparisons\/\d+\/decide-approval$/, OVERSEERS],
  // logins
  [/^\/admin\//, [ROLES.MANAGEMENT]],

  // planning
  [/^\/(sites|work-orders|boq)(\/|$)/, [ROLES.PLANNING]],
  [/^\/masters\/clients/, [ROLES.PLANNING]],

  // site — a site answers a transfer request, and signs for what
  // arrives. The project manager does all of it on their projects.
  [/^\/transfers\/\d+\/decide$/, [ROLES.SITE, ROLES.PM]],
  // a site asks another site for material (TI); Procurement approves it first,
  // and whoever asked may take it back before anything is sent
  [/^\/transfers\/ask$/, [ROLES.SITE, ROLES.PM]],
  [/^\/transfers\/\d+\/approve$/, [ROLES.PROCUREMENT]],
  [/^\/transfers\/\d+\/cancel$/, [ROLES.SITE, ROLES.PM, ROLES.STORE, ROLES.PROCUREMENT]],
  [/^\/transfers\/site\/\d+\/reorder$/, [ROLES.SITE, ROLES.PM]],
  // a site signs for what comes to it; a central store for what another store sends it (ST, 6 Dec 2026)
  [/^\/challans\/\d+\/acknowledge$/, [ROLES.SITE, ROLES.PM, ROLES.STORE]],
  // Choosing another source for an approved PRN belongs to Procurement.
  [/^\/transfers$/, [ROLES.PROCUREMENT]],
  [/^\/(indents|consumption|expenses)(\/|$)/, [ROLES.SITE, ROLES.PM]],

  // store — and the sending site writes the challan for a transfer
  [/^\/challans(\/|$)/, [ROLES.STORE, ROLES.SITE, ROLES.PM]],
  [/^\/transfers(\/|$)/, [ROLES.STORE]],
  // an order delivered straight to a site is signed for at that site
  [/^\/purchase-orders\/\d+\/receipts$/, [ROLES.STORE, ROLES.SITE, ROLES.PM]],
  // site reconciliation and stock audit (REC): Billing raises it after a bill, the site counts,
  // the PM, the GM and Management sign the differences item by item (the route checks which)
  [/^\/recons$/, [ROLES.BILLING]],
  [/^\/recons\/\d+\/cancel$/, [ROLES.BILLING]],
  [/^\/recons\/\d+\/(count|submit)$/, [ROLES.SITE, ROLES.PM]],
  [/^\/recons\/\d+\/decide$/, [ROLES.PM, ROLES.GM, ROLES.MANAGEMENT]],
  // the supplier's invoice number, added to a goods receipt when the invoice comes after the goods
  [/^\/grns\/\d+\/invoice$/, [ROLES.STORE, ROLES.SITE, ROLES.PM, ROLES.PROCUREMENT, ROLES.ACCOUNTS]],
  // a new item: Planning adds one too, when a BOQ needs what the
  // master lacks. Changing an existing item stays with the store, except
  // its makes, which Planning keeps too.
  [/^\/items\/?$/, [ROLES.STORE, ROLES.PLANNING]],
  [/^\/items\/\d+\/makes$/, [ROLES.STORE, ROLES.PLANNING]],
  // an item's name, category, unit, type, GST, HSN and rate: Planning keeps the master with the store
  [/^\/items\/\d+$/, [ROLES.STORE, ROLES.PLANNING]],
  [/^\/(grns|store|items)(\/|$)/, [ROLES.STORE]],
  // damage and missing: Procurement checks, Management approves; the rest of the warehouse is the store's
  [/^\/storeops\/losses\/\d+\/check$/, [ROLES.PROCUREMENT]],
  [/^\/storeops\/losses\/\d+\/decide$/, [ROLES.MANAGEMENT]],
  [/^\/storeops(\/|$)/, [ROLES.STORE]],

  // procurement
  [/^\/(procurement|procure|comparisons|purchase-orders|suppliers)(\/|$)/, [ROLES.PROCUREMENT]],

  // RA bills: the site team prepares and sends; Billing, the GM and Management check, change, approve or send back
  [/^\/rabills$/, [ROLES.SITE, ROLES.PM, ROLES.BILLING]],
  [/^\/rabills\/\d+\/send$/, [ROLES.SITE, ROLES.PM]],
  [/^\/rabills\/\d+\/(approve|back)$/, [ROLES.BILLING, ROLES.GM, ROLES.MANAGEMENT]],
  [/^\/rabills\/\d+\/lines$/, [ROLES.SITE, ROLES.PM, ROLES.BILLING, ROLES.GM, ROLES.MANAGEMENT]],
  [/^\/rabills\/\d+$/, [ROLES.SITE, ROLES.PM, ROLES.BILLING]],

  // billing
  [/^\/bills(\/|$)/, [ROLES.BILLING]],
];

/** What a Site login that only keeps a store may not write (design/prototype: mustRole without KEEPER). */
const KEEPER_NOT = [/^\/rabills(\/|$)/, /^\/indents(\/|$)/, /^\/expenses(\/|$)/, /^\/transfers\/site\/\d+\/reorder$/, /^\/transfers\/ask$/];

/** Reads closed to everyone but the roles named. */
const READS = [
  [/^\/admin\//, [ROLES.MANAGEMENT]],
];

const allowed = (rules, path, role) => {
  const rule = rules.find(([re]) => re.test(path));
  return rule ? rule[1].includes(role) : null;
};

/** Is this write one the role may make? (Also sent to the browser.) */
const canWrite = (role, path) => allowed(WRITES, path, role) === true;

/**
 * The sites a person can see, as ids — or null for "every one".
 *
 * Stores are sites too (site_type STORE), and everybody sees every
 * store: a site's material comes from one, and the GM oversees store
 * stock and movement as much as the site's.
 */
const scopes = ttlCache(20000);

async function scopeOf(user) {
  const hit = scopes.get(user.id);
  if (hit) return hit;
  const role = user.department;
  const keeperP = many(
    `SELECT id FROM sites WHERE keeper_user_id = ? AND site_type = 'SITE'`, [user.id]);

  if (![ROLES.GM, ROLES.SITE, ROLES.PM].includes(role)) {
    const keeperOf = (await keeperP).map((r) => Number(r.id));
    return scopes.set(user.id, { siteIds: null, keeperOf });
  }

  // a project manager oversees the projects they manage, and reaches
  // any site they also work on the way a Site login would.
  // independent reads: one round trip's wait, not three
  const [keeperRows, own, stores, other] = await Promise.all([
    keeperP,
    role === ROLES.GM
      ? many(`SELECT id FROM sites WHERE gm_user_id = ? AND site_type = 'SITE'`, [user.id])
      : many(
        `SELECT id FROM sites
          WHERE site_type = 'SITE'
            AND (head_user_id = ? OR keeper_user_id = ? OR pm_user_id = ?
                 OR id IN (SELECT site_id FROM site_team WHERE user_id = ?))`,
        [user.id, user.id, user.id, user.id]),
    many(`SELECT id FROM sites WHERE site_type = 'STORE'`),
    // any part on a site besides keeping its store (Logins and access puts a
    // keeper on the site's team too, so a team place on a site they keep is theirs)
    role === ROLES.SITE
      ? many(`SELECT id FROM sites WHERE site_type = 'SITE'
                AND (head_user_id = ? OR pm_user_id = ?
                     OR (id IN (SELECT site_id FROM site_team WHERE user_id = ?) AND NOT (keeper_user_id <=> ?)))`,
      [user.id, user.id, user.id, user.id])
      : [],
  ]);
  const keeperOf = keeperRows.map((r) => Number(r.id));
  return scopes.set(user.id, {
    siteIds: new Set([...own, ...stores].map((r) => Number(r.id))),
    keeperOf,
    // a Site login that only keeps site stores (design/prototype: the KEEPER role)
    keeperOnly: role === ROLES.SITE && keeperOf.length > 0 && !other.length,
  });
}

/** Site ids a request names in its path. */
const PATH_SITES = [
  /^\/sites\/(\d+)$/,
  /^\/site-store\/(\d+)\//,
  /^\/progress\/site\/(\d+)(?:\/|$)/,
  /^\/consumption\/(?:issuable|returnable|people|holders)\/(\d+)$/,
  /^\/transfers\/site\/(\d+)\//,
  /^\/work-orders\/site\/(\d+)$/,
  /^\/bills\/sheet\/(\d+)$/,
  /^\/rabills\/sheet\/(\d+)$/,
];

function namedSites(req) {
  const ids = [];
  for (const re of PATH_SITES) {
    const m = re.exec(req.path);
    if (m) ids.push(Number(m[1]));
  }
  for (const src of [req.query, req.body]) {
    if (src && typeof src === 'object' && src.siteId != null && src.siteId !== '') {
      ids.push(Number(src.siteId));
    }
  }
  return ids.filter((n) => Number.isFinite(n) && n > 0);
}

/** Which site a row belongs to, if it says. */
const siteOfRow = (row, isSiteList) => {
  if (!row || typeof row !== 'object') return undefined;
  if (isSiteList) return row.id;
  return row.site_id ?? row.siteId ?? row.site?.id;
};

/**
 * Trim what goes back to someone who sees only some sites: a list loses
 * the rows of other sites, and a single document of another site is
 * refused outright.
 */
function filterBody(body, siteIds, path) {
  const isSiteList = path === '/sites' || path === '/sites/';
  const keep = (row) => {
    const id = siteOfRow(row, isSiteList);
    return id == null || siteIds.has(Number(id));
  };
  if (Array.isArray(body)) return body.filter(keep);
  if (body && typeof body === 'object') {
    if (Array.isArray(body.rows)) return { ...body, rows: body.rows.filter(keep) };
    const id = siteOfRow(body, false);
    if (id != null && !siteIds.has(Number(id))) return undefined;
  }
  return body;
}

/**
 * The middleware. Runs after authentication, so req.user is the person
 * who signed in.
 */
async function enforce(req, res, next) {
  try {
    const user = req.user;
    const role = user.department;
    const scope = await scopeOf(user);
    req.access = { role, ...scope };

    const write = req.method !== 'GET' && req.method !== 'HEAD';
    const verdict = allowed(write ? WRITES : READS, req.path, role);
    if (write && verdict !== true) {
      throw forbidden(OVERSEERS.includes(role)
        ? `${role} oversees this work; the department does it`
        : `A ${role} login cannot do this`);
    }
    if (!write && verdict === false) throw forbidden();

    // a site you are not on is not there
    if (scope.siteIds) {
      const outside = namedSites(req).filter((id) => !scope.siteIds.has(id));
      if (outside.length) throw forbidden('That site is not one of yours');
    }

    // a store keeper keeps the site store: receiving, issuing, taking back and
    // sending to another site. PRNs, reorders and expenses are the site team's.
    if (write && scope.keeperOnly && KEEPER_NOT.some((re) => re.test(req.path))) {
      throw forbidden('A store keeper keeps the site store; PRNs and expenses are the site team\'s');
    }

    // only the site's store keeper hands out its material
    if (write && req.path === '/consumption/issues') {
      const site = await one(`SELECT keeper_user_id, name FROM sites WHERE id = ?`, [req.body?.siteId]);
      if (site && Number(site.keeper_user_id) !== Number(user.id)) {
        throw forbidden(`Only the store keeper of ${site.name} can issue its material`);
      }
    }

    if (scope.siteIds && !write) {
      // read now: inside the module's own router req.path is rewritten
      const path = req.path;
      const send = res.json.bind(res);
      res.json = (body) => {
        if (res.statusCode >= 400) return send(body);
        const out = filterBody(body, scope.siteIds, path);
        if (out === undefined) {
          res.status(403);
          return send({ error: { code: 'FORBIDDEN', message: 'That belongs to a site that is not one of yours' } });
        }
        return send(out);
      };
    }
    next();
  } catch (err) { next(err); }
}

/** What the browser needs to draw the right screens. */
const describe = (user, scope) => ({
  role: user.department,
  overseer: OVERSEERS.includes(user.department),
  siteIds: scope.siteIds ? [...scope.siteIds] : null,
  keeperOf: scope.keeperOf,
  keeperOnly: !!scope.keeperOnly,
  // every write rule, in the server's order, with this login's verdict,
  // so a button asks the same question the server will. Only the
  // allowed patterns would not do: first match wins, and /indents/:id/decide
  // is caught by the approvals rule before the site's /indents rule.
  writes: (scope.keeperOnly ? KEEPER_NOT.map((re) => [re.source, false]) : [])
    .concat(WRITES.slice(1).map(([re, roles]) => [re.source, roles.includes(user.department)])),
});

module.exports = { ROLES, ALL_ROLES, OVERSEERS, WRITES, canWrite, scopeOf, enforce, describe };
