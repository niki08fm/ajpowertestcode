'use strict';
/**
 * Planning's Report center: five reports, each with two faces.
 *
 *   overview  a few figures and one list, one line per site, readable at a
 *             glance; a click on a site opens the detail cut to that site
 *   detail    the full table (cols, rows) every report already has
 *
 * Each report is { id, area, title, desc, roles, filters, kinds?, run(req, f, sites) }
 * and its run() adds `overview`: { title, sub, cells?, rows: [{ id, name, sub, p, tone, value, note, cells? }] }.
 * p is a 0–100 bar; tone is done | info | attention | stopped | '' (nothing yet).
 */
const { many } = require('../config/db');

const N = (v) => Number(v) || 0;
const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const D = (d, year) => { const x = iso(d); if (!x) return '—'; const p = x.split('-'); return `${Number(p[2])} ${MON[Number(p[1]) - 1]}${year ? ` ${p[0]}` : ''}`; };
const M = (n) => {
  const a = Math.abs(N(n)); const s = N(n) < 0 ? '−₹' : '₹';
  if (a >= 1e7) return `${s}${(a / 1e7).toFixed(2)} Cr`;
  if (a >= 1e5) return `${s}${(a / 1e5).toFixed(1)} L`;
  return s + Math.round(a).toLocaleString('en-IN');
};
const Q = (v) => (Math.round(N(v) * 1000) / 1000).toLocaleString('en-IN');
const pct = (a, b) => (N(b) ? Math.min(100, Math.round((N(a) / N(b)) * 100)) : 0);
const col = (k, label, o = {}) => ({ k, label, ...o });
const ids = (sites) => (sites.length ? sites.map((s) => Number(s.id)) : [0]);
const DAY = 864e5;
const daysSince = (d) => (d ? Math.max(0, Math.floor((Date.now() - new Date(d).getTime()) / DAY)) : null);
const daysBetween = (a, b) => (a && b ? Math.max(0, Math.round((new Date(b).getTime() - new Date(a).getTime()) / DAY)) : null);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const dd = (n) => (n == null ? '—' : plural(n, 'day'));
const policyText = (b) => (!b || b.over_allow == null ? '—'
  : !Number(b.over_allow) ? 'Hard stop at the estimate'
    : !N(b.over_pct) ? 'No limit' : `Warn, up to ${N(b.over_pct)}% over the estimate`);

const STAGE = {
  NOWO: ['No work order', 'attention'], NOBOQ: ['No BOQ yet', 'attention'], DRAFT: ['BOQ being prepared', 'attention'],
  RETURNED: ['BOQ sent back', 'stopped'], SUBMITTED: ['BOQ with approval', 'info'], LOCKED: ['Live', 'done'], AMEND: ['Amendment due', 'stopped'],
};
// where each stage sits on the road from work order to live (0–100)
const ROAD = { NOWO: 0, NOBOQ: 25, DRAFT: 40, RETURNED: 50, SUBMITTED: 75, LOCKED: 100, AMEND: 100 };

/** When the BOQ's approval moved: first sent, last sent back (with why), approved, and how many times sent back. */
async function boqTimes(sites) {
  const boqIds = sites.map((s) => Number(s.boq_id)).filter(Boolean);
  if (!boqIds.length) return new Map();
  const ev = await many(
    `SELECT ac.doc_id AS boq_id, ac.status, ac.levels, ac.level, ac.waiting_since, e.action, e.level AS ev_level, e.note, e.created_at
       FROM approval_chains ac LEFT JOIN approval_chain_events e ON e.chain_id = ac.id
      WHERE ac.doc_type = 'BOQ' AND ac.doc_id IN (?) ORDER BY e.created_at, e.id`, [boqIds]);
  const T = new Map();
  for (const e of ev) {
    const t = T.get(Number(e.boq_id)) || { status: e.status, levels: N(e.levels), level: N(e.level), waiting: e.waiting_since, sent: null, approved: null, returns: 0, lastBack: null };
    if (e.action === 'SUBMITTED' && !t.sent) t.sent = e.created_at;
    if (e.action === 'RETURNED') { t.returns += 1; t.lastBack = { at: e.created_at, note: e.note }; }
    if (e.action === 'APPROVED' && N(e.ev_level) >= N(e.levels)) t.approved = e.created_at;
    T.set(Number(e.boq_id), t);
  }
  return T;
}

/** The dates each site's setting-up started from, and who signs its BOQ. */
async function siteFacts(sites) {
  const rows = await many(
    `SELECT s.id, s.created_at AS site_at, g.name AS gm_name, wo.created_at AS wo_at, b.created_at AS boq_at, b.updated_at AS boq_upd
       FROM sites s LEFT JOIN users g ON g.id = s.gm_user_id
       LEFT JOIN work_orders wo ON wo.site_id = s.id LEFT JOIN boqs b ON b.work_order_id = wo.id
      WHERE s.id IN (?)`, [ids(sites)]);
  return new Map(rows.map((r) => [Number(r.id), r]));
}

/* 1 ---------------------------------------------------------------- setting up */
const setup = {
  id: 'setup', area: 'Position', title: 'Where every site stands',
  desc: 'Each site on the road from work order to live: its stage, how long it has been there, and who it is waiting on.',
  roles: ['PLAN', 'MGMT', 'GM'], filters: ['project'],
  async run(req, f, sites) {
    const [F, T, money] = await Promise.all([siteFacts(sites), boqTimes(sites),
      many('SELECT site_id, SUM(original_value) AS contract FROM v_billing_line WHERE site_id IN (?) GROUP BY site_id', [ids(sites)])]);
    const C = new Map(money.map((r) => [Number(r.site_id), N(r.contract)]));
    const ps = sites.map((s) => {
      const x = F.get(Number(s.id)) || {}; const t = T.get(Number(s.boq_id)) || {};
      const since = { NOWO: x.site_at, NOBOQ: x.wo_at, DRAFT: x.boq_at, RETURNED: t.lastBack?.at, SUBMITTED: t.waiting || t.sent, LOCKED: t.approved || x.boq_upd, AMEND: x.boq_upd }[s.stage];
      const who = ['NOWO', 'NOBOQ', 'DRAFT', 'RETURNED', 'AMEND'].includes(s.stage) ? 'Planning'
        : s.stage === 'SUBMITTED' ? (t.level <= 1 ? (x.gm_name ? `${x.gm_name} (GM)` : 'the GM') : 'Management') : 'Nobody';
      const next = {
        NOWO: 'Load the client’s work order', NOBOQ: 'Prepare the BOQ', DRAFT: 'Finish the BOQ and send it for approval',
        RETURNED: t.lastBack?.note ? `Fix and resend: “${t.lastBack.note}”` : 'Fix what was asked and send it again',
        SUBMITTED: t.level <= 1 ? 'GM signs first' : 'Management signs second', LOCKED: 'Nothing, material is moving',
        AMEND: 'Amend the BOQ: PRNs went past the estimate',
      }[s.stage];
      return { s, since, days: daysSince(since), who, next, contract: C.get(Number(s.id)) || 0 };
    });
    const onPlan = ps.filter((p) => p.who === 'Planning');
    const longest = onPlan.filter((p) => p.days != null).sort((a, b) => b.days - a.days)[0];
    const order = ['RETURNED', 'AMEND', 'NOWO', 'NOBOQ', 'DRAFT', 'SUBMITTED', 'LOCKED'];
    const sorted = ps.slice().sort((a, b) => order.indexOf(a.s.stage) - order.indexOf(b.s.stage) || N(b.days) - N(a.days));
    return {
      tiles: [
        { label: 'Waiting on Planning', value: onPlan.length, tone: onPlan.length ? 'attention' : '', sub: longest ? `longest: ${longest.s.name}, ${dd(longest.days)}` : 'nothing waiting' },
        { label: 'With approval', value: ps.filter((p) => p.s.stage === 'SUBMITTED').length, tone: 'info', sub: 'GM, then Management' },
        { label: 'Sent back or to amend', value: ps.filter((p) => ['RETURNED', 'AMEND'].includes(p.s.stage)).length, tone: 'stopped', sub: 'Planning must act' },
        { label: 'Live', value: ps.filter((p) => p.s.stage === 'LOCKED').length, tone: 'done', sub: `of ${plural(ps.length, 'site')}` },
      ],
      overview: {
        title: 'Every site on the road to live', sub: 'The bar is how far along the road the site is. Click a site for its line in the table.',
        steps: ['Work order', 'BOQ', 'Approval', 'Live'],
        rows: sorted.map((p) => ({
          id: Number(p.s.id), name: p.s.name, sub: STAGE[p.s.stage][0], p: ROAD[p.s.stage], tone: STAGE[p.s.stage][1],
          value: p.s.stage === 'LOCKED' ? 'Live' : p.days == null ? '—' : dd(p.days),
          note: p.s.stage === 'LOCKED' ? 'nothing waiting' : `waiting on ${p.who}`,
        })),
      },
      cols: [col('n', 'Project', { sub: 'c' }), col('st', 'Stage', { kind: 'tag' }), col('who', 'Waiting on'),
        col('since', 'At this stage since', { sub: 'days' }), col('next', 'Next step'), col('val', 'Contract value', { al: 'r', money: 'contract' })],
      rows: sorted.map((p) => ({
        n: p.s.name, c: p.s.client_name || '', st: STAGE[p.s.stage], who: p.who,
        since: p.since ? D(p.since, true) : '—', days: p.days == null ? '' : `${dd(p.days)} ago`, _s_since: iso(p.since),
        next: p.next, val: p.contract ? M(p.contract) : '—', _s_val: p.contract, _go: `/sites/${p.s.id}`, _key: p.s.id,
      })),
      foot: 'Days count from when the site reached its present stage: the site created, the work order loaded, the BOQ started, sent back, sent for approval, or approved.',
    };
  },
};

/* 2 ---------------------------------------------------------------- department progress */
const CELLS = ['Asked for', 'Bought', 'Sent', 'Received', 'Used', 'Billed'];
const deptprog = {
  id: 'deptprog', area: 'Position', title: 'Department progress',
  desc: 'For every live site, how far each department has taken its material: asked for, bought, sent, received, used and billed.',
  roles: ['PLAN', 'MGMT', 'GM'], filters: ['project'],
  async run(req, f, sites) {
    const IN = ids(sites);
    const [money, flow, cons, prns] = await Promise.all([
      many(`SELECT site_id, SUM(contract_value) AS est, SUM(LEAST(indented_qty, boq_qty) * rate) AS ind, SUM(billed_value) AS billed
              FROM v_billing_line WHERE site_id IN (?) GROUP BY site_id`, [IN]),
      many(`SELECT i.site_id, SUM(f.indented_qty) AS indented, SUM(f.at_site_qty) AS at_site,
                   SUM(LEAST(f.indented_qty, f.committed_qty + f.from_stock_qty)) AS arranged,
                   SUM(LEAST(f.indented_qty, f.in_transit_qty + f.at_site_qty)) AS sent
              FROM v_indent_item_flow f JOIN indents i ON i.id = f.indent_id
             WHERE i.site_id IN (?) AND i.status = 'APPROVED' AND i.kind = 'DEMAND' GROUP BY i.site_id`, [IN]),
      many('SELECT site_id, SUM(consumed_qty) AS consumed FROM v_site_consumption WHERE site_id IN (?) GROUP BY site_id', [IN]),
      many(`SELECT site_id, COUNT(*) AS n FROM indents WHERE site_id IN (?) AND kind = 'DEMAND' AND status <> 'DRAFT' GROUP BY site_id`, [IN]),
    ]);
    const by = (rows) => new Map(rows.map((r) => [Number(r.site_id), r]));
    const Mo = by(money); const Fl = by(flow); const Co = by(cons); const P = by(prns);
    const live = sites.filter((s) => s.stage === 'LOCKED' || s.stage === 'AMEND');
    const ps = live.map((s) => {
      const m = Mo.get(Number(s.id)) || {}; const fl = Fl.get(Number(s.id)) || {};
      const c = [pct(m.ind, m.est), pct(fl.arranged, fl.indented), pct(fl.sent, fl.indented),
        pct(fl.at_site, fl.indented), pct(Co.get(Number(s.id))?.consumed, fl.at_site), pct(m.billed, m.ind)];
      // the step where the site's material is held up: the first one well behind the one before it
      const lag = c.findIndex((v, i) => i > 0 && c[i - 1] > 0 && v < c[i - 1] - 25);
      return { s, c, prns: N(P.get(Number(s.id))?.n), lag };
    });
    const avg = (i) => (ps.length ? Math.round(ps.reduce((a, p) => a + p.c[i], 0) / ps.length) : 0);
    const held = ps.filter((p) => p.lag > 0);
    const tone = (v) => (v >= 100 ? 'done' : v > 0 ? 'info' : '');
    return {
      tiles: [
        { label: 'Live sites', value: ps.length, sub: `${plural(sites.length - ps.length, 'site')} still setting up` },
        { label: 'Asked for', value: `${avg(0)}%`, sub: 'of the estimate, on average', tone: 'info' },
        { label: 'Received at site', value: `${avg(3)}%`, sub: 'of what was asked, on average', tone: 'info' },
        { label: 'Held up somewhere', value: held.length, tone: held.length ? 'attention' : '', sub: held.length ? 'a step well behind the one before' : 'nothing held up' },
      ],
      overview: {
        title: 'Each site, department by department', sub: 'Each cell is that department’s share. A cell well behind the one before it is where material is held up.',
        cells: CELLS,
        rows: ps.map((p) => ({
          id: Number(p.s.id), name: p.s.name, sub: plural(p.prns, 'PRN'),
          cells: p.c.map((v, i) => ({ p: v, tone: i === p.lag ? 'attention' : tone(v) })),
          note: p.lag > 0 ? `held up at ${CELLS[p.lag].toLowerCase()}` : '',
        })),
      },
      cols: [col('n', 'Project', { sub: 'prn' }), ...CELLS.map((l, i) => col(`c${i}`, l, { kind: 'bar' })), col('lag', 'Held up at')],
      rows: ps.map((p) => ({
        n: p.s.name, prn: plural(p.prns, 'PRN'),
        ...Object.fromEntries(p.c.map((v, i) => [`c${i}`, [v, `${v}%`]])),
        lag: p.lag > 0 ? CELLS[p.lag] : '—', _go: `/sites/${p.s.id}`, _key: p.s.id,
      })),
      foot: 'Asked for is the PRNs’ share of the BOQ estimate. Bought (or found in stock), sent and received are shares of what the approved PRNs asked for; used is a share of what was received; billed is a share of the value asked for. Quantities of different units are added, so read them as directions, not exact figures.',
    };
  },
};

/* 3 ---------------------------------------------------------------- BOQ time and send-backs */
const boqtime = {
  id: 'boqtime', area: 'Material', title: 'BOQ time and send-backs',
  desc: 'How long each BOQ took, from the work order to approval, how often it was sent back, and why.',
  roles: ['PLAN', 'MGMT', 'GM'], filters: ['project'],
  async run(req, f, sites) {
    const withWo = sites.filter((s) => s.wo_id);
    const [F, T] = await Promise.all([siteFacts(withWo), boqTimes(withWo)]);
    const ps = withWo.map((s) => {
      const x = F.get(Number(s.id)) || {}; const t = T.get(Number(s.boq_id)) || {};
      const end = t.approved || new Date();
      return {
        s, wo: x.wo_at, sent: t.sent, approved: t.approved, returns: N(t.returns), back: t.lastBack,
        plan: daysBetween(x.wo_at, t.sent || (t.approved ? null : new Date())), sign: t.sent ? daysBetween(t.sent, end) : null,
        total: daysBetween(x.wo_at, end), open: !t.approved,
      };
    });
    const done = ps.filter((p) => !p.open);
    const avg = done.length ? Math.round(done.reduce((a, p) => a + N(p.total), 0) / done.length) : null;
    const fast = done.slice().sort((a, b) => a.total - b.total)[0];
    const max = Math.max(1, ...ps.map((p) => N(p.total)));
    const backed = ps.filter((p) => p.returns);
    return {
      tiles: [
        { label: 'Work order to approval', value: avg == null ? '—' : dd(avg), sub: done.length ? `average of ${plural(done.length, 'approved BOQ')}` : 'no BOQ approved yet' },
        { label: 'Fastest', value: fast ? dd(fast.total) : '—', sub: fast ? fast.s.name : '', tone: fast ? 'done' : '' },
        { label: 'Still open', value: ps.filter((p) => p.open).length, sub: 'not yet approved', tone: 'info' },
        { label: 'Sent back', value: backed.length, sub: backed.length ? `${plural(backed.reduce((a, p) => a + p.returns, 0), 'time')} in all` : 'none', tone: backed.length ? 'stopped' : '' },
      ],
      overview: {
        title: 'Days from the work order to an approved BOQ', sub: 'Longest first. An open BOQ counts the days so far.',
        rows: ps.slice().sort((a, b) => N(b.total) - N(a.total)).map((p) => ({
          id: Number(p.s.id), name: p.s.name, sub: p.open ? STAGE[p.s.stage][0] : `approved ${D(p.approved, true)}`,
          p: Math.round((N(p.total) / max) * 100), tone: p.returns ? 'stopped' : p.open ? 'info' : 'done',
          value: dd(p.total), note: p.returns ? `sent back ${plural(p.returns, 'time')}` : p.open ? 'so far' : '',
        })),
      },
      cols: [col('n', 'Project', { sub: 'st' }), col('wo', 'Work order loaded'), col('sent', 'BOQ sent'), col('ap', 'Approved'),
        col('plan', 'Planning took', { al: 'r' }), col('sign', 'Approval took', { al: 'r' }), col('tot', 'In all', { al: 'r' }),
        col('back', 'Sent back', { al: 'r' }), col('why', 'Last reason given')],
      rows: ps.map((p) => ({
        n: p.s.name, st: STAGE[p.s.stage][0], wo: D(p.wo, true), _s_wo: iso(p.wo), sent: p.sent ? D(p.sent, true) : 'not yet', _s_sent: iso(p.sent),
        ap: p.approved ? D(p.approved, true) : 'not yet', _s_ap: iso(p.approved),
        plan: dd(p.plan), _s_plan: N(p.plan), sign: dd(p.sign), _s_sign: N(p.sign), tot: `${dd(p.total)}${p.open ? ' so far' : ''}`, _s_tot: N(p.total),
        back: p.returns || '—', _s_back: p.returns, why: p.back?.note || '—', _go: `/sites/${p.s.id}`, _key: p.s.id,
      })),
      foot: 'Planning took: from the work order being loaded to the BOQ first sent for approval. Approval took: from then to the second signature, sent-back time included.',
    };
  },
};

/* 4 ---------------------------------------------------------------- amendments and lines past the estimate */
const amend = {
  id: 'amend', area: 'Material', title: 'Amendments and lines past the estimate',
  desc: 'Which sites have PRNs past the BOQ estimate, whether they are inside the allowance, and the amendments made so far.',
  roles: ['PLAN'], filters: ['project', 'kind'],
  kinds: [['ALL', 'Lines past the estimate'], ['made', 'Amendments made']],
  async run(req, f, sites) {
    const locked = sites.filter((s) => s.boq_status === 'LOCKED');
    const S = new Map(locked.map((s) => [Number(s.id), s]));
    const boqIds = locked.map((s) => Number(s.boq_id)).concat([0]);
    const [lines, ams] = await Promise.all([
      many(`SELECT site_id, boq_id, wo_sno, sno, wo_description, item_name, uom, effective_est, committed_qty, ceiling_qty,
                   over_allow, over_pct, over_pct_actual
              FROM v_boq_line_status
             WHERE site_id IN (?) AND is_ra = 0 AND committed_qty > effective_est + 0.0005
             ORDER BY over_pct_actual DESC`, [ids(locked)]),
      many(`SELECT a.id, a.boq_id, a.reason, a.created_at, u.name AS by_name,
                   (SELECT COUNT(*) FROM boq_amendment_lines l WHERE l.amendment_id = a.id) AS n
              FROM boq_amendments a LEFT JOIN users u ON u.id = a.created_by WHERE a.boq_id IN (?) ORDER BY a.created_at DESC`, [boqIds])
        .catch(() => many(`SELECT a.id, a.boq_id, a.reason, a.created_at, u.name AS by_name, NULL AS n
              FROM boq_amendments a LEFT JOIN users u ON u.id = a.created_by WHERE a.boq_id IN (?) ORDER BY a.created_at DESC`, [boqIds])),
    ]);
    const L = lines.map((c) => {
      const hard = !Number(c.over_allow) || (c.ceiling_qty != null && N(c.committed_qty) > N(c.ceiling_qty) + 0.0005);
      return { ...c, hard };
    });
    const site = (id) => S.get(Number(id));
    const bySite = locked.map((s) => {
      const ls = L.filter((c) => Number(c.site_id) === Number(s.id));
      const am = ams.filter((a) => Number(a.boq_id) === Number(s.boq_id));
      return { s, n: ls.length, hard: ls.filter((c) => c.hard).length, am: am.length, last: am[0] };
    }).filter((x) => x.n || x.am);
    const hard = L.filter((c) => c.hard).length;
    const made = f.kind === 'made';
    const overview = {
      title: 'Sites with lines past the estimate or amendments', sub: 'Red: past the limit, Planning must amend. Amber: inside the allowance.',
      rows: bySite.sort((a, b) => b.hard - a.hard || b.n - a.n).map((x) => ({
        id: Number(x.s.id), name: x.s.name, sub: policyText(x.s),
        p: x.n ? Math.round((x.hard / x.n) * 100) || 8 : 0, tone: x.hard ? 'stopped' : x.n ? 'attention' : 'done',
        value: x.n ? plural(x.n, 'line') : 'none over',
        note: [x.hard ? `${x.hard} past the limit` : '', x.am ? `${plural(x.am, 'amendment')}` : ''].filter(Boolean).join(' · '),
      })),
      empty: 'No site has a line past its estimate, and no BOQ has been amended.',
    };
    const tiles = [
      { label: 'Past the limit', value: hard, tone: hard ? 'stopped' : '', sub: 'Planning must amend these' },
      { label: 'Inside the allowance', value: L.length - hard, tone: L.length - hard ? 'attention' : '', sub: 'allowed, with a warning' },
      { label: 'Sites affected', value: new Set(L.map((c) => Number(c.site_id))).size, sub: `of ${plural(locked.length, 'live site')}` },
      { label: 'Amendments made', value: ams.length, sub: ams[0] ? `last on ${D(ams[0].created_at, true)}` : 'none yet' },
    ];
    if (made) {
      return {
        tiles, overview,
        cols: [col('proj', 'Project'), col('when', 'Amended on', { sub: 'by' }), col('why', 'Reason'), col('n', 'Lines changed', { al: 'r' })],
        rows: ams.filter((a) => S.has(Number(locked.find((s) => Number(s.boq_id) === Number(a.boq_id))?.id))).map((a) => {
          const s = locked.find((x) => Number(x.boq_id) === Number(a.boq_id));
          return { proj: s.name, when: D(a.created_at, true), _s_when: iso(a.created_at), by: a.by_name || '', why: a.reason, n: a.n == null ? '—' : N(a.n), _go: `/boq?open=${a.boq_id}`, _key: `a${a.id}` };
        }),
      };
    }
    return {
      tiles, overview,
      cols: [col('proj', 'Project'), col('line', 'BOQ line', { sub: 'item' }), col('est', 'Estimate', { al: 'r' }),
        col('ind', 'Asked for', { al: 'r' }), col('past', 'Past by', { al: 'r' }), col('pc', '%', { al: 'r' }),
        col('st', 'State', { kind: 'tag' }), col('pol', 'Rule')],
      rows: L.map((c) => ({
        proj: site(c.site_id).name, line: `${c.wo_sno}.${c.sno} · ${c.wo_description}`, item: c.item_name,
        est: `${Q(c.effective_est)} ${c.uom}`, ind: `${Q(c.committed_qty)} ${c.uom}`,
        past: `+${Q(N(c.committed_qty) - N(c.effective_est))} ${c.uom}`, pc: `+${Math.round(N(c.over_pct_actual))}%`, _s_pc: N(c.over_pct_actual),
        st: c.hard ? ['Past the limit · amend', 'stopped'] : ['Inside the allowance', 'attention'],
        pol: policyText(c), _go: `/boq?open=${c.boq_id}`, _key: `${c.boq_id}:${c.wo_sno}:${c.sno}`,
      })),
      foot: 'Compared on quantities only: the BOQ carries estimated quantities, not estimated rates.',
    };
  },
};

/** The work order register's overview: one line per site, its contract value and how much of it is asked for and billed. */
function woregOverview(sites, rows, raw) {
  const by = new Map();
  for (const w of raw) {
    const k = Number(w.site_id); const x = by.get(k) || { lines: 0, ra: 0, val: 0, ind: 0 };
    x.lines += 1; if (!N(w.contracted_qty) && !N(w.var_qty)) x.ra += 1;
    x.val += N(w.contract_value); x.ind += Math.min(N(w.indented_qty), N(w.contracted_qty) + N(w.var_qty)) * (N(w.supply_rate) + N(w.inst_rate));
    by.set(k, x);
  }
  const max = Math.max(1, ...[...by.values()].map((x) => x.val));
  return {
    title: 'Each site’s work order', sub: 'The bar is the contract value, against the largest work order. Click a site for its lines.',
    rows: sites.filter((s) => by.has(Number(s.id))).map((s) => {
      const x = by.get(Number(s.id));
      return {
        id: Number(s.id), name: s.name, sub: s.client_wo_no || s.wo_no || '', p: Math.round((x.val / max) * 100), tone: 'info',
        value: M(x.val), money: 'contract', note: `${plural(x.lines, 'line')}${x.ra ? ` · ${x.ra} RA` : ''} · ${pct(x.ind, x.val)}% asked for`,
      };
    }).sort((a, b) => (b.p - a.p)),
  };
}

module.exports = { PLAN_REPORTS: [setup, deptprog, boqtime, amend], woregOverview };
