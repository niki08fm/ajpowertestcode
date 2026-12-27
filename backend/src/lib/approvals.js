'use strict';
const { many, one, run } = require('../config/db');
const { conflict, badRequest } = require('./errors');

/**
 * The approval chain: GM first, then Management.
 *
 * The PRN, the rate comparison, the purchase order, the work order
 * amendment and the bill pass through it. (The BOQ did until 27 Dec
 * 2026; now Planning locks it, and its old chains are only read.) They all pass
 * through it the same way, which is why it is written once here rather
 * than five times in five modules.
 *
 * The rules, all of them:
 *
 * 1. A document is submitted, and the chain opens at level 1.
 * 2. Level 1 is the GM of the document's site. A comparison belongs to
 *    a branch rather than a site, so its first level is Management too.
 * 3. Level 2 is Management.
 * 3a. A PRN's first signature is the site's project manager's
 *    (pm_first); the GM's when the project manager raised it or the
 *    site has none, so nobody approves their own. Management signs
 *    second, always (migration 054). Consumables PRNs are the same.
 *    The route is fixed when it is sent.
 * 3c. A project may have no GM (migration 055). Whoever it does not have
 *    is skipped and the next level signs directly: with neither a
 *    project manager to sign nor a GM, Management's is the only
 *    signature (levels = 1, pm_first = 0). Taken off the project while
 *    something waits on them, it moves on the same way (skipMissing).
 *    A central store never has a GM; its orders keep two signatures.
 * 3b. Before 27 Dec 2026 a PRN could need one signature only: the
 *    project manager's, or the GM's (gm_only). Those that were
 *    approved so keep levels = 1 and still read that way.
 * 4. Serial (28 Nov 2026): each level sees a document only once the
 *    level below has signed; Management never signs over the GM's head.
 *    One person signs both levels at once only when both are theirs —
 *    level 1 was routed to them as Management (the site's GM is a
 *    Management login, a comparison, or no GM behind it): decide with
 *    both: true, and the chain shows it was signed by one person. A GM
 *    signs level 1 only. Only active Management logins sign level 2.
 * 5. Either level may send it back. That ends the chain; the document
 *    returns to whoever raised it, and submitting again opens a fresh
 *    chain at level 1. A second signature is not kept in reserve.
 *
 * The chain never writes the document's status. It answers "is this
 * finished", and the module that owns the document decides what that
 * means for it — locked, approved, raised. That keeps the meaning of
 * every status where the rest of the code already looks for it.
 */

const TYPES = {
  BOQ:        { label: 'BOQ',             firstLevel: 'GM' },
  PRN:        { label: 'PRN',             firstLevel: 'GM' },
  PO:         { label: 'Purchase order',  firstLevel: 'GM' },
  BILL:       { label: 'Bill',            firstLevel: 'GM' },
  // the work order amendment (migration 050): quantity changes and new lines, with their BOQ items
  AMENDMENT:  { label: 'WO amendment',    firstLevel: 'GM' },
  // no single site behind it: procurement compares rates for whatever
  // is on the buy list, which may span several
  COMPARISON: { label: 'Rate comparison', firstLevel: 'MANAGEMENT' },
};

const LEVELS = 2;

/** Everyone who may sign as Management. */
const management = () =>
  many(`SELECT id, name FROM users WHERE department = 'Management' AND is_active = 1 ORDER BY id`);

/** The one signature is Management's: nobody on the project to sign before them (rule 3c). */
const managementOnly = (c) => Number(c.levels) === 1 && !Number(c.pm_first) && !Number(c.gm_only);

/** A project with no GM: level 1 is skipped. A store has none by nature, and is not a project. */
async function gmMissing(docType, siteId, conn) {
  if (TYPES[docType].firstLevel !== 'GM' || !siteId) return false;
  const site = await one(`SELECT site_type, gm_user_id FROM sites WHERE id = ?`, [siteId], conn);
  return site?.site_type === 'SITE' && !site.gm_user_id;
}

/** Does the site's project manager sign this PRN first? Not one they raised (rule 3a). */
async function pmSignsFirst(docType, siteId, raisedBy) {
  if (docType !== 'PRN' || !siteId) return false;
  const site = await one(`SELECT pm_user_id FROM sites WHERE id = ?`, [siteId]);
  return Boolean(site?.pm_user_id) && Number(site.pm_user_id) !== Number(raisedBy);
}

/**
 * Whose desk the chain is on now — 'PM', 'GM' or 'MANAGEMENT' — and
 * the user ids who may sign there.
 *
 * The project manager and the GM are each exactly one person, so those
 * levels are routed, not offered around. Management levels are open to
 * every active Management user, the one who signed level 1 included.
 */
async function route(chain) {
  const type = TYPES[chain.doc_type];
  const site = chain.site_id
    ? await one(`SELECT pm_user_id, gm_user_id FROM sites WHERE id = ?`, [chain.site_id])
    : null;

  if (Number(chain.level) === 1 && Number(chain.pm_first) && site?.pm_user_id) {
    return { desk: 'PM', ids: [Number(site.pm_user_id)] };
  }
  // a PRN sent to a project manager the site no longer has goes to its GM
  if (Number(chain.level) === 1 && type.firstLevel === 'GM' && !managementOnly(chain) && site?.gm_user_id) {
    return { desk: 'GM', ids: [Number(site.gm_user_id)] };
  }
  // No GM behind it — a central store has none, and a site may be
  // between GMs. Falling through to Management is not ideal, but a
  // chain nobody on earth can sign is worse: the document would sit
  // there for ever with no way to move it.
  return {
    desk: 'MANAGEMENT',
    ids: (await management()).map((u) => Number(u.id)),
  };
}

/** Who may sign this level, as a list of user ids. */
const approvers = async (chain) => (await route(chain)).ids;

/** Can this person sign it right now? */
async function canSign(chain, userId) {
  if (!chain || chain.status !== 'PENDING' || !userId) return false;
  return (await approvers(chain)).includes(Number(userId));
}

const chainOf = (docType, docId, conn) =>
  one(`SELECT * FROM approval_chains WHERE doc_type = ? AND doc_id = ?`, [docType, docId], conn);

/**
 * Open a chain, or reopen one that was sent back.
 *
 * Reopening resets it to level 1 and clears both signatures: a
 * document that has been changed since somebody signed it has not been
 * signed. It is the same row so that "this document's chain" stays one
 * thing, and the event log keeps every attempt.
 */
async function open(conn, { docType, docId, docNo, branchId, siteId, userId, raisedBy, note }) {
  if (!TYPES[docType]) throw badRequest(`${docType} does not go through approval`);
  const existing = await chainOf(docType, docId);
  // who raised it decides a PRN's route, so it is worked out afresh
  // every time it is sent — the site may have a new project manager
  // sent again, it is still the same project's: an order delivered to the
  // store keeps the site it was bought for
  const forSite = existing?.site_id || siteId;
  const pmFirst = await pmSignsFirst(docType, forSite, raisedBy ?? userId) ? 1 : 0;
  const levels = !pmFirst && await gmMissing(docType, forSite, conn) ? 1 : LEVELS;

  if (existing) {
    if (existing.status === 'PENDING') {
      throw conflict(`${docNo || existing.doc_no} is already waiting for approval`);
    }
    if (existing.status === 'APPROVED') {
      throw conflict(`${docNo || existing.doc_no} has already been approved`);
    }
    await run(
      `UPDATE approval_chains
          SET levels = ?, gm_only = 0, pm_first = ?, level = 1, status = 'PENDING', level1_by = NULL, level1_at = NULL,
              level2_by = NULL, level2_at = NULL, waiting_since = NOW(), raised_by = ?
        WHERE id = ?`, [levels, pmFirst, userId || null, existing.id], conn);
    await run(
      `INSERT INTO approval_chain_events (chain_id, level, action, user_id, note)
       VALUES (?, 1, 'SUBMITTED', ?, ?)`, [existing.id, userId || null, note || null], conn);
    return { ...existing, levels, gm_only: 0, pm_first: pmFirst, level: 1, status: 'PENDING' };
  }

  const r = await run(
    `INSERT INTO approval_chains
       (doc_type, doc_id, doc_no, branch_id, site_id, levels, pm_first, level, raised_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    [docType, docId, docNo, branchId, siteId || null, levels, pmFirst, userId || null], conn);
  await run(
    `INSERT INTO approval_chain_events (chain_id, level, action, user_id, note)
     VALUES (?, 1, 'SUBMITTED', ?, ?)`, [r.insertId, userId || null, note || null], conn);
  return chainOf(docType, docId, conn);
}

/**
 * Sign, or send back.
 *
 * Returns what the caller needs to know and nothing more: whether the
 * document is now finished with approval, and which level was just
 * signed — so the module can say "signed by the GM, now with
 * Management" rather than making the reader guess.
 */
async function decide(conn, { docType, docId, action, userId, note, enforce = true, both = false }) {
  const chain = await chainOf(docType, docId);
  if (!chain) throw conflict('This document was never submitted for approval');
  if (chain.status !== 'PENDING') {
    throw conflict(`This document is ${chain.status.toLowerCase()}, not waiting`);
  }
  // With no login, "who you are" is a dropdown, so this is a routing
  // rule rather than a security one — but signing twice yourself is
  // the one thing it will not let through even so.
  if (enforce && !userId) {
    throw conflict('An approval needs to know who is approving — sign in first');
  }
  if (enforce && !(await canSign(chain, userId))) {
    throw conflict('This is not yours to approve at this level');
  }

  const level = Number(chain.level);
  const levels = Number(chain.levels);

  if (action === 'RETURNED') {
    await run(`UPDATE approval_chains SET status = 'RETURNED', waiting_since = NOW() WHERE id = ?`,
      [chain.id], conn);
    await run(
      `INSERT INTO approval_chain_events (chain_id, level, action, user_id, note)
       VALUES (?, ?, 'RETURNED', ?, ?)`, [chain.id, level, userId || null, note || null], conn);
    return { done: false, returned: true, level, levels };
  }

  // both levels at once: a Management person signing level 1 who may also sign level 2
  if (both && level === 1 && levels === 2) {
    const next = { ...chain, level: 2, level1_by: userId };
    if (!(await approvers(next)).includes(Number(userId))) {
      throw conflict('Only Management may sign both levels — level 2 is theirs');
    }
    await run(
      `UPDATE approval_chains SET level1_by = ?, level1_at = NOW(), level2_by = ?, level2_at = NOW(),
              level = 2, status = 'APPROVED', waiting_since = NOW() WHERE id = ?`, [userId, userId, chain.id], conn);
    for (const lv of [1, 2]) {
      await run(
        `INSERT INTO approval_chain_events (chain_id, level, action, user_id, note)
         VALUES (?, ?, 'APPROVED', ?, ?)`, [chain.id, lv, userId, lv === 1 ? (note || null) : 'Signed both levels'], conn);
    }
    return { done: true, returned: false, level: 2, levels, both: true };
  }

  const last = level >= levels;
  await run(
    `UPDATE approval_chains
        SET ${level === 1 ? 'level1_by = ?, level1_at = NOW()' : 'level2_by = ?, level2_at = NOW()'},
            level = ?, status = ?, waiting_since = NOW()
      WHERE id = ?`,
    [userId || null, last ? level : level + 1, last ? 'APPROVED' : 'PENDING', chain.id], conn);
  await run(
    `INSERT INTO approval_chain_events (chain_id, level, action, user_id, note)
     VALUES (?, ?, 'APPROVED', ?, ?)`, [chain.id, level, userId || null, note || null], conn);

  return { done: last, returned: false, level, levels };
}

/**
 * The trail, for a document's own screen.
 *
 * `waitingOn` says which desk it is on — 'PM', 'GM' or 'MANAGEMENT' —
 * and `waitingOnNames` who is sitting at it, worked out by the same
 * route() the chain signs by, so a screen can say "with Kavya Reddy"
 * instead of leaving people to guess.
 * `canApprove` says whether the person looking (`userId`) is one of
 * them — a screen offers Approve to them and to nobody else.
 */
async function trail(docType, docId, userId) {
  const chain = await chainOf(docType, docId);
  // closed without a decision: a BOQ that was waiting when BOQs stopped needing approval
  if (!chain || chain.status === 'CLOSED') return null;
  const events = await many(
    `SELECT e.level, e.action, e.note, e.created_at, u.name AS by_name
       FROM approval_chain_events e LEFT JOIN users u ON u.id = e.user_id
      WHERE e.chain_id = ? ORDER BY e.created_at, e.id`, [chain.id]);

  const pending = chain.status === 'PENDING';
  let waitingOn = null;
  let waitingOnNames = [];
  let canApprove = false;
  let canBoth = false;
  if (pending) {
    const now = await route(chain);
    canApprove = Boolean(userId) && now.ids.includes(Number(userId));
    // a Management person at level 1 of two may sign both at once
    if (canApprove && Number(chain.level) === 1 && Number(chain.levels) === 2) {
      canBoth = (await route({ ...chain, level: 2, level1_by: userId })).ids.includes(Number(userId));
    }
    waitingOn = now.desk;
    waitingOnNames = now.ids.length
      ? (await many(`SELECT name FROM users WHERE id IN (?) ORDER BY name`, [now.ids])).map((u) => u.name)
      : [];
  }
  // every level, signed or not, with the person or people it belongs to,
  // so a reader sees at once how many are done, how many are left, and
  // whose they are
  const names = async (ids) => (ids.length
    ? (await many(`SELECT name FROM users WHERE id IN (?) ORDER BY name`, [ids])).map((u) => u.name)
    : []);
  const signer = async (id) => (id ? one(`SELECT name, department FROM users WHERE id = ?`, [id]) : null);
  const firstIsGm = TYPES[chain.doc_type].firstLevel === 'GM';
  const people = chain.site_id
    ? await one(
      `SELECT pu.name AS pm_name, gu.name AS gm_name FROM sites s
         LEFT JOIN users pu ON pu.id = s.pm_user_id
         LEFT JOIN users gu ON gu.id = s.gm_user_id
        WHERE s.id = ?`, [chain.site_id]) : null;
  const mgmt = (await management()).map((u) => Number(u.id));
  const steps = [];
  for (let lv = 1; lv <= Number(chain.levels); lv += 1) {
    const by = chain[`level${lv}_by`];
    const at = chain[`level${lv}_at`];
    // the same desks route() sends it to, named
    const pm = lv === 1 && Number(chain.pm_first) && people?.pm_name;
    const gm = !pm && lv === 1 && firstIsGm && !managementOnly(chain) && people?.gm_name;
    // signed by somebody the project no longer has: it still reads as theirs
    const s = await signer(by);
    const role = lv === 1 && ['Project Manager', 'General Manager'].includes(s?.department) ? s.department
      : pm ? 'Project Manager' : gm ? 'General Manager' : 'Management';
    const who = pm ? [people.pm_name] : gm ? [people.gm_name]
      : await names(mgmt);
    steps.push({
      level: lv, role, who,
      state: by ? 'APPROVED'
        : chain.status === 'RETURNED' && Number(chain.level) === lv ? 'RETURNED'
          : pending && Number(chain.level) === lv ? 'WAITING' : 'LATER',
      by: s?.name || null, at,
    });
  }

  return {
    status: chain.status,
    level: Number(chain.level),
    levels: Number(chain.levels),
    steps,
    approvedCount: steps.filter((st) => st.state === 'APPROVED').length,
    waitingSince: chain.waiting_since,
    waitingOn,
    waitingOnNames,
    canApprove,
    canBoth,
    // signed at both levels by the same person
    oneSigner: chain.status === 'APPROVED' && Number(chain.levels) === 2 && Number(chain.level1_by) === Number(chain.level2_by),
    events: events.map((e) => ({
      level: Number(e.level), action: e.action, note: e.note,
      by: e.by_name, at: e.created_at,
    })),
  };
}

/**
 * Send back one step (the RA bill, 28 Nov 2026): at level 2 the chain
 * goes back to level 1 — Management to the GM — with level 1's
 * signature cleared, since it is the GM's to look at again. At level 1
 * it is an ordinary send-back (decide RETURNED), to whoever raised it.
 */
async function stepBack(conn, { docType, docId, userId, note }) {
  const chain = await chainOf(docType, docId);
  if (!chain || chain.status !== 'PENDING') throw conflict('This document is not waiting for approval');
  if (!(await canSign(chain, userId))) throw conflict('This is not yours to send back at this level');
  if (Number(chain.level) < 2 || await gmMissing(docType, chain.site_id, conn)) return decide(conn, { docType, docId, action: 'RETURNED', userId, note });
  await run(
    `UPDATE approval_chains SET level = 1, level1_by = NULL, level1_at = NULL, waiting_since = NOW() WHERE id = ?`,
    [chain.id], conn);
  await run(
    `INSERT INTO approval_chain_events (chain_id, level, action, user_id, note)
     VALUES (?, 2, 'RETURNED', ?, ?)`, [chain.id, userId || null, note || null], conn);
  return { done: false, returned: false, back: true, level: 2, levels: Number(chain.levels) };
}

/**
 * A project lost its project manager or its GM: whatever was waiting on
 * them moves to the next one who signs — approval chains, expense claims
 * (Accounts comes after the GM) and the items of a stock audit.
 */
async function skipMissing(conn, siteId) {
  const site = await one(`SELECT site_type, pm_user_id, gm_user_id FROM sites WHERE id = ?`, [siteId], conn);
  if (site?.site_type !== 'SITE') return;
  const waiting = await many(
    `SELECT * FROM approval_chains WHERE site_id = ? AND status = 'PENDING' AND level = 1 AND levels = 2`, [siteId], conn);
  for (const c of waiting) {
    if (TYPES[c.doc_type].firstLevel !== 'GM') continue;
    const pmFirst = Number(c.pm_first) && site.pm_user_id ? 1 : 0;
    const levels = !pmFirst && !site.gm_user_id ? 1 : 2;
    if (pmFirst === Number(c.pm_first) && levels === 2) continue;
    await run(`UPDATE approval_chains SET pm_first = ?, levels = ?, waiting_since = NOW() WHERE id = ?`, [pmFirst, levels, c.id], conn);
  }
  const lines = (from, to) => run(
    `UPDATE site_recon_lines l JOIN site_recons r ON r.id = l.recon_id SET l.stage = ?
      WHERE r.site_id = ? AND r.status = 'OPEN' AND l.stage = ?`, [to, siteId, from], conn);
  if (!site.pm_user_id) await lines('PM', 'GM');
  if (!site.gm_user_id) {
    await lines('GM', 'MGMT');
    await run(`UPDATE site_expenses SET level = 2 WHERE site_id = ? AND status = 'SUBMITTED' AND level = 1`, [siteId], conn);
  }
}

/** Has this document cleared both levels? */
const isApproved = async (docType, docId) =>
  (await chainOf(docType, docId))?.status === 'APPROVED';

module.exports = { TYPES, LEVELS, open, decide, stepBack, chainOf, canSign, approvers, trail, isApproved, skipMissing, managementOnly };
