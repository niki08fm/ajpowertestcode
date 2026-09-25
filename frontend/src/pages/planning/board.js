import { useCallback, useEffect, useState } from 'react';
import { api, withBranch, daysFrom, dmy } from '../../api';

/**
 * Where every site stands, for Planning.
 *
 * A site walks five steps: the client's work order is loaded, its BOQ
 * is prepared, the site's GM signs it, Management signs it, and it is
 * ready for PRNs. Every Planning screen — the desk, the lists, the
 * menu's counts, the bell and the command bar — reads a site's step
 * from here, so no two of them can disagree about it.
 *
 * The data is the two lists Planning already has (/sites and /boq),
 * polled once a minute and refreshed when anything changes.
 */

export const STEPS = ['Work order', 'BOQ', 'GM approval', 'Management', 'Ready'];

/** The state of a site's BOQ, one word each. */
export function stateOf(site, boq) {
  if (!site.workOrder) return 'NOWO';
  const b = site.boq;
  if (!b) return 'NOBOQ';
  if (b.state === 'AMENDMENT_DUE') return 'AMEND';
  if (b.status === 'LOCKED' || b.state === 'LOCKED') return 'LOCKED';
  if (b.status === 'SUBMITTED') return 'SUBMITTED';
  if ((b.approval?.status || boq?.approval_status) === 'RETURNED') return 'RETURNED';
  return 'DRAFT';
}

const LABEL = {
  NOWO: ['attention', 'No work order', 'Load the client\'s work order to start'],
  NOBOQ: ['neutral', 'BOQ not prepared', 'Prepare it before the site can raise PRNs'],
  DRAFT: ['neutral', 'Draft', 'Being prepared; not sent for approval'],
  RETURNED: ['stopped', 'Sent back', 'Change it and send it again'],
  SUBMITTED: ['info', 'Awaiting approval', ''],
  LOCKED: ['done', 'Approved · locked', 'PRNs are measured against it'],
  AMEND: ['attention', 'Amendment due', 'A PRN went past the estimate'],
};

/** The words and tone for a site's BOQ, for a status pill. */
export function describe(site, boq) {
  const k = stateOf(site, boq);
  const [tone, label0, hint0] = LABEL[k];
  let label = label0;
  let hint = hint0;
  const b = site.boq;
  if (k === 'SUBMITTED') {
    hint = Number(b.approval?.level) === 2
      ? 'With Management · level 2 of 2'
      : `With ${site.gm?.name || 'the GM'} (GM) · level 1 of 2`;
  }
  if (k === 'AMEND') label = `Amendment due · ${Number(b.worstOverPct).toFixed(1)}% over`;
  if (k === 'DRAFT' || k === 'RETURNED') {
    if (k === 'DRAFT') label = `Draft · ${b.prepared || 0} of ${b.ofLines || 0} prepared`;
  }
  return { k, tone, label, hint };
}

/** Which of the five steps a site is on, and what the pill there says. */
export function position(site, boq) {
  const k = stateOf(site, boq);
  const b = site.boq;
  switch (k) {
    case 'NOWO': return { idx: 0, text: 'not loaded', kind: 'cur' };
    case 'NOBOQ': return { idx: 1, text: 'not started', kind: 'cur', prog: 0 };
    case 'DRAFT': return {
      idx: 1, text: `${b.prepared || 0} of ${b.ofLines || 0} lines`, kind: 'cur',
      prog: b.ofLines ? (b.prepared || 0) / b.ofLines : 0,
    };
    case 'SUBMITTED': return Number(b.approval?.level) === 2
      ? { idx: 3, text: 'with Management', kind: 'cur' }
      : { idx: 2, text: (site.gm?.name || 'the GM').split(' ')[0], kind: 'cur' };
    case 'RETURNED': return { idx: Number(b.approval?.level) === 2 ? 3 : 2, text: 'sent back', kind: 'bad' };
    case 'AMEND': return { idx: 4, text: 'amendment due', kind: 'bad' };
    default: return { idx: 4, text: 'ready', kind: 'done' };
  }
}

/** The one thing to do next on a site, as a verb. */
export const ACT = {
  NOWO: 'Load work order', NOBOQ: 'Prepare', DRAFT: 'Continue', RETURNED: 'Fix and resend',
  AMEND: 'Amend', SUBMITTED: 'View', LOCKED: 'Open',
};

/** Where that verb goes. `prepare` starts a draft and returns its id. */
export function routeFor(site, k) {
  if (k === 'NOWO') return `/sites/new?site=${site.id}`;
  if (k === 'LOCKED') return `/sites/${site.id}`;
  if (k === 'AMEND') return `/boq?amend=${site.boq.id}`;
  if (k === 'NOBOQ') return null;          // needs a POST first
  return `/boq?open=${site.boq.id}`;
}

/** Start (or reopen) a BOQ for a site's work order, then open it. */
export async function prepareBoq(site, nav) {
  const r = await api.post('/boq/prepare', { workOrderId: site.workOrder.id });
  nav(`/boq?open=${r.boqId}`);
}

/**
 * What Planning must act on: sent back, amendment due, a site with no
 * work order close to its start, and a work order still waiting for a
 * BOQ. Nothing that is merely moving.
 */
export function needsOf(sites, boqs) {
  const byId = new Map((boqs || []).map((b) => [b.id, b]));
  const out = [];
  for (const s of sites || []) {
    const boq = s.boq ? byId.get(s.boq.id) : null;
    const k = stateOf(s, boq);
    if (k === 'RETURNED') {
      out.push({
        o: 0, tone: 'r', site: s, k,
        title: `Sent back: ${s.name} BOQ`,
        sub: `${boq?.returned_by || 'The approver'}: “${boq?.returned_note || 'no reason given'}” Change it and send it again.`,
        age: 'sent back', act: 'Fix and resend',
      });
    }
    if (k === 'AMEND') {
      out.push({
        o: 1, tone: 'r', site: s, k,
        title: `Amendment due on ${s.name}`,
        sub: `PRNs went past the estimate on ${s.boq.overLines || 'some'} line${Number(s.boq.overLines) === 1 ? '' : 's'} · ${Number(s.boq.worstOverPct).toFixed(1)}% at the worst. The site cannot ask for more on those lines until it is recorded.`,
        age: 'amendment', act: 'Record amendment',
      });
    }
    if (k === 'NOWO') {
      const d = daysFrom(s.startDate);
      out.push({
        o: 2, tone: d !== null && d <= 0 ? 'r' : 'y', site: s, k,
        title: `${s.name} has no work order`,
        sub: `${s.client?.name || 'No client'} · ${s.startDate ? `starts ${dmy(s.startDate)}` : 'no start date'}. Nothing downstream can start without it.`,
        age: d === null ? 'no date' : d > 0 ? `starts in ${d} day${d === 1 ? '' : 's'}` : d === 0 ? 'starts today' : `started ${-d} day${d === -1 ? '' : 's'} ago`,
        act: 'Load work order',
      });
    }
    if (k === 'NOBOQ') {
      out.push({
        o: 3, tone: 'y', site: s, k,
        title: `Prepare the BOQ for ${s.name}`,
        sub: `${s.workOrder.clientWoNo || s.workOrder.docNo} · ${s.workOrder.lineCount} lines. The site cannot raise a PRN yet.`,
        age: 'no BOQ', act: 'Prepare BOQ',
      });
    }
  }
  return out.sort((a, b) => a.o - b.o);
}

/** Order on the desk: being prepared, with approvers, no work order, amendment due. */
const ORDER = { DRAFT: 0, NOBOQ: 0, SUBMITTED: 1, RETURNED: 1, NOWO: 2, AMEND: 3, LOCKED: 4 };
export const deskOrder = (a, b) => ORDER[a.k] - ORDER[b.k] || b.pos.idx - a.pos.idx;

/* --------------------------------------------------------------- pins
   Pinned sites are personal. They are kept in this browser, per login,
   until the server has somewhere to hold them. */
const pinKey = (userId) => `ajp.pins.${userId}`;
export const readPins = (userId) => {
  try { return JSON.parse(localStorage.getItem(pinKey(userId)) || '[]'); } catch { return []; }
};
export const writePins = (userId, ids) => {
  try { localStorage.setItem(pinKey(userId), JSON.stringify(ids)); } catch { /* private window */ }
};

/**
 * The board: every site and every BOQ in the branch, with a reload.
 * `on` is false for logins that have no Planning screens.
 */
export function usePlanningBoard(on, branchId) {
  const [data, setData] = useState({ sites: [], boqs: [], waiting: [], loaded: false });
  const load = useCallback(async () => {
    if (!on) return;
    try {
      const [sites, b] = await Promise.all([
        api.get(withBranch('/sites', branchId)), api.get(withBranch('/boq', branchId)),
      ]);
      // The lists say draft, submitted or locked. Whether a draft came
      // back from an approver, and which approver a submitted one is
      // with, is on each BOQ's own page — so those few are read in full.
      const open = b.boqs.filter((x) => x.status !== 'LOCKED');
      const full = await Promise.all(open.map((x) => api.get(`/boq/${x.id}`).catch(() => null)));
      const chain = new Map();
      for (const d of full) {
        if (!d?.approval) continue;
        const back = [...(d.approval.events || [])].reverse().find((e) => e.action === 'RETURNED');
        chain.set(d.id, {
          approval_status: d.approval.status,
          approval_level: d.approval.level,
          gm_name: d.approval.steps?.[0]?.role === 'General Manager' ? d.approval.steps[0].who?.[0] : null,
          returned_note: back?.note || null,
          returned_by: back?.by || null,
        });
      }
      const boqs = b.boqs.map((x) => ({ ...x, ...(chain.get(x.id) || {}) }));
      const byId = new Map(boqs.map((x) => [x.id, x]));
      const withBoq = sites.map((s) => {
        const x = s.boq && byId.get(s.boq.id);
        return x ? {
          ...s,
          boq: {
            ...s.boq, status: x.status,
            approval: x.approval_status ? { status: x.approval_status, level: Number(x.approval_level) } : null,
          },
        } : s;
      });
      setData({ sites: withBoq, boqs, waiting: b.awaitingPreparation, loaded: true, at: new Date() });
    } catch { /* keep what is on screen; the next poll tries again */ }
  }, [on, branchId]);
  useEffect(() => {
    load();
    if (!on) return undefined;
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, [load, on]);
  return { ...data, reload: load };
}
