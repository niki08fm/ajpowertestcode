'use strict';
const { many, one, run } = require('../config/db');
const { conflict, badRequest } = require('./errors');

/**
 * The approval chain: GM first, then Management.
 *
 * Five documents pass through it — the BOQ, the PRN, the rate
 * comparison, the purchase order and the bill — and they all pass
 * through it the same way, which is why it is written once here rather
 * than five times in five modules.
 *
 * The rules, all of them:
 *
 * 1. A document is submitted, and the chain opens at level 1.
 * 2. Level 1 is the GM of the document's site. A comparison belongs to
 *    a branch rather than a site, so its first level is Management too.
 * 3. Level 2 is Management.
 * 3a. The PRN is the exception. Raised by anybody but the site's
 *    project manager, it is the project manager's to approve and
 *    nobody else's: one level, and that is the end of it. Raised by
 *    the project manager themselves, or on a site that has none, it
 *    goes the GM and then Management like everything else — so nobody
 *    approves their own. The route is fixed when it is sent.
 * 4. The same person may not sign both levels. A GM is management —
 *    that is why the rule is about the person and not the department,
 *    and without it a site whose GM is also the management signatory
 *    would have one signature wearing two hats.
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
  // no single site behind it: procurement compares rates for whatever
  // is on the buy list, which may span several
  COMPARISON: { label: 'Rate comparison', firstLevel: 'MANAGEMENT' },
};

const LEVELS = 2;

/** Everyone who may sign as Management. */
const management = () =>
  many(`SELECT id, name FROM users WHERE department = 'Management' ORDER BY id`);

/**
 * How many levels a document gets, decided when it is sent (rule 3a).
 * Only a PRN ever gets one: raised on a site with a project manager, by
 * somebody who is not that project manager.
 */
async function levelsFor(docType, siteId, raisedBy) {
  if (docType !== 'PRN' || !siteId) return LEVELS;
  const site = await one(`SELECT pm_user_id FROM sites WHERE id = ?`, [siteId]);
  return site?.pm_user_id && Number(site.pm_user_id) !== Number(raisedBy) ? 1 : LEVELS;
}

/** The one-level chain: a PRN that went to its project manager. */
const toProjectManager = (chain) => chain.doc_type === 'PRN' && Number(chain.levels) === 1;

/**
 * Whose desk the chain is on now — 'PM', 'GM' or 'MANAGEMENT' — and
 * the user ids who may sign there.
 *
 * The project manager and the GM are each exactly one person, so those
 * levels are routed, not offered around. Management levels are open to
 * any Management user except whoever has already signed this document.
 */
async function route(chain) {
  const type = TYPES[chain.doc_type];
  const already = [chain.level1_by, chain.level2_by].filter(Boolean).map(Number);
  const site = chain.site_id
    ? await one(`SELECT pm_user_id, gm_user_id FROM sites WHERE id = ?`, [chain.site_id])
    : null;

  if (toProjectManager(chain) && site?.pm_user_id) {
    return { desk: 'PM', ids: [Number(site.pm_user_id)] };
  }
  // a PRN sent to a project manager the site no longer has goes to its
  // GM — still the one signature it was sent for
  if ((toProjectManager(chain) || (Number(chain.level) === 1 && type.firstLevel === 'GM'))
      && site?.gm_user_id) {
    return { desk: 'GM', ids: [Number(site.gm_user_id)] };
  }
  // No GM behind it — a central store has none, and a site may be
  // between GMs. Falling through to Management is not ideal, but a
  // chain nobody on earth can sign is worse: the document would sit
  // there for ever with no way to move it.
  return {
    desk: 'MANAGEMENT',
    ids: (await management()).map((u) => Number(u.id)).filter((id) => !already.includes(id)),
  };
}

/** Who may sign this level, as a list of user ids. */
const approvers = async (chain) => (await route(chain)).ids;

/** Can this person sign it right now? */
async function canSign(chain, userId) {
  if (!chain || chain.status !== 'PENDING' || !userId) return false;
  return (await approvers(chain)).includes(Number(userId));
}

const chainOf = (docType, docId) =>
  one(`SELECT * FROM approval_chains WHERE doc_type = ? AND doc_id = ?`, [docType, docId]);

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
  const levels = await levelsFor(docType, siteId, raisedBy ?? userId);

  if (existing) {
    if (existing.status === 'PENDING') {
      throw conflict(`${docNo || existing.doc_no} is already waiting for approval`);
    }
    if (existing.status === 'APPROVED') {
      throw conflict(`${docNo || existing.doc_no} has already been approved`);
    }
    await run(
      `UPDATE approval_chains
          SET levels = ?, level = 1, status = 'PENDING', level1_by = NULL, level1_at = NULL,
              level2_by = NULL, level2_at = NULL, waiting_since = NOW(), raised_by = ?
        WHERE id = ?`, [levels, userId || null, existing.id], conn);
    await run(
      `INSERT INTO approval_chain_events (chain_id, level, action, user_id, note)
       VALUES (?, 1, 'SUBMITTED', ?, ?)`, [existing.id, userId || null, note || null], conn);
    return { ...existing, levels, level: 1, status: 'PENDING' };
  }

  const r = await run(
    `INSERT INTO approval_chains
       (doc_type, doc_id, doc_no, branch_id, site_id, levels, level, raised_by)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
    [docType, docId, docNo, branchId, siteId || null, levels, userId || null], conn);
  await run(
    `INSERT INTO approval_chain_events (chain_id, level, action, user_id, note)
     VALUES (?, 1, 'SUBMITTED', ?, ?)`, [r.insertId, userId || null, note || null], conn);
  return chainOf(docType, docId);
}

/**
 * Sign, or send back.
 *
 * Returns what the caller needs to know and nothing more: whether the
 * document is now finished with approval, and which level was just
 * signed — so the module can say "signed by the GM, now with
 * Management" rather than making the reader guess.
 */
async function decide(conn, { docType, docId, action, userId, note, enforce = true }) {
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
    const same = [chain.level1_by, chain.level2_by].filter(Boolean).map(Number)
      .includes(Number(userId));
    throw conflict(same
      ? 'You approved this at level 1; level 2 has to be somebody else'
      : 'This is not yours to approve at this level');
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
  if (!chain) return null;
  const events = await many(
    `SELECT e.level, e.action, e.note, e.created_at, u.name AS by_name
       FROM approval_chain_events e LEFT JOIN users u ON u.id = e.user_id
      WHERE e.chain_id = ? ORDER BY e.created_at, e.id`, [chain.id]);

  const pending = chain.status === 'PENDING';
  let waitingOn = null;
  let waitingOnNames = [];
  let canApprove = false;
  if (pending) {
    const now = await route(chain);
    canApprove = Boolean(userId) && now.ids.includes(Number(userId));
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
  const signer = async (id) => (id ? (await one(`SELECT name FROM users WHERE id = ?`, [id]))?.name : null);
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
    const pm = toProjectManager(chain) && people?.pm_name;
    const gm = !pm && (toProjectManager(chain) || (lv === 1 && firstIsGm)) && people?.gm_name;
    const role = pm ? 'Project Manager' : gm ? 'General Manager' : 'Management';
    const who = pm ? [people.pm_name] : gm ? [people.gm_name]
      : await names(mgmt.filter((id) => id !== Number(chain.level1_by || 0)));
    steps.push({
      level: lv, role, who,
      state: by ? 'APPROVED'
        : chain.status === 'RETURNED' && Number(chain.level) === lv ? 'RETURNED'
          : pending && Number(chain.level) === lv ? 'WAITING' : 'LATER',
      by: await signer(by), at,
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
    events: events.map((e) => ({
      level: Number(e.level), action: e.action, note: e.note,
      by: e.by_name, at: e.created_at,
    })),
  };
}

/** Has this document cleared both levels? */
const isApproved = async (docType, docId) =>
  (await chainOf(docType, docId))?.status === 'APPROVED';

module.exports = { TYPES, LEVELS, open, decide, chainOf, canSign, approvers, trail, isApproved };
