/* AJ Power ERP prototype — what Management reads: money month by month, every document still open (and the
   ones that closed), and how material moved through the store and was used at the sites. Worked out from the
   live documents; nothing here is stored. Labour cost joins the money view in the next stage. */
(function (G) {
  var ERP = G.ERP, I = ERP.ITEMS;
  var rate = function (it) { return I[it] ? I[it].rate : 0; };
  var mon = function (d) { return d ? String(d).slice(0, 7) : ''; };
  var inRange = function (m, from, to) { return m && (!from || m >= from) && (!to || m <= to); };
  var MG = ERP.MG = {};

  /* the months the sample covers, oldest first: [['2026-05', 'May'], …] */
  MG.months = function () { return (ERP.MONTHS || []).slice(); };
  MG.monthName = function (k) { var m = MG.months().filter(function (x) { return x[0] === k; })[0]; return m ? m[1] + ' ' + k.slice(0, 4) : k; };
  MG.prevMonth = function (k) { var ms = MG.months().map(function (m) { return m[0]; }), i = ms.indexOf(k); return i > 0 ? ms[i - 1] : null; };

  /* projects in view: the login's scope, cut to a branch and to one project when asked */
  MG.scope = function (S, uid, o) {
    o = o || {};
    return ERP.scope(S, uid).filter(function (p) { return (!o.branch || o.branch === 'ALL' || S.projects[p].branch === o.branch) && (!o.project || o.project === 'ALL' || p === o.project); });
  };

  /* ---------------------------------------------------------------- money
     Billed: RA bills raised to the client, by the bill date. Material: what reached each site, at the store rate,
     by the day it was received. Site expenses: approved amounts, by the expense date. Labour: next stage. */
  MG.money = function (S, sc, from, to) {
    var months = MG.months().filter(function (m) { return inRange(m[0], from, to); });
    var cell = function () { return { billed: 0, material: 0, expenses: 0, cats: {} }; };
    var byM = {}, byP = {};
    months.forEach(function (m) { byM[m[0]] = cell(); });
    sc.forEach(function (p) { byP[p] = cell(); });
    var add = function (p, m, k, v, cat) { if (!byM[m] || !byP[p]) return; byM[m][k] += v; byP[p][k] += v; if (cat) { byM[m].cats[cat] = (byM[m].cats[cat] || 0) + v; byP[p].cats[cat] = (byP[p].cats[cat] || 0) + v; } };
    S.bills.forEach(function (b) { if (b.status === 'raised' && b.date) add(b.project, mon(b.date), 'billed', ERP.billValue(S, b)); });
    S.moves.forEach(function (m) { if (m.place !== 'STORE' && m.dir === 'in') add(m.place, mon(m.date), 'material', m.qty * rate(m.item)); });
    S.expenses.forEach(function (e) { if ((e.status === 'approved' || e.status === 'part') && e.approved) add(e.project, mon(e.date), 'expenses', e.approved, e.cat); });
    var fin = function (x) { x.cost = x.material + x.expenses; x.margin = x.billed - x.cost; x.pct = x.billed ? Math.round(x.margin / x.billed * 100) : null; return x; };
    var tot = cell(); months.forEach(function (m) { var x = byM[m[0]]; tot.billed += x.billed; tot.material += x.material; tot.expenses += x.expenses; Object.keys(x.cats).forEach(function (c) { tot.cats[c] = (tot.cats[c] || 0) + x.cats[c]; }); });
    return {
      months: months.map(function (m) { return Object.assign(fin(byM[m[0]]), { key: m[0], label: m[1] }); }),
      projects: sc.map(function (p) { return Object.assign(fin(byP[p]), { id: p, name: S.projects[p].name }); }),
      total: fin(tot)
    };
  };

  /* ---------------------------------------------------------------- every open document, and the closed ones
     One row per document: where it is now, with whom, how long it has waited, its value — or when it closed. */
  var TYPES = [['PRN', 'PRNs'], ['CMP', 'Rate comparisons'], ['PO', 'Purchase orders'], ['DC', 'Challans'], ['BILL', 'RA bills'], ['EXP', 'Expenses'], ['DMG', 'Damage and missing'], ['SR', 'Store requests'], ['TR', 'Site transfers']];
  MG.TYPES = TYPES;
  var names = function (S, us) { return (us || []).map(function (u) { return ERP.uname(S, u); }).join(' or '); };
  var waitWho = function (S, type, doc) { try { var d = ERP.desk(S, type, doc); return names(S, d.who) || d.role; } catch (e) { return 'Approver'; } };
  MG.tracker = function (S, sc, o) {
    o = o || {}; var rows = [], T = ERP.TODAY, inSc = function (p) { return sc.indexOf(p) >= 0; };
    var storeOk = !o.branch || o.branch === 'ALL' || Object.keys(S.stores || {}).some(function (k) { return S.stores[k].branch === o.branch; });
    var push = function (r) { r.age = r.since ? Math.max(0, ERP.days(r.since, T)) : 0; rows.push(r); };
    var prnVal = function (r) { return ERP.sum(r.lines, function (l) { return l.qty * rate(l.item); }); };
    var lastAck = function (pid) { var d = null; S.challans.forEach(function (c) { if (c.signedAt && c.lines.some(function (l) { return l.prn === pid; })) { if (!d || c.signedAt > d) d = c.signedAt; } }); return d; };
    S.prns.forEach(function (r) {
      if (!inSc(r.project) || r.status === 'draft') return;
      var st = ERP.prnState(S, r), base = { type: 'PRN', id: r.id, project: r.project, where: ERP.pname(S, r.project), value: prnVal(r), since: r.raised, go: ['prn', { id: r.id }] };
      if (st.key === 'site') return push(Object.assign(base, { open: false, closed: lastAck(r.id) || r.need, stage: 'Delivered in full', tone: 'done' }));
      var who = { pending: waitWho(S, 'PRN', r), returned: ERP.uname(S, r.by), proc: 'Procurement', cart: 'Procurement', ordered: 'Supplier', store: 'Central store', way: 'Site, to receive', xfer: 'The other site' }[st.key] || '—';
      push(Object.assign(base, { open: true, stage: st.label, tone: st.late ? 'stopped' : st.tone, who: who, late: !!st.late, need: r.need, since: r.status === 'pending' && r.chain ? r.chain.since : r.raised }));
    });
    (S.cmps || []).forEach(function (c) {
      if (!storeOk) return;
      var base = { type: 'CMP', id: c.id, project: null, where: 'Buying', value: 0, since: c.date || (c.chain && c.chain.since), go: ['cmp', { id: c.id }] };
      if (c.status === 'approved' && c.po) return push(Object.assign(base, { open: false, closed: (c.chain && c.chain.events && c.chain.events.length ? c.chain.events[c.chain.events.length - 1].at : c.date), stage: 'Approved · ' + c.po + ' placed', tone: 'done' }));
      if (c.status === 'cancelled') return;
      var stage = c.status === 'pending' ? 'Waiting for approval' : c.status === 'returned' ? 'Sent back to Procurement' : c.status === 'approved' ? 'Approved · order to be placed' : 'Draft';
      push(Object.assign(base, { open: true, stage: stage, tone: c.status === 'returned' ? 'stopped' : 'info', who: c.status === 'pending' ? waitWho(S, 'COMPARISON', c) : 'Procurement', since: c.chain && c.chain.since ? c.chain.since : c.date }));
    });
    S.pos.forEach(function (po) {
      var ps = ERP.poProjects(S, po); if (ps.length ? !ps.some(inSc) : !storeOk) return;
      var rv = ERP.poRecv(po), last = po.rcpts.length ? po.rcpts[po.rcpts.length - 1].date : null;
      var base = { type: 'PO', id: po.id, project: ps[0] || null, where: ps.length ? ps.map(function (p) { return ERP.pname(S, p); }).join(', ') : 'Central store', value: ERP.poValue(po), since: po.date, go: ['po', { id: po.id }], sup: ERP.SUPPLIERS[po.sup].name };
      if (po.status === 'approved' && rv.full) return push(Object.assign(base, { open: false, closed: last, stage: 'Received in full', tone: 'done' }));
      if (['cancelled', 'refused'].indexOf(po.status) >= 0) return;
      var late = po.status === 'approved' && po.expected < ERP.TODAY;
      var stage = po.status === 'pending' ? 'Waiting for approval' : po.status === 'returned' ? 'Sent back' : po.status === 'draft' ? 'Draft' : rv.none ? (late ? 'Late · nothing received' : 'Ordered · due ' + ERP.d(po.expected)) : rv.pct + '% received' + (late ? ' · late' : '');
      push(Object.assign(base, { open: true, stage: stage, tone: late ? 'stopped' : po.status === 'pending' ? 'info' : 'attention', who: po.status === 'pending' ? waitWho(S, 'PO', po) : 'Supplier · ' + ERP.SUPPLIERS[po.sup].name, late: late, since: po.status === 'pending' && po.chain ? po.chain.since : po.date }));
    });
    S.challans.forEach(function (d) {
      if (!inSc(d.to) && !inSc(d.from)) return;
      var value = ERP.sum(d.lines, function (l) { return l.qty * rate(l.item); }), s = ERP.dcState(d);
      var base = { type: 'DC', id: d.id, project: d.to, where: ERP.pname(S, d.from) + ' → ' + ERP.pname(S, d.to), value: value, since: d.date, go: ['challan', { id: d.id }] };
      if (d.status === 'done') return push(Object.assign(base, { open: false, closed: d.signedAt || d.date, stage: 'Received in full', tone: 'done' }));
      push(Object.assign(base, { open: true, stage: s.label, tone: s.tone, who: ERP.pname(S, d.to) + ', to receive', late: s.days > 3 }));
    });
    S.bills.forEach(function (b) {
      if (!inSc(b.project)) return;
      var base = { type: 'BILL', id: b.id, project: b.project, where: ERP.pname(S, b.project), value: ERP.billValue(S, b), since: b.date || ERP.TODAY, go: ['bill', { id: b.id }] };
      if (b.status === 'raised') return push(Object.assign(base, { open: false, closed: b.date, stage: 'Raised to the client', tone: 'done' }));
      push(Object.assign(base, { open: true, stage: b.status === 'pending' ? 'Waiting for approval' : b.status === 'returned' ? 'Sent back to Billing' : 'Draft', tone: b.status === 'returned' ? 'stopped' : b.status === 'pending' ? 'info' : 'neutral', who: b.status === 'pending' ? waitWho(S, 'BILL', b) : 'Billing', since: b.status === 'pending' && b.chain ? b.chain.since : (b.date || ERP.TODAY) }));
    });
    S.expenses.forEach(function (e) {
      if (!inSc(e.project) || e.status === 'draft') return;
      var base = { type: 'EXP', id: e.id, project: e.project, where: ERP.pname(S, e.project), value: e.status === 'approved' || e.status === 'part' ? e.approved : e.amt, since: e.submitted || e.date, go: ['expenses', {}] };
      if (['approved', 'part', 'refused'].indexOf(e.status) >= 0) return push(Object.assign(base, { open: false, closed: e.decidedAt || e.date, stage: { approved: 'Approved', part: 'Part approved', refused: 'Refused' }[e.status], tone: e.status === 'refused' ? 'neutral' : 'done' }));
      push(Object.assign(base, { open: true, stage: e.status === 'returned' ? 'Sent back' : 'Waiting for approval', tone: 'info', who: e.status === 'returned' ? ERP.uname(S, e.by) : 'GM · ' + ERP.uname(S, S.projects[e.project].gm) }));
    });
    (S.dmgs || []).forEach(function (d) {
      if (!storeOk) return;
      var value = ERP.sum(d.lines, function (l) { return l.qty * rate(l.item); }), base = { type: 'DMG', id: d.id, project: null, where: ERP.pname(S, d.store), value: value, since: d.date, go: ['loss', { id: d.id }] };
      if (d.status === 'approved' || d.status === 'refused') return push(Object.assign(base, { open: false, closed: d.decidedAt || d.date, stage: d.status === 'approved' ? 'Approved · stock adjusted' : 'Refused', tone: 'done' }));
      push(Object.assign(base, { open: true, stage: d.chain && d.chain.level === 1 ? 'With Procurement to check' : 'With Management to approve', tone: 'attention', who: d.chain && d.chain.level === 1 ? 'Procurement' : 'Management' }));
    });
    (S.sreqs || []).forEach(function (q) {
      if (!storeOk) return;
      var st = ERP.srState(q), base = { type: 'SR', id: q.id, project: null, where: 'Central store · ' + q.forWhom, value: ERP.sum(q.lines, function (l) { return l.qty * rate(l.item); }), since: q.date, go: ['sreqs', {}] };
      if (st.k === 'closed' || st.k === 'done') return push(Object.assign(base, { open: false, closed: q.closedAt || q.date, stage: st.label, tone: 'done' }));
      push(Object.assign(base, { open: true, stage: st.label, tone: st.tone || 'info', who: 'Procurement', need: q.need, late: q.need < ERP.TODAY }));
    });
    (S.transfers || []).forEach(function (t) {
      if (!inSc(t.from) && !inSc(t.to)) return;
      var st = ERP.transferState(S, t), base = { type: 'TR', id: t.id, project: t.to, where: ERP.pname(S, t.from) + ' → ' + ERP.pname(S, t.to), value: t.qty * rate(t.item), since: t.date, go: ['prn', { id: t.prn }] };
      if (t.status === 'refused' || st.label === 'Received there') return push(Object.assign(base, { open: false, closed: t.decidedAt || t.date, stage: st.label === 'Received there' ? 'Received there' : 'Rejected', tone: 'done' }));
      push(Object.assign(base, { open: true, stage: st.label.replace('Waiting for your answer', 'Waiting for the site to answer'), tone: st.tone, who: t.status === 'pending' ? ERP.pname(S, t.from) : ERP.pname(S, t.to) }));
    });
    rows.forEach(function (r) { r.typeName = TYPES.filter(function (x) { return x[0] === r.type; })[0][1]; r.age = r.since ? Math.max(0, ERP.days(r.since, T)) : 0; });
    return rows;
  };
  MG.AGE = [[0, 2, 'Up to 2 days'], [3, 7, '3 to 7 days'], [8, 14, '8 to 14 days'], [15, 9999, 'More than 2 weeks']];

  /* ---------------------------------------------------------------- material: the store, and use at the sites */
  MG.material = function (S, sc, from, to, o) {
    o = o || {}; var seeStore = o.store !== false;
    var months = MG.months().filter(function (m) { return inRange(m[0], from, to); }), keys = months.map(function (m) { return m[0]; });
    var store = { inV: 0, outV: 0, lossV: 0 }, sites = {}, items = {}, byM = {};
    keys.forEach(function (k) { byM[k] = { recv: 0, sent: 0, used: 0 }; });
    sc.forEach(function (p) { sites[p] = { id: p, name: S.projects[p].name, recv: 0, used: 0, out: 0, hand: 0 }; });
    var later = { net: 0 };
    S.moves.forEach(function (m) {
      var v = m.qty * rate(m.item), k = mon(m.date), inR = keys.indexOf(k) >= 0;
      if (m.place === 'STORE') {
        if (!seeStore) return;
        var d = m.dir === 'in' ? v : m.dir === 'out' || m.dir === 'loss' ? -v : 0;
        if (to && k > to) later.net += d;
        if (!inR) return;
        if (m.dir === 'in') { store.inV += v; byM[k].recv += v; } else if (m.dir === 'out') { store.outV += v; byM[k].sent += v; } else if (m.dir === 'loss') store.lossV += v;
        return;
      }
      var s = sites[m.place]; if (!s || !inR) return;
      if (m.dir === 'in') s.recv += v; else if (m.dir === 'issue') { s.used += v; byM[k].used += v; items[m.item] = (items[m.item] || 0) + m.qty; } else if (m.dir === 'return') { s.used -= v; byM[k].used -= v; items[m.item] = (items[m.item] || 0) - m.qty; } else if (m.dir === 'out') s.out += v;
    });
    sc.forEach(function (p) { Object.keys(I).forEach(function (it) { sites[p].hand += Math.max(0, ERP.siteHand(S, p, it)) * rate(it); }); });
    var storeNow = ERP.sum(Object.keys(I), function (it) { return (S.store.on[it] || 0) * rate(it); });
    store.close = storeNow - later.net; store.open = store.close - (store.inV - store.outV - store.lossV);
    var sl = sc.map(function (p) { return sites[p]; });
    return { months: months.map(function (m) { return Object.assign(byM[m[0]], { key: m[0], label: m[1] }); }), store: seeStore ? store : null, sites: sl,
      used: ERP.sum(sl, function (s) { return s.used; }), recv: ERP.sum(sl, function (s) { return s.recv; }), hand: ERP.sum(sl, function (s) { return s.hand; }),
      topItems: Object.keys(items).filter(function (it) { return items[it] > 0.0005; }).map(function (it) { return { item: it, q: items[it], v: items[it] * rate(it) }; }).sort(function (a, b) { return b.v - a.v; }) };
  };
})(typeof window !== 'undefined' ? window : globalThis);
