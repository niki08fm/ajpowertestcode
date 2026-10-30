/* AJ Power ERP prototype — business rules.
   Pure functions over the state object. Actions mutate a copy the app hands them
   and throw an Error with a plain message when something is not allowed. */
(function (G) {
  var ERP = G.ERP;
  var I = ERP.ITEMS;

  /* ------------------------------------------------------------ format */
  ERP.inr = function (n) { return (n < 0 ? '−₹' : '₹') + Math.round(Math.abs(n)).toLocaleString('en-IN'); };
  ERP.money = function (n) {
    if (n == null || isNaN(n)) return '—';
    var a = Math.abs(n), s = n < 0 ? '−₹' : '₹';
    if (a >= 1e7) return s + (a / 1e7).toFixed(2) + ' Cr';
    if (a >= 1e5) return s + (a / 1e5).toFixed(1) + ' L';
    return s + Math.round(a).toLocaleString('en-IN');
  };
  ERP.num = function (n) { return (Math.round(n * 1000) / 1000).toLocaleString('en-IN'); };
  ERP.q = function (n, item) { return ERP.num(n) + ' ' + (I[item] ? I[item].unit : ''); };
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  ERP.d = function (iso, year) { if (!iso) return '—'; var p = iso.split('-'); return Number(p[2]) + ' ' + MON[Number(p[1]) - 1] + (year ? ' ' + p[0] : ''); };
  ERP.days = function (a, b) { return Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 864e5); };
  ERP.addDays = function (iso, n) { var d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  ERP.dW = function (n) { return n <= 0 ? 'today' : n + (n === 1 ? ' day' : ' days'); };
  ERP.pct = function (a, b) { return b ? Math.round(a / b * 100) : 0; };
  ERP.sum = function (arr, f) { return arr.reduce(function (t, x) { return t + (f ? f(x) : x); }, 0); };
  ERP.uname = function (S, id) { return id && S.users[id] ? S.users[id].name : '—'; };
  ERP.pname = function (S, p) { return S.stores && S.stores[p] ? S.stores[p].name : p === 'STORE' ? 'Central Store — Hyderabad' : p && S.projects[p] ? S.projects[p].name : 'Branch-wide'; };
  ERP.iname = function (it) { return I[it] ? I[it].name : it; };
  ERP.TYPE = { PRN: 'PRN', BOQ: 'BOQ', COMPARISON: 'Rate comparison', PO: 'Purchase order', BILL: 'RA bill', EXPENSE: 'Expense claim', TRANSFER: 'Transfer request', AMEND: 'BOQ amendment' };
  var fail = function (m) { throw new Error(m); };
  ERP.nextId = function (S, key, prefix) { var n = S.seq[key]++; return prefix + '/' + String(n).padStart(4, '0'); };

  /* ------------------------------------------------------------ who sees what */
  ERP.role = function (S, uid) { return S.users[uid].role; };
  ERP.scope = function (S, uid) {
    var r = ERP.role(S, uid), all = Object.keys(S.projects);
    if (r === 'GM') return all.filter(function (p) { return S.projects[p].gm === uid; });
    if (r === 'KEEPER') return all.filter(function (p) { return S.projects[p].keeper === uid; });
    if (r === 'PM' || r === 'SITE') return all.filter(function (p) { var x = S.projects[p]; return x.pm === uid || x.head === uid || x.team.indexOf(uid) >= 0; });
    return all;
  };
  ERP.sees = function (S, uid, kind) { return ERP.ROLES[ERP.role(S, uid)].money.indexOf(kind) >= 0; };
  ERP.keeperOf = function (S, uid) { return Object.keys(S.projects).filter(function (p) { return S.projects[p].keeper === uid; }); };

  /* ------------------------------------------------------------ PRN lines */
  ERP.ls = function (l) {
    var toDecide = l.qty - l.store - l.cart - l.ord - l.xfer - (l.xsent || 0) - (l.direct || 0);
    var aside = l.store - l.sent;
    var onWay = l.sent + (l.xsent || 0) - (l.dlv - (l.direct || 0));
    return { toDecide: Math.max(0, toDecide), aside: Math.max(0, aside), onWay: Math.max(0, onWay), ord: l.ord, cart: l.cart, xfer: l.xfer, dlv: l.dlv };
  };
  ERP.prnState = function (S, prn) {
    if (prn.status === 'draft') return { label: 'Draft · not sent', tone: 'neutral', pct: 0, late: false, key: 'draft' };
    if (prn.status === 'returned') return { label: 'Sent back', tone: 'stopped', pct: 0, late: false, key: 'returned' };
    if (prn.status === 'pending') { var d = ERP.desk(S, 'PRN', prn); return { label: 'Waiting · ' + d.who.map(function (u) { return ERP.uname(S, u); }).join(' or '), tone: 'info', pct: 0, late: false, key: 'pending' }; }
    var val = 0, dv = 0, td = 0, ow = 0, as = 0, od = 0, xf = 0, ct = 0;
    prn.lines.forEach(function (l) { var s = ERP.ls(l), r = I[l.item].rate; val += l.qty * r; dv += l.dlv * r; td += s.toDecide; ct += s.cart; ow += s.onWay; as += s.aside; od += s.ord; xf += s.xfer; });
    var full = prn.lines.every(function (l) { return l.dlv >= l.qty; });
    var pct = val ? Math.round(dv / val * 100) : 0, late = !full && prn.need < ERP.TODAY; if (!full && pct > 99) pct = 99;
    if (full) return { label: 'At site', tone: 'done', pct: pct, late: false, key: 'site' };
    var parts = [];
    if (td) parts.push('to decide'); if (ct) parts.push('in cart'); if (od) parts.push('ordered'); if (xf) parts.push('asked of a site'); if (as) parts.push('at store'); if (ow) parts.push('on the way');
    var key = td ? 'proc' : ct ? 'cart' : ow ? 'way' : as ? 'store' : od ? 'ordered' : xf ? 'xfer' : 'proc';
    var label = { proc: 'With procurement', cart: 'Being bought', way: 'On the way', store: 'At store · to dispatch', ordered: 'Ordered', xfer: 'Asked of another site' }[key];
    return { label: label + (pct ? ' · ' + pct + '% at site' : ''), tone: late ? 'attention' : 'info', pct: pct, late: late, key: key, parts: parts };
  };

  /* ------------------------------------------------------------ projects */
  ERP.homeLine = function (S, p, it) { var w = S.wo[p].filter(function (w) { return ERP.recipe(S, p, w.ln).some(function (c) { return c.item === it; }); })[0]; return w ? w.ln : null; };
  ERP.prnAsk = function (S, r) { return r.ask && r.ask.length ? r.ask : r.lines.map(function (l) { return { ln: ERP.homeLine(S, r.project, l.item), item: l.item, qty: l.qty }; }); };
  ERP.lineInd = function (S, p, ln, it, statuses) {
    var home = ERP.homeLine(S, p, it) === ln, st = statuses || ['approved'];
    return (home && S.hist[p][it] ? S.hist[p][it].ind : 0) + ERP.sum(S.prns.filter(function (r) { return r.project === p && !r.replace && st.indexOf(r.status) >= 0; }), function (r) { return ERP.sum(ERP.prnAsk(S, r).filter(function (a) { return a.ln === ln && a.item === it; }), function (a) { return a.qty; }); });
  };
  ERP.indQty = function (S, p, it) { return (S.hist[p][it] ? S.hist[p][it].ind : 0) + ERP.sum(S.prns.filter(function (r) { return r.project === p && !r.replace && r.status === 'approved'; }), function (r) { return ERP.sum(r.lines.filter(function (l) { return l.item === it; }), function (l) { return l.qty; }); }); };
  ERP.billedQty = function (S, p, it, statuses, except) { return ERP.sum(S.bills.filter(function (b) { return b.project === p && statuses.indexOf(b.status) >= 0 && b.id !== except; }), function (b) { return ERP.sum(b.lines.filter(function (l) { return l.item === it; }), function (l) { return l.qty; }); }); };
  /* ---- the BOQ recipe: each work-order line is built from one or more items.
     BOQ qty = item qty × (WO qty + amendments). The estimate is typed per WO line and the
     items follow it (item qty × estimate), unless an item's estimate was typed by hand.
     The overrun choice decides how far a PRN may go past the estimate. */
  ERP.policy = function (b) { return b.policy || { mode: 'warn', pct: b.overPct || 0 }; };
  ERP.policyText = function (b) { var pl = ERP.policy(b); return pl.mode === 'stop' ? 'Hard stop at the estimate' : pl.mode === 'none' ? 'No limit' : 'Warn, up to ' + (pl.pct || 0) + '% over the estimate'; };
  ERP.limitOf = function (b, est) { var pl = ERP.policy(b); return pl.mode === 'none' ? Infinity : pl.mode === 'stop' ? est : est * (1 + (pl.pct || 0) / 100); };
  ERP.amendSum = function (S, p, ln) { return ERP.sum((S.boqs[p].amends || []).filter(function (a) { return a.ln === ln; }), function (a) { return a.qty; }); };
  ERP.woQty = function (S, p, w) { return w.qty + ERP.amendSum(S, p, w.ln); };
  ERP.recipe = function (S, p, ln) { var b = S.boqs[p]; return (b.comps && b.comps[ln]) || []; };
  ERP.compEst = function (S, p, w, c) { var b = S.boqs[p], base = c.manual ? Number(c.est) || 0 : (Number(c.iq) || 0) * (Number((b.estLine || {})[w.ln]) || 0); return base + (Number(c.iq) || 0) * ERP.amendSum(S, p, w.ln); };
  ERP.boqComps = function (S, p) {
    var b = S.boqs[p], out = [];
    S.wo[p].forEach(function (w) {
      if ((b.off || []).indexOf(w.ln) >= 0) return;
      var q = ERP.woQty(S, p, w), ra = !w.qty;
      ERP.recipe(S, p, w.ln).forEach(function (c, j) {
        if (!c.item) return;
        var ind = ERP.lineInd(S, p, w.ln, c.item), est = ERP.compEst(S, p, w, c), lim = ra && ERP.policy(b).mode !== 'stop' ? Infinity : ERP.limitOf(b, est);
        out.push({ ln: w.ln, sub: String.fromCharCode(97 + j), w: w, item: c.item, iq: c.iq, boqQty: c.iq * q, est: est, make: c.make, ra: ra, ind: ind, itemInd: ERP.indQty(S, p, c.item), lim: lim,
          over: b.status !== 'none' && ind > lim + 0.0005, overPct: est ? Math.round((ind - est) / est * 100) : 0 });
      });
    });
    return out;
  };
  ERP.boqLines = function (S, p) {
    var boq = S.boqs[p], comps = boq.status === 'none' ? [] : ERP.boqComps(S, p);
    return S.wo[p].map(function (l) {
      var cs = comps.filter(function (c) { return c.ln === l.ln; }), it = l.item || (cs[0] && cs[0].item);
      // the work-order line's indented quantity is set by its scarcest item, as in the live system
      var ind = cs.length ? Math.min.apply(null, cs.filter(function (c) { return c.iq > 0; }).map(function (c) { return c.ind / c.iq; }).concat(cs.some(function (c) { return c.iq > 0; }) ? [] : [0])) : 0;
      var est = (Number((boq.estLine || {})[l.ln]) || 0) + ERP.amendSum(S, p, l.ln);
      var billed = it ? ERP.billedQty(S, p, it, ['raised']) : 0, inBill = it ? ERP.billedQty(S, p, it, ['pending', 'draft']) : 0, st = (it && S.siteStock[p][it]) || { rx: 0, iss: 0 };
      return { ln: l.ln, item: it, desc: l.desc, qty: l.qty, rate: l.rate, est: est, ind: ind, over: cs.some(function (c) { return c.over; }), overPct: est ? Math.round((ind - est) / est * 100) : 0,
        billed: billed, inBill: inBill, toBill: Math.max(0, ind - billed - inBill), rx: st.rx, iss: st.iss, comps: cs.length };
    });
  };
  ERP.billValue = function (S, b) { return ERP.sum(b.lines, function (l) { var w = S.wo[b.project].filter(function (x) { return x.item === l.item; })[0]; return l.qty * (w ? w.rate : 0); }); };
  ERP.lastBill = function (S, p) { var r = S.bills.filter(function (b) { return b.project === p && b.status === 'raised'; }).sort(function (a, b) { return a.date < b.date ? 1 : -1; }); return r[0] || null; };
  ERP.proj = function (S, p) {
    var x = S.projects[p], ls = ERP.boqLines(S, p), boq = S.boqs[p];
    var contract = ERP.sum(ls, function (l) { return l.qty * l.rate; }), indVal = ERP.sum(ls, function (l) { return l.ind * l.rate; });
    var siteVal = ERP.sum(ls, function (l) { return l.rx * l.rate; }), billed = ERP.sum(ls, function (l) { return l.billed * l.rate; }), inBill = ERP.sum(ls, function (l) { return l.inBill * l.rate; });
    var matCost = ERP.sum(ls, function (l) { return l.item ? l.rx * I[l.item].rate : 0; });
    var exp = ERP.sum(S.expenses.filter(function (e) { return e.project === p && (e.status === 'approved' || e.status === 'part'); }), function (e) { return e.approved; });
    var oth = x.oth + exp, cost = matCost + x.lab + oth, over = ls.filter(function (l) { return l.over; }).length;
    var stage = !S.wo[p].length ? 'noWo' : boq.status === 'none' ? 'noBoq' : boq.status === 'returned' ? 'returned' : boq.status === 'draft' ? 'boqDraft' : boq.status === 'pending' ? 'boqAppr' : boq.status === 'returned' ? 'boqDraft' : over ? 'amend' : 'live';
    var live = stage === 'live' || stage === 'amend';
    return { id: p, name: x.name, client: S.clients[x.client].name, contract: contract, indVal: indVal, indPct: ERP.pct(indVal, contract), siteVal: siteVal, sitePct: ERP.pct(siteVal, contract),
      billed: billed, inBill: inBill, billable: Math.max(0, indVal - billed - inBill), matCost: live ? matCost : 0, lab: x.lab, oth: oth, cost: live ? cost : 0, margin: live ? billed - cost : 0,
      overLines: over, stage: stage, live: live, lines: ls };
  };
  ERP.STAGE = { noWo: 'Site created · no work order', returned: 'BOQ sent back', noBoq: 'Work order in · no BOQ', boqDraft: 'BOQ being prepared', boqAppr: 'BOQ with approval', live: 'Material moving', amend: 'BOQ amendment due' };
  ERP.health = function (S, p, issues) {
    var st = ERP.proj(S, p).stage;
    if (st !== 'live' && st !== 'amend') return { key: 'setup', label: 'Setting up', tone: 'neutral' };
    var is = (issues || ERP.issues(S)).filter(function (i) { return i.project === p; });
    if (is.some(function (i) { return ['PRN past needed-by', 'Not ordered', 'Supplier late', 'Challan not signed'].indexOf(i.kind) >= 0; })) return { key: 'late', label: 'Delayed', tone: 'stopped' };
    if (is.length) return { key: 'risk', label: 'At risk', tone: 'attention' };
    return { key: 'ok', label: 'On track', tone: 'done' };
  };

  /* ------------------------------------------------------------ central store */
  ERP.approvedLines = function (S) { var out = []; S.prns.forEach(function (r) { if (r.status === 'approved') r.lines.forEach(function (l, i) { out.push({ prn: r, l: l, idx: i, s: ERP.ls(l) }); }); }); return out; };
  ERP.storeRow = function (S, it) {
    var al = ERP.approvedLines(S).filter(function (x) { return x.l.item === it; });
    var on = S.store.on[it] || 0, aside = ERP.sum(al, function (x) { return x.s.aside; }), need = ERP.sum(al, function (x) { return x.s.toDecide + x.s.cart; });
    var order = 0, pend = 0, incoming = [];
    S.pos.forEach(function (po) { po.locs.forEach(function (lc) { if (lc.place !== 'STORE' || !lc.items[it]) return; var left = lc.items[it] - (lc.rcv[it] || 0); if (left <= 0) return;
      if (po.status === 'approved') { order += left; incoming.push({ po: po, qty: left }); } else pend += left; }); });
    var rev = ERP.underReview ? ERP.underReview(S, it) : 0, free = on - aside - rev, after = free + order - need;
    var st = need === 0 && aside === 0 ? { k: 'idle', label: 'Not needed now', tone: 'neutral' } : free >= need ? { k: 'enough', label: 'Enough', tone: 'done' } : after >= 0 ? { k: 'coming', label: 'Covered by orders', tone: 'info' } : { k: 'short', label: 'Short', tone: 'stopped' };
    return { item: it, on: on, aside: aside, rev: rev, free: free, need: need, order: order, pending: pend, after: after, st: st, value: on * I[it].rate, incoming: incoming, lines: al };
  };
  ERP.storeRows = function (S) { return Object.keys(I).map(function (it) { return ERP.storeRow(S, it); }); };
  ERP.siteHand = function (S, p, it) { var x = S.siteStock[p][it]; return x ? x.rx - x.iss - (x.out || 0) : 0; };

  /* ------------------------------------------------------------ stock everywhere: what is where, right now
     Procurement's view across every store and site. A store holds what is on its shelf (material set aside for
     PRNs and under review included). A site holds what reached it less what was issued to the people working.
     On the road is what left on a challan and has not been received yet. No history, only what is there now. */
  ERP.stockPlaces = function (S, o) {
    o = o || {}; var br = o.branch || 'ALL', sites = o.sites || Object.keys(S.projects);
    var st = Object.keys(S.stores || {}).filter(function (k) { return br === 'ALL' || S.stores[k].branch === br; }).map(function (k) {
      var s = S.stores[k]; return { key: k, kind: 'store', name: s.name, short: s.name.replace(/^Central Store\s*[—-]\s*/, '') + ' store', sub: s.location || '' };
    });
    var si = sites.filter(function (p) { return S.projects[p]; }).map(function (p) { var x = S.projects[p]; return { key: p, kind: 'site', name: x.name, short: x.name, sub: S.clients[x.client] ? S.clients[x.client].name : '' }; });
    return st.concat(si);
  };
  /* what is on a challan and not received yet, for challans that leave from or go to a place in view */
  ERP.roadLines = function (S, keys) {
    var out = [];
    S.challans.forEach(function (d) {
      if (d.status === 'done' || (keys && keys.indexOf(d.to) < 0 && keys.indexOf(d.from) < 0)) return;
      d.lines.forEach(function (l) { var left = l.qty - (l.rcv || 0); if (left > 0.0005) out.push({ dc: d, item: l.item, q: left }); });
    });
    return out;
  };
  var whereOf = function (S, it, places, road) {
    var rows = places.map(function (pl) { var q = pl.kind === 'store' ? (pl.key === 'STORE' ? S.store.on[it] || 0 : 0) : ERP.siteHand(S, pl.key, it); return Object.assign({}, pl, { q: Math.max(0, q) }); });
    var dcs = road.filter(function (x) { return x.item === it; }), onRoad = ERP.sum(dcs, function (x) { return x.q; });
    var total = ERP.sum(rows, function (r) { return r.q; }) + onRoad, share = function (q) { return total > 0 ? q / total * 100 : 0; };
    rows.forEach(function (r) { r.pct = share(r.q); });
    var kind = function (k) { return ERP.sum(rows.filter(function (r) { return r.kind === k; }), function (r) { return r.q; }); };
    return { item: it, rows: rows, dcs: dcs.map(function (x) { return { dc: x.dc, q: x.q, pct: share(x.q) }; }), total: total, store: kind('store'), site: kind('site'), road: onRoad,
      held: rows.filter(function (r) { return r.q > 0.0005; }).length + (onRoad > 0.0005 ? 1 : 0), rate: I[it].rate, value: total * I[it].rate };
  };
  ERP.stockWhere = function (S, it, o) { var places = ERP.stockPlaces(S, o); return whereOf(S, it, places, ERP.roadLines(S, places.map(function (p) { return p.key; }))); };
  /* every item, and the value held at each place: the share of the stock each store, site and the road holds */
  ERP.stockMap = function (S, o) {
    var places = ERP.stockPlaces(S, o), road = ERP.roadLines(S, places.map(function (p) { return p.key; }));
    var items = Object.keys(I).map(function (it) { return whereOf(S, it, places, road); });
    var at = places.map(function (pl, i) { var v = 0, n = 0; items.forEach(function (w) { var q = w.rows[i].q; if (q > 0.0005) { v += q * w.rate; n++; } }); return Object.assign({}, pl, { v: v, n: n }); });
    var dcs = {}; road.forEach(function (x) { dcs[x.dc.id] = x.dc; });
    var rv = ERP.sum(items, function (w) { return w.road * w.rate; }), rn = items.filter(function (w) { return w.road > 0.0005; }).length;
    var total = ERP.sum(at, function (p) { return p.v; }) + rv;
    at.forEach(function (p) { p.pct = total > 0 ? p.v / total * 100 : 0; });
    return { items: items, places: at, road: { v: rv, n: rn, pct: total > 0 ? rv / total * 100 : 0, dcs: Object.keys(dcs).map(function (k) { return dcs[k]; }) }, total: total };
  };

  /* ------------------------------------------------------------ approvals */
  var GMFIRST = { BOQ: 1, PRN: 1, BILL: 1, PO: 1, AMEND: 1 };
  ERP.activeMgmt = function (S) { return Object.keys(S.users).filter(function (u) { return S.users[u].role === 'MGMT' && S.users[u].active; }); };
  var active = function (S, u) { return u && S.users[u] && S.users[u].active ? u : null; };
  ERP.poProjects = function (S, po) { var ps = {}; po.locs.forEach(function (lc) { if (lc.place !== 'STORE') ps[lc.place] = 1; lc.alloc.forEach(function (a) { var r = S.prns.filter(function (x) { return x.id === a.prn; })[0]; if (r) ps[r.project] = 1; }); }); return Object.keys(ps); };
  /* A PRN from the site team goes to the project manager. One the PM raises himself needs no signature: he is
     the approver, and the BOQ's limits still stop it going past the estimate. A site with no PM: GM, then Management. */
  ERP.prnLevels = function (S, p, uid) { var pm = S.projects[p].pm; return !pm ? 2 : pm === uid ? 0 : 1; };
  ERP.chainOf = function (type, doc) {
    if (type === 'EXPENSE') return { levels: 1, level: 1, status: doc.status === 'pending' ? 'pending' : 'done', since: doc.submitted || doc.date, signed: [] };
    if (type === 'TRANSFER') return { levels: 1, level: 1, status: doc.status === 'pending' ? 'pending' : 'done', since: doc.date, signed: [] };
    return doc.chain;
  };
  ERP.projectOf = function (S, type, doc) {
    if (type === 'BOQ') return doc._p; if (type === 'COMPARISON') return null; if (type === 'PO') return ERP.poProjects(S, doc)[0] || null;
    if (type === 'TRANSFER') return doc.from; if (type === 'DAMAGE') return doc.store === 'STORE' ? 'STORE' : doc.store; return doc.project;
  };
  ERP.deskAt = function (S, type, doc, lv) {
    var c = ERP.chainOf(type, doc), signers = c.signed.map(function (s) { return s.by; }), mg;
    var mgmt = function (role, note) { return { desk: 'MGMT', role: role || 'Management', who: ERP.activeMgmt(S).filter(function (u) { return signers.indexOf(u) < 0 || (c.signed.filter(function (s) { return s.by === u; })[0] || {}).lv === lv; }), note: note || '' }; };
    if (type === 'TRANSFER') { var sp = S.projects[doc.from], w = active(S, sp.keeper) || active(S, sp.head) || active(S, sp.pm); return w ? { desk: 'SITE', role: 'Site being asked · ' + sp.name, who: [w], note: '' } : mgmt('Management', 'No keeper, head or PM on ' + sp.name); }
    if (type === 'DAMAGE' && lv === 2) return mgmt('Management', 'after Procurement has checked it');
    if (type === 'DAMAGE') { var pr = Object.keys(S.users).filter(function (u) { return S.users[u].role === 'PROC' && S.users[u].active; }); return pr.length ? { desk: 'PROC', role: 'Procurement', who: pr, note: '' } : mgmt('Management', 'No Procurement login is active'); }
    if (type === 'EXPENSE') { var gm = active(S, S.projects[doc.project].gm); return gm ? { desk: 'GM', role: 'General Manager of ' + S.projects[doc.project].name, who: [gm], note: '' } : mgmt(); }
    if (type === 'PRN' && c.levels === 1) { var pm = active(S, S.projects[doc.project].pm); return pm ? { desk: 'PM', role: 'Project Manager of ' + S.projects[doc.project].name, who: [pm], note: '' } : mgmt(); }
    if (lv === 1 && GMFIRST[type]) {
      if (type === 'PO') {
        var gms = ERP.poProjects(S, doc).map(function (p) { return S.projects[p].gm; }).filter(function (g, i, a) { return g && a.indexOf(g) === i; });
        if (gms.length === 1 && active(S, gms[0])) return { desk: 'GM', role: 'General Manager of the project it serves', who: [gms[0]], note: '' };
        return mgmt('Management', gms.length > 1 ? 'Serves projects of more than one GM' : 'A stock top-up for the store, no project behind it');
      }
      var p = ERP.projectOf(S, type, doc), g = p && active(S, S.projects[p].gm);
      if (g) return { desk: 'GM', role: 'General Manager of ' + S.projects[p].name, who: [g], note: '' };
      return mgmt('Management', 'The project has no GM');
    }
    return mgmt(lv === 2 ? 'Management · not the level 1 signer' : 'Management');
  };
  ERP.desk = function (S, type, doc) { return ERP.deskAt(S, type, doc, ERP.chainOf(type, doc).level); };
  ERP.canSign = function (S, uid, type, doc) {
    var c = ERP.chainOf(type, doc); if (!c || c.status !== 'pending') return false;
    var d = ERP.desk(S, type, doc), r = ERP.role(S, uid);
    var ok = { PM: ['PM'], GM: ['GM', 'MGMT'], MGMT: ['MGMT'], SITE: ['SITE', 'PM', 'KEEPER'], PROC: ['PROC'] }[d.desk] || [];
    return ok.indexOf(r) >= 0 && d.who.indexOf(uid) >= 0;
  };
  ERP.cmpLanded = function (cmp, sup) {
    var basic = 0, n = 0, t = cmp.terms[sup] || {};
    cmp.items.forEach(function (x) { var r = Number(cmp.quotes[sup] && cmp.quotes[sup][x.item]) || 0; if (r) n++; basic += r * x.qty; });
    return { basic: basic, landed: basic * (1 - (Number(t.disc) || 0) / 100) + (Number(t.freight) || 0), complete: n === cmp.items.length, quoted: n };
  };
  ERP.cmpBest = function (cmp) { var b = null, bv = 0; cmp.sups.forEach(function (s) { var l = ERP.cmpLanded(cmp, s); if (l.complete && (b === null || l.landed < bv)) { b = s; bv = l.landed; } }); return b; };
  ERP.poValue = function (po) { return ERP.sum(po.lines, function (l) { return l.qty * l.rate * (1 + l.gst / 100); }); };
  ERP.poBasic = function (po) { return ERP.sum(po.lines, function (l) { return l.qty * l.rate; }); };
  ERP.poRecv = function (po) { var o = 0, r = 0; po.locs.forEach(function (lc) { Object.keys(lc.items).forEach(function (it) { o += lc.items[it] * I[it].rate; r += Math.min(lc.rcv[it] || 0, lc.items[it]) * I[it].rate; }); }); return { pct: ERP.pct(r, o), full: r >= o - 0.5, none: r === 0 }; };
  ERP.poState = function (S, po) {
    if (po.status === 'draft') return { label: 'Draft · not sent', tone: 'neutral' };
    if (po.status === 'returned') return { label: 'Sent back', tone: 'stopped' };
    if (po.status === 'pending') { var d = ERP.desk(S, 'PO', po); return { label: 'Waiting · level ' + po.chain.level + ' · ' + d.who.map(function (u) { return ERP.uname(S, u); }).join(' or '), tone: 'info' }; }
    var r = ERP.poRecv(po);
    if (r.full) return { label: 'Fully received', tone: 'done' };
    var late = po.expected < ERP.TODAY;
    return { label: (r.none ? 'Approved · nothing received' : 'Partly received · ' + r.pct + '%') + (late ? ' · ' + ERP.days(po.expected, ERP.TODAY) + ' days late' : ''), tone: late ? 'attention' : 'info' };
  };

  ERP.approvals = function (S) {
    var out = [], add = function (type, id, doc, project, by, on, summary, amount) {
      var c = ERP.chainOf(type, doc); if (!c || c.status !== 'pending') return;
      out.push({ key: type + ':' + id, type: type, id: id, doc: doc, project: project, by: by, on: on, summary: summary, amount: amount, chain: c, days: Math.max(0, ERP.days(c.since, ERP.TODAY)) });
    };
    Object.keys(S.boqs).forEach(function (p) { var b = S.boqs[p]; b._p = p; if (b.chain) add('BOQ', b.no, b, p, b.by, b.on, S.wo[p].length + ' lines · ' + S.projects[p].wo + ' · up to ' + b.overPct + '% over estimate allowed', ERP.proj(S, p).contract); });
    S.prns.forEach(function (r) { add('PRN', r.id, r, r.project, r.by, r.raised, r.lines.length + (r.lines.length === 1 ? ' line' : ' lines') + ' · needed by ' + ERP.d(r.need), null); });
    S.cmps.forEach(function (c) { add('COMPARISON', c.id, c, null, c.by, c.on, c.chosen ? ERP.SUPPLIERS[c.chosen].name + ' chosen · ' + c.items.length + ' items' + (c.reason ? ' · ' + c.reason : '') : c.items.length + ' items · no supplier chosen yet', c.chosen ? ERP.cmpLanded(c, c.chosen).landed : null); });
    S.pos.forEach(function (po) { add('PO', po.id, po, ERP.poProjects(S, po)[0] || null, po.by, po.date, ERP.SUPPLIERS[po.sup].name + ' · ' + po.lines.length + ' lines · ' + po.locs.map(function (l) { return l.place === 'STORE' ? 'central store' : S.projects[l.place].name; }).join(' + '), ERP.poValue(po)); });
    S.bills.forEach(function (b) { add('BILL', b.id, b, b.project, b.by, b.date, 'RA bill ' + b.ra + ' to ' + S.clients[S.projects[b.project].client].name, ERP.billValue(S, b)); });
    S.expenses.forEach(function (e) { add('EXPENSE', e.id, e, e.project, e.by, e.date, e.cat + ' · ' + e.desc, e.amt); });
    (S.amendReqs || []).forEach(function (a) { add('AMEND', a.id, a, a.project, a.by, a.on, 'Raise ' + a.lines.length + (a.lines.length === 1 ? ' line' : ' lines') + ' of ' + S.boqs[a.project].no + ' · ' + a.lines.map(function (l) { return 'line ' + l.ln + ' ' + (l.qty > 0 ? '+' : '') + ERP.num(l.qty); }).join(', '), null); });
    (S.dmgs || []).forEach(function (d) { add('DAMAGE', d.id, d, 'STORE', d.by, d.date, d.lines.map(function (l) { return ERP.LOSS[l.kind] + ' ' + ERP.q(l.qty, l.item) + ' ' + ERP.iname(l.item); }).join(', ') + ' · ' + ({ audit: 'stock audit', dispatch: 'while packing', direct: 'reported at the store' }[d.source]), null); });
    S.transfers.forEach(function (t) { add('TRANSFER', t.id, t, t.from, t.by, t.date, 'Send ' + ERP.q(t.qty, t.item) + ' ' + ERP.iname(t.item) + ' to ' + S.projects[t.to].name + ' · for ' + t.prn, null); });
    return out.sort(function (a, b) { return b.days - a.days; });
  };
  ERP.mine = function (S, uid) { return ERP.approvals(S).filter(function (a) { return ERP.canSign(S, uid, a.type, a.doc); }); };
  ERP.everyWaiting = function (S, uid) { var r = ERP.role(S, uid), sc = ERP.scope(S, uid); return ERP.approvals(S).filter(function (a) { return r === 'MGMT' || (r === 'GM' && a.project && sc.indexOf(a.project) >= 0); }); };

  /* ------------------------------------------------------------ issues, worked out live */
  ERP.issues = function (S) {
    var out = [], T = ERP.TODAY, add = function (o) { out.push(o); };
    S.challans.forEach(function (dc) {
      var n = ERP.days(dc.date, T);
      if (dc.status === 'transit' && n >= 1) add({ key: 'dc-' + dc.id, kind: 'Not received', grp: 'Deliveries', tone: 'stopped', project: dc.to, owner: 'SITE', who: ['MGMT', 'GM', 'PM', 'SITE', 'KEEPER', 'STORE'], days: n, title: dc.id + ' has not been received at ' + ERP.pname(S, dc.to), detail: 'Dispatched from ' + ERP.pname(S, dc.from) + ' ' + ERP.dW(n) + ' ago · nothing entered by the site', go: ['challan', { id: dc.id }] });
      if (dc.status === 'part') { var dst = ERP.dcState(dc); add({ key: 'sh-' + dc.id, kind: 'Part received', grp: 'Deliveries', tone: 'stopped', project: dc.to, owner: dc.from === 'STORE' ? 'STORE' : 'SITE', who: ['MGMT', 'GM', 'PM', 'SITE', 'KEEPER', 'STORE'], days: ERP.days(dc.signedAt, T), title: dc.id + ' short delivered at ' + ERP.pname(S, dc.to), detail: ERP.num(dst.got) + ' of ' + ERP.num(dst.sent) + ' received · ' + ERP.num(dst.left) + ' not received', go: ['challan', { id: dc.id }] }); }
    });
    S.prns.forEach(function (r) {
      if (r.status === 'returned') add({ key: 'rt-' + r.id, kind: 'PRN sent back', grp: 'Documents', tone: 'attention', project: r.project, owner: 'SITE', who: ['SITE', 'PM'], days: ERP.days(r.chain.since, T), title: r.id + ' was sent back', detail: r.returnNote || '', go: ['prn', { id: r.id }] });
      if (r.status !== 'approved' || r.need >= T) return;
      var full = r.lines.every(function (l) { return l.dlv + (l.short || 0) >= l.qty; }); if (full) return;
      var undecided = r.lines.some(function (l) { var s = ERP.ls(l); return s.toDecide + s.cart > 0; });
      var st = ERP.prnState(S, r);
      if (undecided) add({ key: 'no-' + r.id, kind: 'Not ordered', grp: 'Orders and stock', tone: 'attention', project: r.project, owner: 'PROC', who: ['MGMT', 'GM', 'PM', 'SITE', 'PROC'], days: ERP.days(r.need, T), title: r.id + ' was needed ' + ERP.d(r.need) + ' and is not all ordered', detail: r.lines.filter(function (l) { var s = ERP.ls(l); return s.toDecide + s.cart; }).map(function (l) { var s = ERP.ls(l); return ERP.q(s.toDecide + s.cart, l.item) + ' ' + ERP.iname(l.item); }).join(', '), go: ['prn', { id: r.id }] });
      else add({ key: 'lt-' + r.id, kind: 'PRN past needed-by', grp: 'Deliveries', tone: 'attention', project: r.project, owner: r.lines.some(function (l) { return ERP.ls(l).aside; }) ? 'STORE' : r.lines.some(function (l) { return l.ord; }) ? 'PROC' : 'SITE', who: ['MGMT', 'GM', 'PM', 'SITE', 'STORE', 'PROC'], days: ERP.days(r.need, T), title: r.id + ' was needed ' + ERP.d(r.need) + ' — ' + st.pct + '% at site', detail: st.parts ? st.parts.join(' · ') : '', go: ['prn', { id: r.id }] });
    });
    S.pos.forEach(function (po) {
      if (po.status !== 'approved' || po.expected >= T || ERP.poRecv(po).full) return;
      var waitP = po.locs.filter(function (lc) { return lc.place !== 'STORE' && Object.keys(lc.items).some(function (it) { return (lc.rcv[it] || 0) < lc.items[it]; }); }).map(function (lc) { return lc.place; });
      add({ key: 'po-' + po.id, kind: 'Supplier late', grp: 'Orders and stock', tone: 'attention', project: waitP[0] || null, owner: 'PROC', who: ['MGMT', 'GM', 'PROC', 'STORE'], days: ERP.days(po.expected, T), title: po.id + ' from ' + ERP.SUPPLIERS[po.sup].name + ' is ' + ERP.days(po.expected, T) + ' days late', detail: 'Due ' + ERP.d(po.expected) + ' · ' + ERP.poRecv(po).pct + '% received', go: ['po', { id: po.id }] });
    });
    ERP.storeRows(S).forEach(function (r) {
      if (r.st.k !== 'short') return;
      add({ key: 'st-' + r.item, kind: 'Short in store', grp: 'Orders and stock', tone: 'attention', project: null, owner: 'PROC', who: ['MGMT', 'PROC', 'STORE'], days: 0, title: ERP.iname(r.item) + ': ' + ERP.q(-r.after, r.item) + ' short', detail: ERP.q(r.free, r.item) + ' free · ' + ERP.q(r.order, r.item) + ' on order · ' + ERP.q(r.need, r.item) + ' needed', go: ['stockItem', { item: r.item }] });
    });
    Object.keys(S.projects).forEach(function (p) {
      var x = ERP.proj(S, p);
      var amP = ERP.amendPending(S, p);
      if (x.overLines && S.boqs[p].status === 'approved') add({ key: 'ob-' + p, kind: 'Over the BOQ', grp: 'Documents', tone: 'attention', project: p, owner: amP ? 'GM' : 'PLAN', who: ['MGMT', 'GM', 'PM', 'PLAN'], days: 6, title: x.name + ': ' + x.overLines + ' BOQ lines indented past the estimate', detail: amP ? amP.id + ' is with ' + ERP.desk(S, 'AMEND', amP).who.map(function (u) { return ERP.uname(S, u); }).join(' or ') + ' to sign' : S.boqs[p].no + ' needs an amendment', go: ['boq', { project: p }] });
      if (x.live && x.margin < 0) add({ key: 'mg-' + p, kind: 'Cost above billing', grp: 'Money', tone: 'stopped', project: p, owner: 'BILL', who: ['MGMT', 'GM'], days: 0, title: x.name + ' has cost ' + ERP.money(x.cost) + ' and billed ' + ERP.money(x.billed), detail: ERP.money(x.billable) + ' of indented material is not billed yet', go: ['project', { id: p }] });
      var lb = ERP.lastBill(S, p);
      if (x.live && x.billable > 500000 && lb && ERP.days(lb.date, T) > 30) add({ key: 'bb-' + p, kind: 'Billing behind', grp: 'Money', tone: 'attention', project: p, owner: 'BILL', who: ['BILL', 'MGMT', 'GM'], days: ERP.days(lb.date, T), title: x.name + ': ' + ERP.money(x.billable) + ' billable, last bill ' + ERP.d(lb.date), detail: x.inBill ? ERP.money(x.inBill) + ' is in a bill not yet raised' : '', go: ['billsheet', { project: p }] });
    });
    ERP.approvals(S).forEach(function (a) {
      if (a.days <= 2) return;
      var d = ERP.desk(S, a.type, a.doc);
      add({ key: 'ap-' + a.key, kind: 'Approval waiting', grp: 'Documents', tone: 'attention', project: a.project, owner: d.desk === 'MGMT' ? 'MGMT' : d.desk === 'SITE' ? 'SITE' : d.desk, who: ['MGMT', 'GM', 'PLAN', 'PROC', 'BILL', 'PM', 'SITE'].filter(function (r) { return r === 'MGMT' || r === 'GM' || ((a.type === 'BOQ' || a.type === 'AMEND') && r === 'PLAN') || ((a.type === 'PO' || a.type === 'COMPARISON') && r === 'PROC') || (a.type === 'BILL' && r === 'BILL') || ((a.type === 'PRN' || a.type === 'EXPENSE') && (r === 'PM' || r === 'SITE')); }), days: a.days, title: a.id + ' has been with ' + d.who.map(function (u) { return ERP.uname(S, u); }).join(' or ') + ' for ' + a.days + ' days', detail: ERP.TYPE[a.type] + ' · ' + a.summary, go: ['approvals', {}] });
    });
    S.expenses.forEach(function (e) { if (e.status === 'returned') add({ key: 'ex-' + e.id, kind: 'Expense sent back', grp: 'Money', tone: 'attention', project: e.project, owner: 'SITE', who: ['SITE', 'PM'], days: 0, title: e.id + ' was sent back', detail: e.note, go: ['expenses', {}] }); });
    return out.sort(function (a, b) { return (a.tone === 'stopped' ? 0 : 1) - (b.tone === 'stopped' ? 0 : 1) || b.days - a.days; });
  };
  ERP.myIssues = function (S, uid, all) { var r = ERP.role(S, uid), sc = ERP.scope(S, uid); return (all || ERP.issues(S)).filter(function (i) { return i.who.indexOf(r) >= 0 && (!i.project || sc.indexOf(i.project) >= 0); }); };
  ERP.OWNER = { MGMT: 'Management', GM: 'General Manager', PM: 'Project Manager', PLAN: 'Planning', SITE: 'Site', STORE: 'Store', PROC: 'Procurement', BILL: 'Billing' };

  /* ------------------------------------------------------------ actions */
  var findPrn = function (S, id) { var r = S.prns.filter(function (x) { return x.id === id; })[0]; if (!r) fail('No such PRN'); return r; };
  var log = function (S, uid, type, doc, project, what) { S.decisions.unshift({ at: ERP.TODAY, by: uid, type: type, doc: doc, project: project, what: what }); };
  var newChain = function (levels, uid) { return { levels: levels, level: 1, status: 'pending', since: ERP.TODAY, signed: [], events: [{ at: ERP.TODAY, by: uid, act: 'Sent for approval' }] }; };
  var mustScope = function (S, uid, p) { if (ERP.scope(S, uid).indexOf(p) < 0) fail('That project is not one of yours'); };
  var mustRole = function (S, uid, roles, what) { if (roles.indexOf(ERP.role(S, uid)) < 0) fail('A ' + ERP.ROLES[ERP.role(S, uid)].label + ' login cannot ' + what); };

  /* A PRN is typed against BOQ lines (r.ask: line, item, qty) and rolled up to one line per item (r.lines),
     which is what the store and Procurement work from — as the real system does on approval. */
  ERP.savePrn = function (S, uid, f, submit) {
    mustRole(S, uid, ['SITE', 'PM'], 'raise a PRN'); mustScope(S, uid, f.project);
    if (S.boqs[f.project].status !== 'approved') fail('The BOQ for ' + ERP.pname(S, f.project) + ' is not approved yet, so no PRN can be raised');
    var comps = ERP.boqComps(S, f.project), b0 = S.boqs[f.project], mode = ERP.policy(b0).mode;
    var ask = (f.ask || (f.lines || []).map(function (l) { return { ln: ERP.homeLine(S, f.project, l.item), item: l.item, qty: l.qty }; }))
      .filter(function (a) { return a.item && Number(a.qty) > 0; }).map(function (a) { return { ln: Number(a.ln), item: a.item, qty: Number(a.qty) }; });
    if (!ask.length) fail('Type a quantity against at least one line');
    if (!f.need) fail('Choose the date the site needs it by');
    if (submit && f.need < ERP.TODAY) fail('The needed-by date is in the past');
    ask.forEach(function (a) { if (!comps.some(function (c) { return c.ln === a.ln && c.item === a.item; })) fail(ERP.iname(a.item) + ' is not on line ' + a.ln + ' of the BOQ for ' + ERP.pname(S, f.project)); });
    var r = f.id ? findPrn(S, f.id) : null;
    if (r && ['draft', 'returned'].indexOf(r.status) < 0) fail('Only a draft or a sent-back PRN can be changed');
    if (!r) { r = { id: ERP.nextId(S, 'PRN', 'PRN'), project: f.project, by: uid, raised: ERP.TODAY, status: 'draft', chain: null, lines: [] }; S.prns.unshift(r); }
    var order = [], rolled = {};
    ask.forEach(function (a) { if (!(a.item in rolled)) { order.push(a.item); rolled[a.item] = 0; } rolled[a.item] += a.qty; });
    r.project = f.project; r.need = f.need; r.ask = ask;
    r.lines = order.map(function (it) { return { item: it, qty: rolled[it], store: 0, cart: 0, ord: 0, xfer: 0, xsent: 0, sent: 0, dlv: 0, direct: 0 }; });
    if (submit && mode !== 'none') {
      ask.forEach(function (a) {
        var c = comps.filter(function (x) { return x.ln === a.ln && x.item === a.item; })[0];
        var waiting = ERP.sum(S.prns.filter(function (x) { return x !== r && x.project === f.project && x.status === 'pending' && !x.replace; }), function (x) { return ERP.sum(ERP.prnAsk(S, x).filter(function (y) { return y.ln === a.ln && y.item === a.item; }), function (y) { return y.qty; }); });
        if (c.ind + waiting + a.qty > c.lim + 0.0005) fail('Line ' + c.ln + c.sub + ' · ' + ERP.iname(a.item) + ': only ' + ERP.q(Math.max(0, c.lim - c.ind - waiting), a.item) + ' more can be asked for — ' + (mode === 'stop' ? 'this BOQ is a hard stop at the estimate' : 'that is the estimate plus the ' + ERP.policy(b0).pct + '% allowance') + '. Ask Planning to amend the BOQ.');
      });
    }
    if (submit) {
      var resend = r.status === 'returned', lv = ERP.prnLevels(S, r.project, uid);
      r.raised = ERP.TODAY; r.chain = newChain(lv, uid); if (resend) r.chain.events.unshift({ at: ERP.TODAY, by: uid, act: 'Changed and sent again' }); delete r.returnNote;
      if (lv === 0) { r.status = 'approved'; r.chain.status = 'approved'; r.chain.level = 0; r.chain.events = [{ at: ERP.TODAY, by: uid, act: 'Raised by the project manager · no approval needed' }]; log(S, uid, 'PRN', r.id, r.project, 'Raised by the PM · approved'); }
      else r.status = 'pending';
    }
    return r;
  };
  /* What each asked line comes to against its estimate, for the PRN page and the approval sheet. */
  ERP.prnAskRows = function (S, r) {
    var comps = ERP.boqComps(S, r.project), mode = ERP.policy(S.boqs[r.project]).mode;
    return ERP.prnAsk(S, r).map(function (a) {
      var c = comps.filter(function (x) { return x.ln === a.ln && x.item === a.item; })[0] || { sub: '', est: 0, ind: 0, ra: false, lim: Infinity };
      var before = r.status === 'approved' ? c.ind - a.qty : c.ind, bal = Math.max(0, c.est - before), over = c.ra ? 0 : Math.max(0, a.qty - bal);
      return { ln: a.ln, sno: a.ln + c.sub, item: a.item, qty: a.qty, est: c.est, ra: c.ra, over: over, overPct: c.est ? over / c.est * 100 : 0, bad: mode === 'stop' || before + a.qty > c.lim + 0.0005 };
    });
  };
  ERP.discardPrn = function (S, uid, id) { var r = findPrn(S, id); if (r.status !== 'draft' || r.by !== uid) fail('Only your own draft can be discarded'); S.prns.splice(S.prns.indexOf(r), 1); };

  var docFor = function (S, type, id) {
    var pick = function (arr) { return arr.filter(function (x) { return x.id === id; })[0]; };
    if (type === 'BOQ') { var p = Object.keys(S.boqs).filter(function (k) { return S.boqs[k].no === id; })[0]; var b = S.boqs[p]; b._p = p; return b; }
    return pick({ PRN: S.prns, COMPARISON: S.cmps, PO: S.pos, BILL: S.bills, EXPENSE: S.expenses, TRANSFER: S.transfers, AMEND: S.amendReqs || [], DAMAGE: S.dmgs || [] }[type]);
  };
  ERP.docFor = docFor;
  ERP.approve = function (S, uid, type, id) {
    var doc = docFor(S, type, id); if (!doc) fail('Not found');
    if (!ERP.canSign(S, uid, type, doc)) { var c0 = ERP.chainOf(type, doc); if (c0 && c0.signed.some(function (s) { return s.by === uid; })) fail('You signed level 1. Level 2 has to be somebody else.'); fail('This is not yours to sign at this level'); }
    if (type === 'EXPENSE') return ERP.decideExpense(S, uid, id, 'approve');
    if (type === 'TRANSFER') return ERP.decideTransfer(S, uid, id, true, '');
    if (type === 'AMEND') checkAmend(S, doc.project, amendRows(S, doc.project, doc.lines));
    var c = doc.chain, lv = c.level, p = ERP.projectOf(S, type, doc);
    c.signed.push({ by: uid, at: ERP.TODAY, lv: lv }); c.events.push({ at: ERP.TODAY, by: uid, act: lv < c.levels ? 'Signed level ' + lv : 'Approved' });
    if (lv >= c.levels) {
      c.status = 'approved';
      if (type === 'BILL') { doc.status = 'raised'; doc.date = ERP.TODAY; } else doc.status = 'approved';
      if (type === 'BOQ') ERP.boqLocked(S, p);
      if (type === 'AMEND') applyAmend(S, uid, p, amendRows(S, p, doc.lines), doc.why, doc.id, doc.by);
      log(S, uid, type, id, p, c.levels > 1 ? 'Approved · level 2 of 2' : 'Approved');
      if (type === 'COMPARISON' && doc.plan && !doc.po) { var po = buildPo(S, doc.by, planPo(S, doc), true); doc.po = po.id; log(S, uid, 'PO', po.id, ERP.poProjects(S, po)[0] || null, 'Placed from ' + doc.id); return id + ' approved. ' + po.id + ' to ' + ERP.SUPPLIERS[po.sup].name + ' is placed and is with ' + ERP.desk(S, 'PO', po).who.map(function (u) { return ERP.uname(S, u); }).join(' or ') + ' to sign.'; }
      return id + ' approved.' + (type === 'PRN' ? ' It is now with Procurement to decide store or buy.' : type === 'PO' ? ' The supplier can deliver.' : type === 'BILL' ? ' It is raised to the client.' : type === 'BOQ' ? ' The BOQ is locked and sites can raise PRNs against it.' : type === 'COMPARISON' ? ' Procurement can place the order from it.' : type === 'AMEND' ? ' The BOQ limit is raised and the site can indent the extra quantity.' : '');
    }
    c.level = lv + 1; c.since = ERP.TODAY;
    log(S, uid, type, id, p, 'Signed level ' + lv + ' of ' + c.levels);
    return id + ' signed. It is now with ' + ERP.desk(S, type, doc).who.map(function (u) { return ERP.uname(S, u); }).join(' or ') + ' for level ' + c.level + '.';
  };
  ERP.sendBack = function (S, uid, type, id, note) {
    if (!note || !note.trim()) fail('Say what has to be fixed');
    var doc = docFor(S, type, id); if (!ERP.canSign(S, uid, type, doc)) fail('This is not yours to send back');
    if (type === 'EXPENSE') return ERP.decideExpense(S, uid, id, 'return', null, note);
    if (type === 'TRANSFER') return ERP.decideTransfer(S, uid, id, false, note);
    var c = doc.chain; c.status = 'returned'; c.since = ERP.TODAY; c.events.push({ at: ERP.TODAY, by: uid, act: 'Sent back', note: note });
    doc.status = 'returned'; doc.returnNote = note;
    if (type === 'BOQ') doc.status = 'returned';
    log(S, uid, type, id, ERP.projectOf(S, type, doc), 'Sent back · ' + note);
    return id + ' sent back to ' + ERP.uname(S, doc.by) + '.';
  };

  ERP.decidePrn = function (S, uid, id, dec) {
    mustRole(S, uid, ['PROC'], 'decide store or buy');
    var r = findPrn(S, id); if (r.status !== 'approved') fail('Only an approved PRN can be decided');
    var useStore = {};
    dec.forEach(function (d) {
      var l = r.lines[d.idx], s = ERP.ls(l), st = Number(d.store) || 0, by = Number(d.buy) || 0, xq = Number(d.xferQty) || 0;
      if (st < 0 || by < 0 || xq < 0) fail('Quantities cannot be negative');
      if (st + by + xq > s.toDecide + 0.0005) fail(ERP.iname(l.item) + ': only ' + ERP.q(s.toDecide, l.item) + ' is still to decide');
      useStore[l.item] = (useStore[l.item] || 0) + st;
      if (xq && !d.xferFrom) fail('Choose the site to ask for ' + ERP.iname(l.item));
      if (xq && ERP.siteHand(S, d.xferFrom, l.item) < xq) fail(ERP.pname(S, d.xferFrom) + ' holds only ' + ERP.q(ERP.siteHand(S, d.xferFrom, l.item), l.item));
    });
    Object.keys(useStore).forEach(function (it) { var free = ERP.storeRow(S, it).free; if (useStore[it] > free + 0.0005) fail(ERP.iname(it) + ': only ' + ERP.q(free, it) + ' is free in the store'); });
    var a = [], b = [], x = [];
    dec.forEach(function (d) {
      var l = r.lines[d.idx], st = Number(d.store) || 0, by = Number(d.buy) || 0, xq = Number(d.xferQty) || 0;
      if (st) { l.store += st; a.push(ERP.q(st, l.item) + ' ' + ERP.iname(l.item)); }
      if (by) { l.cart += by; b.push(ERP.q(by, l.item) + ' ' + ERP.iname(l.item)); }
      if (xq) { l.xfer += xq; var t = { id: ERP.nextId(S, 'TR', 'TR'), from: d.xferFrom, to: r.project, prn: r.id, idx: d.idx, item: l.item, qty: xq, status: 'pending', by: uid, date: ERP.TODAY, note: '' }; S.transfers.unshift(t); x.push(t.id + ' to ' + ERP.pname(S, d.xferFrom)); }
    });
    if (!a.length && !b.length && !x.length) fail('Nothing to confirm');
    return r.id + ': ' + [a.length ? 'store sends ' + a.join(', ') : '', b.length ? 'added to the cart ' + b.join(', ') : '', x.length ? 'asked ' + x.join(', ') : ''].filter(Boolean).join(' · ') + '.';
  };

  ERP.cart = function (S) {
    var by = {}, add = function (it, pt) { var g = by[it] || (by[it] = { item: it, total: 0, parts: [] }); g.total += pt.qty; g.parts.push(pt); };
    S.prns.forEach(function (r) { if (r.status !== 'approved') return; r.lines.forEach(function (l, i) { if (l.cart) add(l.item, { prn: r.id, idx: i, project: r.project, need: r.need, qty: l.cart }); }); });
    (S.sreqs || []).forEach(function (q) { if (q.status === 'closed') return; q.lines.forEach(function (l, i) { if (l.cart) add(l.item, { sr: q.id, idx: i, project: 'STORE', need: q.need, qty: l.cart, forWhom: q.forWhom }); }); });
    return Object.keys(by).map(function (k) { by[k].parts.sort(function (a, b) { return a.need < b.need ? -1 : 1; }); return by[k]; });
  };
  /* a cart part is a PRN line or a store-request line */
  var srOf = function (S, id) { var q = (S.sreqs || []).filter(function (x) { return x.id === id; })[0]; if (!q) fail('No such store request'); return q; };
  ERP.srLeft = function (l) { return Math.max(0, l.qty - (l.cart || 0) - (l.ord || 0) - (l.rcv || 0) - (l.declined || 0)); };
  ERP.cartSet = function (S, uid, prn, idx, qty) {
    mustRole(S, uid, ['PROC'], 'change the cart');
    var q = Number(qty) || 0, l, max;
    if (/^SR\//.test(prn)) { l = srOf(S, prn).lines[idx]; max = (l.cart || 0) + ERP.srLeft(l); }
    else { l = findPrn(S, prn).lines[idx]; max = l.cart + ERP.ls(l).toDecide; }
    if (q < 0) fail('Quantity cannot be negative'); if (q > max + 0.0005) fail('At most ' + ERP.q(max, l.item) + ' can be bought for ' + prn);
    l.cart = q;
  };
  ERP.cartToStore = function (S, uid, prn, idx) {
    mustRole(S, uid, ['PROC'], 'change the cart');
    var l = findPrn(S, prn).lines[idx], n = Math.min(l.cart, Math.max(0, ERP.storeRow(S, l.item).free));
    if (n <= 0) fail('Nothing of this item is free in the store');
    l.cart -= n; l.store += n; return ERP.q(n, l.item) + ' ' + ERP.iname(l.item) + ' for ' + prn + ' will come from the store.';
  };

  ERP.newCmp = function (S, uid, items) {
    mustRole(S, uid, ['PROC'], 'start a rate comparison');
    var cart = ERP.cart(S).filter(function (g) { return items.indexOf(g.item) >= 0; });
    if (!cart.length) fail('Tick at least one item in the cart');
    var c = { id: ERP.nextId(S, 'CMP', 'CMP'), items: cart.map(function (g) { return { item: g.item, qty: g.total }; }), sups: ['DEC', 'SBC'], quotes: { DEC: {}, SBC: {}, HSG: {} },
      terms: { DEC: { disc: 0, freight: 0, credit: 45, days: 5, dest: 'STORE' }, SBC: { disc: 0, freight: 0, credit: 30, days: 7, dest: 'STORE' }, HSG: { disc: 0, freight: 0, credit: 30, days: 7, dest: 'STORE' } },
      chosen: null, reason: '', status: 'draft', by: uid, on: ERP.TODAY, po: '', chain: null };
    c.items.forEach(function (x) { c.quotes.DEC[x.item] = I[x.item].last; c.quotes.SBC[x.item] = Math.round(I[x.item].last * 1.02); });
    S.cmps.unshift(c); return c;
  };
  ERP.submitCmp = function (S, uid, id, sup, reason) {
    var c = S.cmps.filter(function (x) { return x.id === id; })[0]; if (!c || ['draft', 'returned'].indexOf(c.status) < 0) fail('This comparison cannot be sent now');
    var l = ERP.cmpLanded(c, sup); if (!l.complete) fail(ERP.SUPPLIERS[sup].name + ' has not quoted every item');
    var best = ERP.cmpBest(c); if (best !== sup && !(reason || '').trim()) fail('Say why you chose ' + ERP.SUPPLIERS[sup].name + ' over ' + ERP.SUPPLIERS[best].name + ', which lands cheaper');
    c.chosen = sup; c.reason = (reason || '').trim(); c.status = 'pending'; c.chain = newChain(2, uid);
    return c.id + ' sent to Management with ' + ERP.SUPPLIERS[sup].name + ' chosen.';
  };

  ERP.createPo = function (S, uid, f, submit) {
    mustRole(S, uid, ['PROC'], 'place an order');
    return buildPo(S, uid, f, submit);
  };
  var buildPo = function (S, uid, f, submit) {
    if (!f.sup) fail('Choose the supplier');
    var items = Object.keys(f.items).filter(function (it) { return Number(f.items[it].qty) > 0; });
    if (!items.length) fail('Type an order quantity for at least one item');
    items.forEach(function (it) { if (!(Number(f.items[it].rate) > 0)) fail(ERP.iname(it) + ' needs a rate'); });
    if (!f.expected) fail('Choose the expected delivery date');
    var po = { id: ERP.nextId(S, 'PO', 'PO'), sup: f.sup, date: ERP.TODAY, expected: f.expected, status: submit ? 'pending' : 'draft', cmp: f.cmp || '', by: uid, notes: f.notes || '', freight: Number(f.freight) || 0, lines: [], locs: [], rcpts: [], chain: submit ? newChain(2, uid) : null };
    var loc = function (place) { var x = po.locs.filter(function (l) { return l.place === place; })[0]; if (!x) { x = { place: place, items: {}, rcv: {}, alloc: [] }; po.locs.push(x); } return x; };
    items.forEach(function (it) {
      var q = Number(f.items[it].qty), rem = q;
      po.lines.push({ item: it, qty: q, rate: Number(f.items[it].rate), gst: Number(f.items[it].gst) || 0 });
      var parts = (ERP.cart(S).filter(function (g) { return g.item === it; })[0] || { parts: [] }).parts;
      parts.forEach(function (pt) {
        if (rem <= 0) return;
        if (pt.sr) { var sl = srOf(S, pt.sr).lines[pt.idx], tk = Math.min(rem, sl.cart || 0); if (tk <= 0) return; rem -= tk; sl.cart -= tk; sl.ord = (sl.ord || 0) + tk;
          var y0 = loc('STORE'); y0.items[it] = (y0.items[it] || 0) + tk; y0.alloc.push({ sr: pt.sr, idx: pt.idx, item: it, qty: tk, rel: 0 }); return; }
        var r = findPrn(S, pt.prn), l = r.lines[pt.idx], take = Math.min(rem, l.cart); if (take <= 0) return;
        rem -= take; l.cart -= take; l.ord += take;
        var x = loc(f.direct && (f.direct[r.id] || f.direct[r.project]) ? r.project : 'STORE'); x.items[it] = (x.items[it] || 0) + take; x.alloc.push({ prn: r.id, idx: pt.idx, item: it, qty: take, rel: 0 });
      });
      if (rem > 0) { var y = loc('STORE'); y.items[it] = (y.items[it] || 0) + rem; }
    });
    S.pos.unshift(po);
    if (f.cmp) { var c = S.cmps.filter(function (x) { return x.id === f.cmp; })[0]; if (c) c.po = po.id; }
    return po;
  };
  ERP.submitPo = function (S, uid, id) { var po = S.pos.filter(function (x) { return x.id === id; })[0]; if (!po || po.status !== 'draft') fail('Only a draft can be sent'); po.status = 'pending'; po.chain = newChain(2, uid); return po.id + ' sent for approval.'; };

  ERP.receive = function (S, uid, poId, place, qty, dcNo, at) {
    at = at || ERP.TODAY; if (at > ERP.TODAY) fail('The received-on date cannot be in the future');
    var po = S.pos.filter(function (x) { return x.id === poId; })[0]; if (!po) fail('No such order');
    if (po.status !== 'approved') fail('This order is not approved yet, so nothing can be received against it');
    if (place === 'STORE') mustRole(S, uid, ['STORE'], 'receive at the central store');
    else { mustRole(S, uid, ['SITE', 'PM', 'KEEPER'], 'receive at a site'); mustScope(S, uid, place); }
    var lc = po.locs.filter(function (l) { return l.place === place; })[0]; if (!lc) fail('This order does not deliver there');
    var got = {}, any = false;
    Object.keys(qty).forEach(function (it) { var q = Number(qty[it]) || 0, left = lc.items[it] - (lc.rcv[it] || 0); if (q < 0) fail('Quantities cannot be negative'); if (q > left + 0.0005) fail(ERP.iname(it) + ': only ' + ERP.q(left, it) + ' is still to come'); if (q) { got[it] = q; any = true; } });
    if (!any) fail('Type what arrived');
    var doc = ERP.nextId(S, 'GRN', 'GRN');
    Object.keys(got).forEach(function (it) {
      var q = got[it]; lc.rcv[it] = (lc.rcv[it] || 0) + q;
      if (place === 'STORE') S.store.on[it] = (S.store.on[it] || 0) + q; else { S.siteStock[place][it] = S.siteStock[place][it] || { rx: 0, iss: 0 }; S.siteStock[place][it].rx += q; }
      S.moves.push({ date: at, doc: doc, place: place, dir: 'in', item: it, qty: q, by: uid, note: (place === 'STORE' ? 'from ' : 'straight from ') + ERP.SUPPLIERS[po.sup].name + ' · ' + po.id });
      var rem = q;
      var needOf = function (a) { return a.sr ? srOf(S, a.sr).need : findPrn(S, a.prn).need; };
      lc.alloc.filter(function (a) { return a.item === it; }).sort(function (a, b) { return needOf(a) < needOf(b) ? -1 : 1; }).forEach(function (a) {
        var room = a.qty - (a.rel || 0), take = Math.min(room, rem); if (take <= 0) return; rem -= take; a.rel = (a.rel || 0) + take;
        if (a.sr) { var sl = srOf(S, a.sr).lines[a.idx]; sl.ord = Math.max(0, (sl.ord || 0) - take); sl.rcv = (sl.rcv || 0) + take; return; }
        var l = findPrn(S, a.prn).lines[a.idx]; l.ord -= take;
        if (place === 'STORE') l.store += take; else { l.dlv += take; l.direct = (l.direct || 0) + take; }
      });
    });
    po.rcpts.push({ doc: doc, date: at, place: place, items: got, by: uid, supplierDc: dcNo || '' });
    return doc + ': ' + Object.keys(got).map(function (it) { return ERP.q(got[it], it) + ' ' + ERP.iname(it); }).join(', ') + ' received at ' + ERP.pname(S, place) + (place === 'STORE' ? '. Anything bought for a PRN is now set aside for it, soonest needed first.' : '.');
  };

  ERP.dispatchable = function (S, project) { return ERP.approvedLines(S).filter(function (x) { return (!project || x.prn.project === project) && x.s.aside > 0; }); };
  ERP.dispatch = function (S, uid, to, picks, vehicle) {
    mustRole(S, uid, ['STORE'], 'dispatch from the store');
    var lines = [], use = {};
    picks.forEach(function (p) { var q = Number(p.qty) || 0; if (!q) return; var r = findPrn(S, p.prn), l = r.lines[p.idx]; if (r.project !== to) fail('All PRNs on one challan must be for the same site'); if (q > ERP.ls(l).aside + 0.0005) fail(r.id + ': only ' + ERP.q(ERP.ls(l).aside, l.item) + ' is set aside'); use[l.item] = (use[l.item] || 0) + q; lines.push({ r: r, l: l, idx: p.idx, q: q }); });
    if (!lines.length) fail('Type a quantity to send');
    Object.keys(use).forEach(function (it) { if (use[it] > (S.store.on[it] || 0) + 0.0005) fail(ERP.iname(it) + ': only ' + ERP.q(S.store.on[it] || 0, it) + ' on the shelf'); });
    var dc = { id: ERP.nextId(S, 'DC', 'DC'), from: 'STORE', to: to, date: ERP.TODAY, vehicle: vehicle || '', status: 'transit', by: uid, lines: [] };
    lines.forEach(function (x) { x.l.sent += x.q; S.store.on[x.l.item] -= x.q; dc.lines.push({ item: x.l.item, qty: x.q, rcv: null, prn: x.r.id, idx: x.idx }); S.moves.push({ date: ERP.TODAY, doc: dc.id, place: 'STORE', dir: 'out', item: x.l.item, qty: x.q, note: 'to ' + ERP.pname(S, to) }); });
    S.challans.unshift(dc);
    return dc.id + ' dispatched to ' + ERP.pname(S, to) + ' with ' + dc.lines.length + (dc.lines.length === 1 ? ' line.' : ' lines.') + ' The site confirms receipt on Receive deliveries.';
  };
  /* Receiving a challan, as in the real system: the site counts what came off the lorry and confirms that.
     It may come in parts; whatever is not yet received stays on the challan, on the road, until it is. */
  ERP.dcLeft = function (d) { return ERP.sum(d.lines, function (l) { return Math.max(0, l.qty - (l.rcv || 0)); }); };
  ERP.dcState = function (d) {
    var sent = ERP.sum(d.lines, function (l) { return l.qty; }), got = ERP.sum(d.lines, function (l) { return l.rcv || 0; }), n = ERP.days(d.date, ERP.TODAY);
    if (d.status === 'done') return { key: 'done', label: 'Received in full', tone: 'done', sent: sent, got: got, left: 0, days: n };
    if (d.status === 'part') return { key: 'part', label: 'Part received · ' + ERP.num(sent - got) + ' not yet', tone: 'stopped', sent: sent, got: got, left: sent - got, days: n };
    return { key: 'transit', label: 'On the road · ' + (n ? ERP.dW(n) : 'today'), tone: n > 3 ? 'attention' : 'info', sent: sent, got: 0, left: sent, days: n };
  };
  ERP.confirmReceipt = function (S, uid, id, f) {
    var dc = S.challans.filter(function (x) { return x.id === id; })[0]; if (!dc) fail('No such challan');
    if (dc.status === 'done') fail('This challan is already received in full');
    mustRole(S, uid, ['SITE', 'PM', 'KEEPER'], 'confirm receipt of a delivery'); mustScope(S, uid, dc.to);
    var at = f.at || ERP.TODAY;
    if (at > ERP.TODAY) fail('The received-on date cannot be in the future');
    if (at < dc.date) fail('It cannot have arrived before it was dispatched on ' + ERP.d(dc.date));
    var got = [];
    dc.lines.forEach(function (l, i) {
      var q = Number((f.got || {})[i]) || 0, left = l.qty - (l.rcv || 0);
      if (q < 0) fail('Quantities cannot be negative'); if (!q) return;
      if (q > left + 0.0005) fail(l.item + ' — ' + ERP.iname(l.item) + ': ' + ERP.q(left, l.item) + ' is still unaccounted for, so ' + ERP.num(q) + ' cannot be received.');
      got.push({ i: i, qty: q });
    });
    if (!got.length) fail('Type what actually arrived');
    got.forEach(function (x) {
      var l = dc.lines[x.i]; l.rcv = (l.rcv || 0) + x.qty;
      if (l.prn) { var pl = findPrn(S, l.prn).lines[l.idx]; if (pl) pl.dlv += x.qty; }
      S.siteStock[dc.to][l.item] = S.siteStock[dc.to][l.item] || { rx: 0, iss: 0 }; S.siteStock[dc.to][l.item].rx += x.qty;
      S.moves.push({ date: at, doc: dc.id, place: dc.to, dir: 'in', item: l.item, qty: x.qty, by: uid, note: 'from ' + ERP.pname(S, dc.from) });
    });
    var left = ERP.dcLeft(dc);
    dc.acks = dc.acks || []; dc.acks.push({ at: at, by: uid, note: (f.note || '').trim(), lines: got });
    dc.status = left <= 0.0005 ? 'done' : 'part'; dc.signedBy = uid; dc.signedAt = at;
    log(S, uid, 'DC', dc.id, dc.to, left <= 0.0005 ? 'Received in full' : 'Part received · ' + ERP.num(left) + ' still unaccounted for');
    return left <= 0.0005 ? dc.id + ' received in full — it is all in site stock now.' : dc.id + ' received. ' + ERP.num(left) + ' is not yet received and stays on the challan.';
  };
  /* Site to site, as in the real system: the site being asked accepts or rejects; once accepted it dispatches
     on its own delivery challan (date, vehicle, driver), in one go or in parts. */
  ERP.decideTransfer = function (S, uid, id, accept, note) {
    var t = S.transfers.filter(function (x) { return x.id === id; })[0]; if (!t || t.status !== 'pending') fail('This request is not waiting for an answer');
    if (!ERP.canSign(S, uid, 'TRANSFER', t)) fail('Only the site being asked can answer this request');
    var l = findPrn(S, t.prn).lines[t.idx];
    if (!accept) { if (!(note || '').trim()) fail('Say why — Procurement has to find the material somewhere else'); t.status = 'refused'; t.note = note; t.decidedBy = uid; t.decidedAt = ERP.TODAY; l.xfer -= t.qty; log(S, uid, 'TRANSFER', t.id, t.from, 'Rejected · ' + note); return t.id + ' rejected. It is back with Procurement to find another way.'; }
    t.status = 'accepted'; t.decidedBy = uid; t.decidedAt = ERP.TODAY; t.sent = t.sent || 0;
    log(S, uid, 'TRANSFER', t.id, t.from, 'Accepted');
    return t.id + ' accepted. Dispatch it on a delivery challan from Send to another site.';
  };
  ERP.dispatchTransfer = function (S, uid, id, f) {
    var t = S.transfers.filter(function (x) { return x.id === id; })[0]; if (!t) fail('No such request');
    if (t.status !== 'accepted') fail(t.status === 'pending' ? 'Accept the request first' : 'Nothing is left to send on this request');
    mustRole(S, uid, ['SITE', 'PM', 'KEEPER'], 'dispatch to another site'); mustScope(S, uid, t.from);
    var at = f.at || ERP.TODAY, q = Number(f.qty) || 0, left = t.qty - (t.sent || 0), hand = ERP.siteHand(S, t.from, t.item);
    if (at > ERP.TODAY) fail('The dispatch date cannot be in the future');
    if (!(q > 0)) fail('Type how much goes on this challan');
    if (q > left + 0.0005) fail('Only ' + ERP.q(left, t.item) + ' is still to send on ' + t.id);
    if (q > hand + 0.0005) fail('Your site holds only ' + ERP.q(hand, t.item));
    var l = findPrn(S, t.prn).lines[t.idx];
    var dc = { id: ERP.nextId(S, 'DC', 'DC'), from: t.from, to: t.to, date: at, vehicle: (f.vehicle || '').trim(), driver: (f.driver || '').trim(), status: 'transit', by: uid, tr: t.id, lines: [{ item: t.item, qty: q, rcv: null, prn: t.prn, idx: t.idx }] };
    S.challans.unshift(dc);
    var st = S.siteStock[t.from][t.item]; st.out = (st.out || 0) + q;
    S.moves.push({ date: at, doc: dc.id, place: t.from, dir: 'out', item: t.item, qty: q, by: uid, note: 'to ' + ERP.pname(S, t.to) + ' · ' + t.id });
    t.sent = (t.sent || 0) + q; if (t.sent >= t.qty - 0.0005) t.status = 'sent';
    l.xfer -= q; l.xsent = (l.xsent || 0) + q;
    log(S, uid, 'TRANSFER', t.id, t.from, 'Dispatched ' + ERP.num(q) + ' on ' + dc.id);
    return dc.id + ' is on its way to ' + ERP.pname(S, t.to) + (t.status === 'sent' ? '.' : '. ' + ERP.q(t.qty - t.sent, t.item) + ' is still to send.');
  };
  ERP.transferState = function (S, t) {
    var dcs = S.challans.filter(function (d) { return d.tr === t.id; }), got = ERP.sum(dcs, function (d) { return ERP.sum(d.lines, function (l) { return l.rcv || 0; }); });
    if (t.status === 'pending') return { label: 'Waiting for your answer', tone: 'attention', got: got, dcs: dcs };
    if (t.status === 'refused') return { label: 'Rejected', tone: 'neutral', got: got, dcs: dcs };
    if (t.status === 'accepted') return { label: (t.sent ? 'Part sent · ' : 'Accepted · ') + ERP.q(t.qty - (t.sent || 0), t.item) + ' still to send', tone: 'info', got: got, dcs: dcs };
    return got >= t.qty - 0.0005 ? { label: 'Received there', tone: 'done', got: got, dcs: dcs } : { label: 'On the road', tone: 'info', got: got, dcs: dcs };
  };
  /* What a site has sent to other sites, and how much of it has been reordered from the store.
     A reorder is a real PRN, but it replaces stock that was lent, so it does not count against the BOQ again. */
  ERP.lentRows = function (S, p) {
    var by = {};
    S.challans.filter(function (d) { return d.from === p; }).forEach(function (d) { d.lines.forEach(function (l) { by[l.item] = by[l.item] || { item: l.item, lent: 0, reordered: 0 }; by[l.item].lent += l.qty; }); });
    S.prns.filter(function (r) { return r.project === p && r.replace && r.status !== 'draft'; }).forEach(function (r) { r.lines.forEach(function (l) { if (by[l.item]) by[l.item].reordered += l.qty; }); });
    return Object.keys(by).map(function (it) { var x = by[it]; x.toReorder = Math.max(0, x.lent - x.reordered); x.hand = ERP.siteHand(S, p, it); return x; });
  };
  ERP.reorderLent = function (S, uid, p, f) {
    mustRole(S, uid, ['SITE', 'PM'], 'reorder what was sent'); mustScope(S, uid, p);
    var rows = ERP.lentRows(S, p), lines = [];
    Object.keys(f.qty || {}).forEach(function (it) { var q = Number(f.qty[it]) || 0; if (!q) return; var x = rows.filter(function (r) { return r.item === it; })[0]; if (!x) fail(ERP.iname(it) + ' was never sent from this site'); if (q > x.toReorder + 0.0005) fail(ERP.iname(it) + ': only ' + ERP.q(x.toReorder, it) + ' is still to reorder'); lines.push({ item: it, qty: q, store: 0, cart: 0, ord: 0, xfer: 0, xsent: 0, sent: 0, dlv: 0, direct: 0 }); });
    if (!lines.length) fail('Type a quantity to reorder');
    if (f.need && f.need < ERP.TODAY) fail('The needed-by date is in the past');
    var r = { id: ERP.nextId(S, 'PRN', 'PRN'), project: p, by: uid, raised: ERP.TODAY, need: f.need || ERP.addDays(ERP.TODAY, 14), status: 'pending', replace: true, ask: [], lines: lines, chain: newChain(ERP.prnLevels(S, p, uid), uid) };
    S.prns.unshift(r);
    return r.id + ' raised as a replacement PRN — it does not count against the BOQ.';
  };

  /* Expense claims, with the fields the real form has: kind, spent on, amount, what for, paid to, bill number,
     note. One decision; the claimed figure stays beside what was allowed. A claim waiting for a decision can be
     pulled back by whoever raised it. */
  var expEvent = function (e, uid, act, amt, note) { (e.events = e.events || []).push({ at: ERP.TODAY, by: uid, act: act, amt: amt == null ? null : amt, note: note || '' }); };
  /* ---- the site store: issue to the people working, take back what they return. Only the site's own store
     keeper does this. Worker names are typed (they are not logins); a take-back is from someone who holds it. */
  ERP.holdings = function (S, p) {
    var h = {};
    (S.issues || []).filter(function (d) { return d.project === p; }).forEach(function (d) { var sg = d.kind === 'return' ? -1 : 1; h[d.person] = h[d.person] || {}; d.lines.forEach(function (l) { h[d.person][l.item] = (h[d.person][l.item] || 0) + sg * l.qty; }); });
    return h;
  };
  ERP.people = function (S, p) {
    var h = ERP.holdings(S, p), docs = (S.issues || []).filter(function (d) { return d.project === p; });
    return Object.keys(h).map(function (w) { var mine = docs.filter(function (d) { return d.person === w; }), sum = function (k) { return ERP.sum(mine.filter(function (d) { return d.kind === k; }), function (d) { return ERP.sum(d.lines, function (l) { return l.qty; }); }); };
      return { person: w, issued: sum('issue'), returned: sum('return'), holding: ERP.sum(Object.keys(h[w]), function (it) { return Math.max(0, h[w][it]); }), items: Object.keys(h[w]).filter(function (it) { return h[w][it] > 0.0005; }).length, last: mine.map(function (d) { return d.date; }).sort().pop(), docs: mine.length }; })
      .sort(function (a, b) { return b.holding - a.holding; });
  };
  var storeDoc = function (S, uid, p, f, kind) {
    var x = S.projects[p]; if (!x) fail('No such site');
    mustRole(S, uid, ['KEEPER'], kind === 'issue' ? 'issue material' : 'take material back');
    if (x.keeper !== uid) fail('Only the store keeper of ' + x.name + ' can do this');
    var person = (f.person || '').replace(/\s+/g, ' ').trim(); if (!person) fail(kind === 'issue' ? 'Type who it is issued to' : 'Choose who is returning it');
    var at = f.date || ERP.TODAY; if (at > ERP.TODAY) fail('The date cannot be in the future');
    var hold = ERP.holdings(S, p)[person] || {};
    if (kind === 'return' && !Object.keys(hold).some(function (it) { return hold[it] > 0.0005; })) fail(person + ' holds nothing from this store');
    var lines = (f.lines || []).filter(function (l) { return l.item && Number(l.qty) > 0; }).map(function (l) { return { item: l.item, qty: Number(l.qty) }; });
    if (!lines.length) fail('Type a quantity against at least one item');
    var seen = {}; lines.forEach(function (l) {
      if (seen[l.item]) fail(ERP.iname(l.item) + ' is on this slip twice'); seen[l.item] = 1;
      if (kind === 'issue') { var hd = ERP.siteHand(S, p, l.item); if (l.qty > hd + 0.0005) fail(ERP.iname(l.item) + ': only ' + ERP.q(hd, l.item) + ' is in the site store'); }
      else if (l.qty > (hold[l.item] || 0) + 0.0005) fail(ERP.iname(l.item) + ': ' + person + ' holds only ' + ERP.q(Math.max(0, hold[l.item] || 0), l.item));
    });
    if (!S.seq.RET) S.seq.RET = 30;
    var d = { id: kind === 'issue' ? ERP.nextId(S, 'ISS', 'ISS') : ERP.nextId(S, 'RET', 'RET'), kind: kind, project: p, date: at, person: person, lines: lines, by: uid, note: (f.note || '').trim() };
    (S.issues = S.issues || []).push(d);
    lines.forEach(function (l) { var st = S.siteStock[p][l.item] = S.siteStock[p][l.item] || { rx: 0, iss: 0 }; st.iss += kind === 'issue' ? l.qty : -l.qty; S.moves.push({ date: at, doc: d.id, place: p, dir: kind, item: l.item, qty: l.qty, by: uid, note: (kind === 'issue' ? 'issued to ' : 'taken back from ') + person }); });
    log(S, uid, kind === 'issue' ? 'ISS' : 'RET', d.id, p, (kind === 'issue' ? 'Issued to ' : 'Taken back from ') + person);
    return d;
  };
  /* ---- every receipt at a site in one list (challans from the store or another site, and supplier deliveries
     straight to site), and everything still on its way. Worked out from the documents; nothing stored. */
  var uniq = function (a) { return a.filter(function (x, i) { return x && a.indexOf(x) === i; }); };
  ERP.siteReceipts = function (S, sc) {
    var out = [];
    S.challans.forEach(function (d) { if (sc.indexOf(d.to) < 0) return; (d.acks || []).forEach(function (a, i) {
      out.push({ key: d.id + '#' + i, doc: d.id, kind: 'DC', place: d.to, from: d.from === 'STORE' ? 'Central store' : ERP.pname(S, d.from), date: a.at, by: a.by, note: a.note || '', vehicle: d.vehicle || '',
        prns: uniq(a.lines.map(function (x) { return d.lines[x.i].prn; })), lines: a.lines.map(function (x) { return { item: d.lines[x.i].item, qty: x.qty, prn: d.lines[x.i].prn }; }), go: ['challan', { id: d.id }] }); }); });
    S.pos.forEach(function (po) { (po.rcpts || []).forEach(function (g) { if (sc.indexOf(g.place) < 0) return; var lc = po.locs.filter(function (l) { return l.place === g.place; })[0];
      out.push({ key: g.doc, doc: g.doc, ref: po.id, kind: 'PO', place: g.place, from: ERP.SUPPLIERS[po.sup].name, date: g.date, by: g.by, note: g.supplierDc ? 'supplier challan ' + g.supplierDc : '',
        prns: lc ? uniq(lc.alloc.map(function (a) { return a.prn || a.sr; }).filter(Boolean)) : [], lines: Object.keys(g.items).map(function (it) { return { item: it, qty: g.items[it] }; }), go: ['po', { id: po.id }] }); }); });
    return out.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : a.doc < b.doc ? 1 : -1; });
  };
  ERP.siteIncoming = function (S, sc) {
    var out = [];
    S.challans.forEach(function (d) { if (d.status === 'done' || sc.indexOf(d.to) < 0) return; var s = ERP.dcState(d);
      out.push({ key: d.id, doc: d.id, kind: 'DC', place: d.to, from: d.from === 'STORE' ? 'Central store' : ERP.pname(S, d.from), date: d.date, late: s.days > 3 ? s.days : 0, sent: s.sent, got: s.got, left: s.left, ok: true, dc: d,
        prns: uniq(d.lines.map(function (l) { return l.prn; })), lines: d.lines.filter(function (l) { return l.qty - (l.rcv || 0) > 0.0005; }).map(function (l) { return { item: l.item, qty: l.qty - (l.rcv || 0), prn: l.prn }; }), go: ['challan', { id: d.id }] }); });
    S.pos.forEach(function (po) { if (['approved', 'pending'].indexOf(po.status) < 0) return; po.locs.forEach(function (l) { if (sc.indexOf(l.place) < 0) return;
      var its = Object.keys(l.items), left = ERP.sum(its, function (it) { return Math.max(0, l.items[it] - (l.rcv[it] || 0)); }); if (left < 0.0005) return;
      var o = ERP.sum(its, function (it) { return l.items[it]; }), late = po.status === 'approved' && po.expected < ERP.TODAY ? ERP.days(po.expected, ERP.TODAY) : 0;
      out.push({ key: po.id + l.place, doc: po.id, kind: 'PO', place: l.place, from: ERP.SUPPLIERS[po.sup].name, date: po.expected, late: late, sent: o, got: o - left, left: left, ok: po.status === 'approved', po: po, loc: l,
        prns: uniq(l.alloc.map(function (a) { return a.prn || a.sr; }).filter(Boolean)), lines: its.filter(function (it) { return l.items[it] - (l.rcv[it] || 0) > 0.0005; }).map(function (it) { return { item: it, qty: l.items[it] - (l.rcv[it] || 0) }; }), go: ['po', { id: po.id }] }); }); });
    return out.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  };
  /* what a PRN asked for, item by item, against what reached the site */
  ERP.prnLeft = function (r) { return r.lines.map(function (l) { return { item: l.item, qty: l.qty, got: Math.min(l.qty, l.dlv || 0), left: Math.max(0, l.qty - (l.dlv || 0)), s: ERP.ls(l) }; }); };
  ERP.issueMaterial = function (S, uid, p, f) { return storeDoc(S, uid, p, f, 'issue'); };
  ERP.takeBack = function (S, uid, p, f) { return storeDoc(S, uid, p, f, 'return'); };

  ERP.MAX_PHOTOS = 6;
  ERP.saveExpense = function (S, uid, f, submit) {
    mustRole(S, uid, ['SITE', 'PM'], 'claim an expense'); mustScope(S, uid, f.project);
    if (!f.cat) fail('Choose the kind of expense');
    if (!(Number(f.amt) > 0)) fail('Type the amount');
    if ((f.desc || '').trim().length < 3) fail('Say what it was for');
    if (!f.date) fail('Choose the date it was spent'); if (f.date > ERP.TODAY) fail('The spent-on date cannot be in the future');
    var e = f.id ? S.expenses.filter(function (x) { return x.id === f.id; })[0] : null;
    if (e && ['draft', 'returned'].indexOf(e.status) < 0) fail('Only a draft or sent-back claim can be changed');
    if (!e) { e = { id: ERP.nextId(S, 'EXP', 'EXP'), by: uid, status: 'draft', approved: null, note: '', events: [] }; S.expenses.unshift(e); }
    e.project = f.project; e.date = f.date; e.cat = f.cat; e.desc = f.desc.trim(); e.amt = Math.round(Number(f.amt) * 100) / 100;
    e.paidTo = (f.paidTo || '').trim(); e.billNo = (f.billNo || '').trim(); e.claimNote = (f.claimNote || '').trim();
    var ph = (f.photos || []).filter(function (x) { return x && x.src; });
    if (ph.length > ERP.MAX_PHOTOS) fail('Attach up to ' + ERP.MAX_PHOTOS + ' photos');
    e.photos = ph.map(function (x) { return { name: x.name || 'bill', type: x.type || 'image/jpeg', src: x.src, at: x.at || ERP.TODAY }; });
    if (submit && !e.photos.length) fail('Attach a photo of the bill — a claim cannot be sent without one');
    if (submit) { e.status = 'pending'; e.submitted = ERP.TODAY; e.note = ''; e.approved = null; expEvent(e, uid, 'Sent for approval', e.amt); }
    return e;
  };
  ERP.withdrawExpense = function (S, uid, id) {
    var e = S.expenses.filter(function (x) { return x.id === id; })[0]; if (!e) fail('No such claim');
    if (e.status !== 'pending') fail('Only a claim waiting to be decided can be pulled back');
    if (e.by !== uid) fail('Only whoever raised it can pull it back');
    e.status = 'draft'; e.submitted = null; expEvent(e, uid, 'Pulled back');
    return e.id + ' pulled back. It is a draft again.';
  };
  ERP.decideExpense = function (S, uid, id, action, amount, note) {
    var e = S.expenses.filter(function (x) { return x.id === id; })[0];
    if (!e || e.status !== 'pending') fail('This claim is not waiting for a decision');
    if (!ERP.canSign(S, uid, 'EXPENSE', e)) fail('Only the GM of ' + ERP.pname(S, e.project) + ' decides this claim');
    if (action === 'approve') { e.status = 'approved'; e.approved = e.amt; }
    else if (action === 'part') { var a = Math.round(Number(amount) * 100) / 100; if (!(a > 0)) fail('Approving nothing is a refusal — say so, and give a reason'); if (a > e.amt) fail('The site asked for ' + ERP.inr(e.amt) + ', so ' + ERP.inr(a) + ' cannot be approved. Cutting a claim down is an approval; adding to it is a new claim.'); if (a === e.amt) { e.status = 'approved'; e.approved = a; action = 'approve'; } else { if (!(note || '').trim()) fail('Say why it is cut down'); e.status = 'part'; e.approved = a; } }
    else if (action === 'refuse') { if (!(note || '').trim()) fail('Say why it is refused'); e.status = 'refused'; e.approved = 0; }
    else { if (!(note || '').trim()) fail('Say what the site has to fix'); e.status = 'returned'; e.approved = null; }
    e.note = note || ''; e.decidedBy = uid; e.decidedAt = ERP.TODAY;
    expEvent(e, uid, { approve: 'Approved', part: 'Part approved', refuse: 'Refused', return: 'Sent back' }[action], action === 'approve' || action === 'part' ? e.approved : null, note);
    log(S, uid, 'EXPENSE', e.id, e.project, { approve: 'Approved ' + ERP.inr(e.amt), part: 'Part approved ' + ERP.inr(e.approved || 0) + ' of ' + ERP.inr(e.amt), refuse: 'Refused · ' + note, return: 'Sent back · ' + note }[action]);
    return e.id + ' ' + { approve: 'approved.', part: 'part approved.', refuse: 'refused.', return: 'sent back to the site.' }[action];
  };

  ERP.saveBill = function (S, uid, p, qty, submit, id) {
    mustRole(S, uid, ['BILL'], 'prepare an RA bill');
    var b = id ? S.bills.filter(function (x) { return x.id === id; })[0] : null;
    if (b && ['draft', 'returned'].indexOf(b.status) < 0) fail('Only a draft or sent-back bill can be changed');
    if (!b) {
      var busy = S.bills.filter(function (x) { return x.project === p && ['draft', 'returned', 'pending'].indexOf(x.status) >= 0; })[0];
      if (busy) fail(busy.status === 'pending' ? busy.id + ' is with approval. Raise the next bill once it is approved or sent back.' : 'Finish ' + busy.id + ' first — it is already open for this project.');
    }
    /* No ceiling: billing may go past what is indented, or past the contract. The sheet and the approvers see it flagged. */
    var lines = [];
    ERP.boqLines(S, p).forEach(function (l) {
      if (!l.item) return;
      var q = Number(qty[l.item]) || 0; if (q < 0) fail(l.desc + ': a quantity cannot be negative'); if (!q) return;
      lines.push({ item: l.item, qty: q });
    });
    if (!lines.length) fail('Type a quantity to bill on at least one line');
    if (!b) { var n = Math.max.apply(null, [0].concat(S.bills.filter(function (x) { return x.project === p; }).map(function (x) { return x.ra; }))) + 1; b = { id: 'RA-' + n + '/' + p, project: p, ra: n, date: null, status: 'draft', by: uid, lines: [], chain: null }; S.bills.unshift(b); }
    b.lines = lines;
    if (submit) { b.status = 'pending'; b.date = ERP.TODAY; b.chain = newChain(2, uid); }
    return b;
  };

  /* RA bills, line by line. For each work-order line: indented till date, what the previous RA bill billed, billed till
     date (every raised bill before this one), what is left to bill against the indent, and this bill. */
  ERP.billSheet = function (S, p, id) {
    var mine = S.bills.filter(function (b) { return b.project === p; });
    var bill = id ? mine.filter(function (b) { return b.id === id; })[0] || null : mine.filter(function (b) { return b.status === 'draft' || b.status === 'returned'; })[0] || null;
    var raised = mine.filter(function (b) { return b.status === 'raised' && (!bill || b.ra < bill.ra); }).sort(function (a, b) { return a.ra - b.ra; });
    var prev = raised[raised.length - 1] || null, pending = mine.filter(function (b) { return b.status === 'pending' && (!bill || b.id !== bill.id); })[0] || null;
    var ra = bill ? bill.ra : Math.max.apply(null, [0].concat(mine.map(function (b) { return b.ra; }))) + 1;
    var qOf = function (b, it) { return b ? ERP.sum(b.lines.filter(function (l) { return l.item === it; }), function (l) { return l.qty; }) : 0; };
    var lines = ERP.boqLines(S, p).filter(function (l) { return l.item; }).map(function (l) {
      var till = ERP.sum(raised, function (b) { return qOf(b, l.item); });
      return { ln: l.ln, item: l.item, desc: l.desc, unit: I[l.item].unit, rate: l.rate, contract: l.qty, ind: l.ind, prev: qOf(prev, l.item), till: till, left: l.ind - till, cur: qOf(bill, l.item) };
    });
    return { bill: bill, prev: prev, pending: pending, ra: ra, raised: raised, lines: lines };
  };
  /* what a quantity on this bill does to a line: over the indent, over the contract */
  ERP.billFlag = function (l, q) { var after = l.till + q; return after > l.contract + 0.0005 ? { k: 'contract', by: after - l.contract } : after > l.ind + 0.0005 ? { k: 'indent', by: after - l.ind } : null; };

  /* ---- Planning: work order, BOQ recipe, amendments, site team, clients, stores */
  var normKey = function (t) { return String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); };
  var sortKey = function (t) { return normKey(t).split(' ').sort().join(' '); };
  ERP.similarItems = function (name) { var n = normKey(name), so = sortKey(name); if (!n) return []; return Object.keys(I).filter(function (k) { return normKey(I[k].name) === n || sortKey(I[k].name) === so; }); };
  var ensureItem = function (S, p, it) { S.hist[p][it] = S.hist[p][it] || { ind: 0, bill: 0 }; S.siteStock[p][it] = S.siteStock[p][it] || { rx: 0, iss: 0 }; if (S.store.on[it] == null) S.store.on[it] = 0; };
  ERP.saveWo = function (S, uid, p, f) {
    mustRole(S, uid, ['PLAN'], 'enter a work order');
    if (S.wo[p].length) fail('This project already has its work order. It is locked; change scope through a BOQ amendment.');
    var lines = (f.lines || []).filter(function (l) { return (l.desc || '').trim(); });
    if (!lines.length) fail('Add at least one work-order line');
    lines.forEach(function (l, i) { if (Number(l.qty) < 0 || isNaN(Number(l.qty))) fail('Line ' + (i + 1) + ': the quantity is not a number'); if (!(Number(l.srate) + Number(l.irate) > 0)) fail('Line ' + (i + 1) + ': give a supply or installation rate'); });
    S.wo[p] = lines.map(function (l, i) { var sr = Number(l.srate) || 0, ir = Number(l.irate) || 0; return { ln: i + 1, item: null, desc: l.desc.trim(), unit: l.unit || 'nos', qty: Number(l.qty) || 0, srate: sr, irate: ir, rate: sr + ir }; });
    S.projects[p].wo = 'WO/00' + (20 + (S.seq.P++)); if (f.clientWo) S.projects[p].clientWo = f.clientWo;
    S.projects[p].history.push({ at: ERP.TODAY, by: uid, what: 'Work order entered and locked · ' + lines.length + ' lines', why: '' });
    if (S.woDrafts) delete S.woDrafts[p];
    return S.projects[p].wo + ' entered and locked. Next: prepare its BOQ.';
  };
  /* Until the BOQ is approved (being prepared, or sent back) and before any PRN, the work order itself can be
     corrected: edit or delete any line here first, and the BOQ follows. A deleted line takes its items and
     estimate with it; lines are renumbered and the BOQ moves with them. */
  ERP.woEditable = function (S, p) { var b = S.boqs[p]; return !!S.wo[p].length && ['none', 'draft', 'returned'].indexOf(b.status) >= 0 && !S.prns.some(function (r) { return r.project === p && r.status !== 'draft'; }); };
  ERP.editWo = function (S, uid, p, lines, why) {
    mustRole(S, uid, ['PLAN'], 'change a work order');
    if (!ERP.woEditable(S, p)) fail('The work order can be changed only while its BOQ is being prepared or has been sent back, and before any PRN. After approval, change scope through a BOQ amendment.');
    if (!(why || '').trim()) fail('Say why — it goes into the site’s history');
    var keep = (lines || []).filter(function (l) { return (l.desc || '').trim(); });
    if (!keep.length) fail('A work order needs at least one line');
    keep.forEach(function (l, i) { if (Number(l.qty) < 0 || isNaN(Number(l.qty))) fail('Line ' + (i + 1) + ': the quantity is not a number'); if (!(Number(l.srate) + Number(l.irate) > 0)) fail('Line ' + (i + 1) + ': give a supply or installation rate'); });
    var old = S.wo[p], b = S.boqs[p], map = {}, chg = [], renum = 0, qt = function (q) { return q ? ERP.num(q) : 'RA'; };
    var nw = keep.map(function (l, i) {
      var ln = i + 1, o = l._ln ? old.filter(function (w) { return w.ln === l._ln; })[0] : null, sr = Number(l.srate) || 0, ir = Number(l.irate) || 0, q = Number(l.qty) || 0, d = l.desc.trim();
      if (o) { map[o.ln] = ln; if (o.ln !== ln) renum++; if (o.desc !== d) chg.push({ ln: ln, what: 'description', from: o.desc, to: d }); if (o.qty !== q) chg.push({ ln: ln, what: 'contract qty', from: qt(o.qty), to: qt(q) }); if (o.unit !== (l.unit || 'nos')) chg.push({ ln: ln, what: 'unit', from: o.unit, to: l.unit }); if (o.srate !== sr) chg.push({ ln: ln, what: 'supply rate', from: ERP.inr(o.srate), to: ERP.inr(sr) }); if (o.irate !== ir) chg.push({ ln: ln, what: 'installation rate', from: ERP.inr(o.irate), to: ERP.inr(ir) }); }
      else chg.push({ ln: ln, what: 'line added · ' + d, from: '', to: qt(q) + ' ' + (l.unit || 'nos') });
      return { ln: ln, item: o ? o.item : null, desc: d, unit: l.unit || 'nos', qty: q, srate: sr, irate: ir, rate: sr + ir };
    });
    var gone = old.filter(function (o) { return !(o.ln in map); });
    gone.forEach(function (o) { chg.push({ ln: o.ln, what: 'line deleted · ' + o.desc, from: qt(o.qty) + ' ' + o.unit, to: '' }); });
    if (renum) chg.push({ ln: null, what: renum + (renum === 1 ? ' line' : ' lines') + ' renumbered; the BOQ moved with them', from: '', to: '' });
    if (!chg.length) fail('Nothing was changed');
    var comps = {}, est = {}, off = [];
    Object.keys(map).forEach(function (o) { var n = map[o]; if (b.comps && b.comps[o]) comps[n] = b.comps[o]; if (b.estLine && b.estLine[o] != null) est[n] = b.estLine[o]; if ((b.off || []).indexOf(Number(o)) >= 0) off.push(n); });
    b.comps = comps; b.estLine = est; b.off = off; S.wo[p] = nw;
    b.history = b.history || []; b.history.push({ at: ERP.TODAY, by: uid, what: 'Work order changed · the BOQ follows', why: why.trim(), changes: chg.map(function (c) { return { ln: c.ln, what: 'WO ' + c.what, from: c.from, to: c.to }; }) });
    S.projects[p].history.push({ at: ERP.TODAY, by: uid, what: 'Work order changed · ' + chg.length + (chg.length === 1 ? ' change' : ' changes'), why: why.trim() });
    var added = nw.filter(function (w) { return !comps[w.ln]; }).length;
    return 'Work order changed · ' + chg.length + (chg.length === 1 ? ' change' : ' changes') + '.' + (gone.length ? ' ' + gone.length + (gone.length === 1 ? ' deleted line took its' : ' deleted lines took their') + ' BOQ items with ' + (gone.length === 1 ? 'it.' : 'them.') : '') + (added && b.status !== 'none' ? ' ' + added + (added === 1 ? ' line needs' : ' lines need') + ' items and an estimate on the BOQ.' : '');
  };
  /* Step 2 can be stopped half way and finished later: the lines typed or uploaded so far are kept as a draft,
     not locked, until someone saves the work order. */
  ERP.saveWoDraft = function (S, uid, p, f) {
    mustRole(S, uid, ['PLAN'], 'enter a work order');
    if (S.wo[p].length) fail('This project already has its work order.');
    S.woDrafts = S.woDrafts || {};
    S.woDrafts[p] = { lines: (f.lines || []).map(function (l) { return { desc: l.desc || '', unit: l.unit || 'nos', qty: l.qty == null ? '' : String(l.qty), srate: l.srate == null ? '' : String(l.srate), irate: l.irate == null ? '' : String(l.irate) }; }), clientWo: f.clientWo || '', at: ERP.TODAY, by: uid };
    return 'Draft kept: ' + S.woDrafts[p].lines.length + (S.woDrafts[p].lines.length === 1 ? ' line' : ' lines') + '. Finish it any time from the site page; nothing is locked until you save the work order.';
  };
  ERP.saveBoq = function (S, uid, p, f, submit) {
    mustRole(S, uid, ['PLAN'], 'prepare a BOQ');
    var b = S.boqs[p]; if (b.status === 'pending') fail('This BOQ is waiting for approval and cannot be changed now');
    if (b.status === 'approved') fail('This BOQ is locked. Change it through an amendment.');
    var off = (f.off || []).map(Number);
    var comps = {}, estLine = {};
    S.wo[p].forEach(function (w) {
      if (off.indexOf(w.ln) >= 0) return;
      var cs = ((f.comps || {})[w.ln] || []).filter(function (c) { return c.item; });
      if (submit && !cs.length) fail('Line ' + w.ln + ' needs at least one item, or take it off the BOQ');
      var seen = {}; cs.forEach(function (c) { if (seen[c.item]) fail('Line ' + w.ln + ': ' + ERP.iname(c.item) + ' is on this line twice — change its item quantity instead'); seen[c.item] = 1; if (!(Number(c.iq) > 0) && w.qty) fail('Line ' + w.ln + ': give ' + ERP.iname(c.item) + ' an item qty'); });
      var e = Number((f.estLine || {})[w.ln]); if (submit && w.qty && !(e > 0)) fail('Line ' + w.ln + ': type an estimate');
      estLine[w.ln] = e || 0;
      comps[w.ln] = cs.map(function (c) { return { item: c.item, iq: Number(c.iq) || 0, manual: !!c.manual, est: Number(c.est) || 0, make: c.make || '' }; });
    });
    var pol = f.policy || ERP.policy(b); if (['stop', 'warn', 'none'].indexOf(pol.mode) < 0) fail('Choose how far a PRN may go past the estimate');
    if (pol.mode === 'warn' && !(Number(pol.pct) > 0)) fail('Give the allowance in % — or choose hard stop, or no limit');
    /* what this save changed, before → after, so the BOQ's history shows every edit, not just that one happened */
    var chg = [], oldPol = ERP.policyText(b), newPol = { mode: pol.mode, pct: pol.mode === 'warn' ? Number(pol.pct) : 0 };
    S.wo[p].forEach(function (w) {
      var was = ((b.comps || {})[w.ln] || []).filter(function (c) { return c.item; }), now = comps[w.ln] || [], wOff = (b.off || []).indexOf(w.ln) >= 0, nOff = off.indexOf(w.ln) >= 0;
      if (wOff !== nOff) chg.push({ ln: w.ln, what: nOff ? 'taken off the BOQ' : 'put back on the BOQ', from: '', to: '' });
      var e0 = Number((b.estLine || {})[w.ln]) || 0, e1 = estLine[w.ln] || 0; if (e0 !== e1 && !nOff) chg.push({ ln: w.ln, what: 'estimate', from: e0 ? ERP.num(e0) : '—', to: e1 ? ERP.num(e1) : '—' });
      now.forEach(function (c) { var o = was.filter(function (x) { return x.item === c.item; })[0]; if (!o) chg.push({ ln: w.ln, what: 'item added · ' + ERP.iname(c.item), from: '', to: 'item qty ' + c.iq }); else { if (Number(o.iq) !== Number(c.iq)) chg.push({ ln: w.ln, what: 'item qty · ' + ERP.iname(c.item), from: String(o.iq), to: String(c.iq) }); if ((o.make || '') !== (c.make || '')) chg.push({ ln: w.ln, what: 'make · ' + ERP.iname(c.item), from: o.make || '—', to: c.make || '—' }); if (!!o.manual !== !!c.manual || (c.manual && Number(o.est) !== Number(c.est))) chg.push({ ln: w.ln, what: 'own estimate · ' + ERP.iname(c.item), from: o.manual ? ERP.num(o.est) : 'follows the line', to: c.manual ? ERP.num(c.est) : 'follows the line' }); } });
      was.forEach(function (o) { if (!now.some(function (c) { return c.item === o.item; })) chg.push({ ln: w.ln, what: 'item removed · ' + ERP.iname(o.item), from: 'item qty ' + o.iq, to: '' }); });
    });
    b.comps = comps; b.estLine = estLine; b.off = off; b.policy = newPol; b.overPct = b.policy.pct;
    if (oldPol !== ERP.policyText(b) && (b.history || []).length) chg.push({ ln: null, what: 'past-the-estimate rule', from: oldPol, to: ERP.policyText(b) });
    b.est = {}; S.wo[p].forEach(function (w) { (comps[w.ln] || []).forEach(function (c) { b.est[c.item] = ERP.compEst(S, p, w, c); }); });
    if (!b.no) b.no = ERP.nextId(S, 'BOQ', 'BOQ');
    var wasReturned = b.status === 'returned';
    b.by = uid; b.on = ERP.TODAY; b.status = submit ? 'pending' : 'draft';
    b.history = b.history || []; b.history.push({ at: ERP.TODAY, by: uid, what: submit ? (wasReturned ? 'Changed and sent again' : 'Sent for approval') : 'Saved as a draft', changes: chg });
    if (submit) { b.chain = newChain(2, uid); if (wasReturned) b.chain.events.unshift({ at: ERP.TODAY, by: uid, act: 'Changed and sent again' }); delete b.returnNote; }
    return b.no + (submit ? ' sent for approval: ' + ERP.uname(S, S.projects[p].gm) + ' (GM), then Management.' : ' saved as a draft.');
  };
  // once both have signed, the items on the BOQ become things a site can ask for
  ERP.boqLocked = function (S, p) { var b = S.boqs[p]; S.wo[p].forEach(function (w) { var cs = ERP.recipe(S, p, w.ln); if (cs[0]) w.item = cs[0].item; cs.forEach(function (c) { ensureItem(S, p, c.item); }); }); b.history = b.history || []; b.history.push({ at: ERP.TODAY, by: null, what: 'Approved and locked' }); };
  ERP.amendPreview = function (S, p, changes) {
    return S.wo[p].map(function (w) {
      var by = Number((changes || {})[w.ln]) || 0, from = ERP.woQty(S, p, w), to = from + by;
      return { w: w, by: by, from: from, to: to, items: ERP.recipe(S, p, w.ln).map(function (c) { return { item: c.item, iq: c.iq, boqQty: c.iq * to, est: ERP.compEst(S, p, w, c) + c.iq * by, ind: ERP.lineInd(S, p, w.ln, c.item) }; }).map(function (it) { it.over = Math.max(0, it.ind - it.est); return it; }) };
    });
  };
  /* Lowering a line is recorded at once. Raising one waits for the site's GM, because it raises how much the
     site may indent; the limit only moves once it is signed. One amendment at a time per BOQ. */
  ERP.amendPending = function (S, p) { return (S.amendReqs || []).filter(function (a) { return a.project === p && a.status === 'pending'; })[0] || null; };
  var amendRows = function (S, p, lines) { var ch = {}; lines.forEach(function (l) { ch[l.ln] = l.qty; }); return ERP.amendPreview(S, p, ch).filter(function (r) { return r.by; }); };
  var checkAmend = function (S, p, rows) {
    /* As in the real system: only a cut that leaves nothing is refused. A cut below what is already indented is
       allowed and shows as over, so the site sees it and Planning answers for it. */
    rows.forEach(function (r) { if (r.to <= 0) fail(r.from === 0 ? 'Line ' + r.w.ln + ' is RA, rate only; there is no quantity to cut.' : 'Line ' + r.w.ln + ' stands at ' + ERP.num(r.from) + '; a cut of ' + ERP.num(-r.by) + ' would leave nothing.'); });
  };
  var applyAmend = function (S, uid, p, rows, why, id, raisedBy) {
    var b = S.boqs[p], signed = uid !== raisedBy;
    rows.forEach(function (r) { b.amends.push({ id: id, at: ERP.TODAY, by: raisedBy, signedBy: signed ? uid : null, ln: r.w.ln, qty: r.by, from: r.from, to: r.to, why: why }); });
    b.est = {}; S.wo[p].forEach(function (w) { ERP.recipe(S, p, w.ln).forEach(function (c) { b.est[c.item] = (b.est[c.item] || 0) + ERP.compEst(S, p, w, c); }); });
    b.history.push({ at: ERP.TODAY, by: uid, what: (signed ? id + ' signed' : id + ' recorded') + ' · ' + rows.length + (rows.length === 1 ? ' line' : ' lines'), why: why });
    log(S, uid, 'BOQ', b.no, p, (signed ? 'Amendment ' + id + ' signed · ' : 'Amended · ') + why);
  };
  ERP.saveAmend = function (S, uid, p, changes, why) {
    mustRole(S, uid, ['PLAN'], 'amend a BOQ');
    var b = S.boqs[p]; if (b.status !== 'approved') fail('Only an approved, locked BOQ can be amended');
    var wait = ERP.amendPending(S, p); if (wait) fail(wait.id + ' is still with ' + ERP.desk(S, 'AMEND', wait).who.map(function (u) { return ERP.uname(S, u); }).join(' or ') + '. Wait for it to be signed or sent back before typing another.');
    if (!(why || '').trim()) fail('Say why — it goes into the BOQ’s history');
    var rows = ERP.amendPreview(S, p, changes).filter(function (r) { return r.by; });
    if (!rows.length) fail('Type a change against at least one line');
    checkAmend(S, p, rows);
    if (!S.seq.AM) S.seq.AM = 1;
    var id = ERP.nextId(S, 'AM', 'AM'), n = rows.length + (rows.length === 1 ? ' line' : ' lines');
    if (!rows.some(function (r) { return r.by > 0; })) { applyAmend(S, uid, p, rows, why.trim(), id, uid); return id + ' recorded: ' + n + ' lowered. Lowering needs no signature. The contract quantities stay as the client signed them.'; }
    var a = { id: id, project: p, by: uid, on: ERP.TODAY, why: why.trim(), status: 'pending', chain: newChain(1, uid), lines: rows.map(function (r) { return { ln: r.w.ln, qty: r.by, from: r.from, to: r.to }; }) };
    (S.amendReqs = S.amendReqs || []).unshift(a);
    b.history.push({ at: ERP.TODAY, by: uid, what: id + ' sent to the GM · ' + n, why: why.trim() });
    log(S, uid, 'AMEND', id, p, 'Sent to the GM · ' + why.trim());
    return id + ' sent to ' + ERP.desk(S, 'AMEND', a).who.map(function (u) { return ERP.uname(S, u); }).join(' or ') + ' to sign. The limit goes up once it is signed.';
  };
  ERP.TEAM_FIELDS = { gm: 'General manager', pm: 'Project manager', head: 'Project engineer', keeper: 'Site store keeper' };
  ERP.updateTeam = function (S, uid, p, f, why) {
    var r = ERP.role(S, uid), x = S.projects[p];
    if (r !== 'PLAN' && !(r === 'GM' && x.gm === uid)) fail('Only Planning, or the GM of ' + x.name + ', can change its team');
    if (!(why || '').trim()) fail('Say why — it goes into the site’s history');
    var changed = [];
    Object.keys(ERP.TEAM_FIELDS).forEach(function (k) { if (f[k] === undefined || (f[k] || null) === (x[k] || null)) return; if (k === 'gm' && r !== 'PLAN') fail('A GM cannot hand the site to another GM. Ask Planning.'); if (k === 'gm' && !f[k]) fail('A site must have a GM'); changed.push(ERP.TEAM_FIELDS[k] + ': ' + (x[k] ? ERP.uname(S, x[k]) : 'none') + ' → ' + (f[k] ? ERP.uname(S, f[k]) : 'none')); x[k] = f[k] || null; });
    if (f.team && f.team.join(',') !== x.team.join(',')) { changed.push('Site team: ' + (f.team.map(function (u) { return ERP.uname(S, u); }).join(', ') || 'nobody')); x.team = f.team.slice(); }
    x.team = x.team.filter(function (u) { return u !== x.keeper; });
    if (!changed.length) fail('Nothing was changed');
    x.history.push({ at: ERP.TODAY, by: uid, what: changed.join(' · '), why: why.trim() });
    return x.name + ': team updated.';
  };
  ERP.addClient = function (S, uid, f) {
    mustRole(S, uid, ['PLAN'], 'add a client');
    if (!(f.name || '').trim()) fail('Give the client a name'); if (!S.branches[f.branch]) fail('Choose the branch');
    var dup = Object.keys(S.clients).filter(function (k) { return normKey(S.clients[k].name) === normKey(f.name); })[0]; if (dup) fail('That client already exists — ' + S.clients[dup].name);
    var id = 'C' + (Object.keys(S.clients).length + 1); while (S.clients[id]) id += '1';
    S.clients[id] = { name: f.name.trim(), gstin: (f.gstin || '').trim(), city: (f.city || '').trim(), branch: f.branch, contact: (f.contact || '').trim(), phone: (f.phone || '').trim(), address: (f.address || '').trim() };
    return id;
  };
  ERP.setClientBranch = function (S, uid, id, branch) {
    mustRole(S, uid, ['PLAN'], 'change a client');
    if (Object.keys(S.projects).some(function (p) { return S.projects[p].client === id; })) fail('This client already has a project, so its branch is fixed');
    S.clients[id].branch = branch; return S.clients[id].name + ' moved to ' + S.branches[branch].name + '.';
  };
  ERP.addStore = function (S, uid, f) {
    mustRole(S, uid, ['PLAN'], 'add a store');
    if (!(f.name || '').trim()) fail('Give the store a name'); if (!S.branches[f.branch]) fail('Choose the branch');
    if (Object.keys(S.stores).some(function (k) { return normKey(S.stores[k].name) === normKey(f.name); })) fail('A store with that name already exists');
    var id = 'S' + (Object.keys(S.stores).length + 1); while (S.stores[id]) id += '1';
    S.stores[id] = { name: f.name.trim(), branch: f.branch, keeper: f.keeper || null, location: (f.location || '').trim() };
    return S.stores[id].name + ' added.';
  };
  ERP.newProject = function (S, uid, f) {
    mustRole(S, uid, ['PLAN'], 'create a project');
    if (!(f.name || '').trim()) fail('Give the site a name'); if (!f.client) fail('Choose the client'); if (!S.branches[f.branch]) fail('Choose the branch');
    if (S.clients[f.client].branch !== f.branch) fail('That client belongs to ' + S.branches[S.clients[f.client].branch].name + '. A site can only use a client of its own branch.');
    if (!f.gm) fail('Every site needs a General Manager — they sign level 1');
    if (f.finish && f.start && f.finish < f.start) fail('Completion cannot be before the start date');
    var dup = Object.keys(S.projects).some(function (k) { return normKey(S.projects[k].name) === normKey(f.name); }); if (dup) fail('A site with that name already exists');
    var id = 'P' + (S.seq.P++);
    var team = (f.team || []).filter(function (u) { return u !== f.keeper; }); if (f.head && team.indexOf(f.head) < 0) team.push(f.head);
    S.projects[id] = { id: id, name: f.name.trim(), client: f.client, branch: f.branch, gm: f.gm, pm: f.pm || null, head: f.head || null, keeper: f.keeper || null, team: team, start: f.start || ERP.TODAY, finish: f.finish || '', wo: '', lab: 0, oth: 0, clientWo: (f.clientWo || '').trim(), location: (f.location || '').trim(), billAddr: (f.billAddr || '').trim(), history: [{ at: ERP.TODAY, by: uid, what: 'Project created', why: '' }] };
    S.wo[id] = []; S.hist[id] = {}; S.siteStock[id] = {};
    S.boqs[id] = { no: '', status: 'none', overPct: 5, policy: { mode: 'warn', pct: 5 }, est: {}, estLine: {}, comps: {}, off: [], amends: [], history: [], by: null, on: null, chain: null };
    if ((f.lines || []).some(function (l) { return (l.desc || '').trim(); })) ERP.saveWo(S, uid, id, { lines: f.lines });
    return id;
  };

  ERP.addUser = function (S, uid, f) {
    mustRole(S, uid, ['MGMT'], 'make logins');
    if (!(f.name || '').trim() || !(f.email || '').trim()) fail('Name and email are both needed');
    if (Object.keys(S.users).some(function (k) { return S.users[k].email.toLowerCase() === f.email.trim().toLowerCase(); })) fail('That email already has a login');
    if (!f.password || f.password.length < 8) fail('Set a password of at least 8 characters — new logins never get the trial password');
    var id = f.email.split('@')[0].replace(/[^a-z0-9]/gi, '').toLowerCase() || 'user';
    while (S.users[id]) id += '1';
    S.users[id] = { id: id, name: f.name.trim(), role: f.role, email: f.email.trim(), active: true };
    return id;
  };
  ERP.setActive = function (S, uid, target, on) {
    mustRole(S, uid, ['MGMT'], 'change logins');
    if (target === uid && !on) fail('You cannot switch off your own login');
    var u = S.users[target]; u.active = on;
    var warn = ERP.activeMgmt(S).length < 2 ? ' Only one Management login is active now — rate comparisons and second signatures cannot be completed until there are two.' : '';
    return u.name + (on ? ' can sign in again.' : ' can no longer sign in, and is taken off every approval desk.') + warn;
  };
  ERP.CAT_CODE = { 'Cables': 'CB', 'Conduits and trays': 'CT', 'Earthing': 'ES', 'Switchgear': 'SG', 'Accessories': 'AC' };
  ERP.addItem = function (S, uid, f) {
    mustRole(S, uid, ['STORE', 'PLAN'], 'add to the item master');
    var name = (f.name || '').trim(); if (!name) fail('Give the item a name'); if (!ERP.CAT_CODE[f.cat]) fail('Choose the category');
    var same = Object.keys(I).filter(function (k) { return normKey(I[k].name) === normKey(name); })[0]; if (same) fail('It is already in the master as ' + same + ' — ' + I[same].name);
    var pre = ERP.CAT_CODE[f.cat], n = 1, code; do { code = pre + '-' + String(n).padStart(4, '0'); n++; } while (I[code]);
    var makes = String(f.makes || '').split(',').map(function (m) { return m.trim(); }).filter(Boolean);
    I[code] = { cat: f.cat, name: name, unit: f.unit || 'nos', rate: Number(f.rate) || 0, last: Number(f.rate) || 0, make: makes[0] || '', makes: makes, gst: Number(f.gst) || 18, hsn: (f.hsn || '').trim(), type: f.type === 'CONSUMABLE' ? 'CONSUMABLE' : 'BILLABLE' };
    S.store.on[code] = 0;
    Object.keys(S.projects).forEach(function (p) { S.hist[p][code] = S.hist[p][code] || { ind: 0, bill: 0 }; S.siteStock[p][code] = S.siteStock[p][code] || { rx: 0, iss: 0 }; });
    return code;
  };


  /* ================================================================ the central store as a warehouse
     A store login sees only the stores it keeps. The store packs approved PRNs into one challan per site and
     explains every shortfall as damaged or missing; it audits its shelves; and it reports damage or loss at any
     time. None of that touches stock until Procurement approves it — then the stock comes off, and anything
     that was set aside for a PRN goes back to Procurement to buy again. */
  ERP.storesOf = function (S, uid) { var r = ERP.role(S, uid), ks = Object.keys(S.stores || {}); return r === 'STORE' ? ks.filter(function (k) { return S.stores[k].keeper === uid; }) : ks; };
  ERP.LOSS = { damaged: 'Damaged', missing: 'Missing', extra: 'Found extra' };
  ERP.TYPE.DAMAGE = 'Damage / missing';
  /* what pending damage and missing notes hold back of an item: still on the books, not usable */
  ERP.underReview = function (S, it) { return ERP.sum((S.dmgs || []).filter(function (d) { return d.status === 'pending'; }), function (d) { return ERP.sum(d.lines.filter(function (l) { return l.item === it && l.kind !== 'extra'; }), function (l) { return l.qty; }); }); };
  ERP.sentTill = function (l) { return (l.sent || 0) + (l.xsent || 0) + (l.direct || 0); };
  /* every approved PRN line, as the store sees it */
  ERP.fulfilLines = function (S) {
    return ERP.approvedLines(S).filter(function (x) { return !x.prn.replace || x.l.store; }).map(function (x) {
      var s = x.s, sent = ERP.sentTill(x.l), pending = Math.max(0, x.l.qty - sent), held = ERP.sum((S.dmgs || []).filter(function (d) { return d.status === 'pending'; }), function (d) { return ERP.sum(d.lines.filter(function (l) { return l.prn === x.prn.id && l.idx === x.idx && !l.requeued; }), function (l) { return l.qty; }); });
      var ready = Math.max(0, Math.min(s.aside - held, S.store.on[x.l.item] || 0)), waiting = s.toDecide + s.cart + s.ord + s.xfer;
      return { prn: x.prn, l: x.l, idx: x.idx, item: x.l.item, asked: x.l.qty, sent: sent, pending: pending, ready: ready, held: held, waiting: waiting, onWay: s.onWay, s: s };
    });
  };
  ERP.fulfilState = function (ls) {
    var pend = ERP.sum(ls, function (x) { return x.pending; }), ready = ERP.sum(ls, function (x) { return x.ready; });
    if (pend < 0.0005) return { k: 'sent', label: 'Sent in full', tone: 'done' };
    if (ready > 0.0005 && ls.every(function (x) { return x.pending < 0.0005 || x.ready >= x.pending - x.onWay - 0.0005; })) return { k: 'ready', label: 'Ready to send', tone: 'done' };
    if (ready > 0.0005) return { k: 'part', label: 'Part ready', tone: 'attention' };
    if (ERP.sum(ls, function (x) { return x.held; }) > 0.0005) return { k: 'held', label: 'Held for review', tone: 'stopped' };
    return { k: 'wait', label: ERP.sum(ls, function (x) { return x.onWay; }) > 0.0005 && !ERP.sum(ls, function (x) { return x.waiting; }) ? 'On the road' : 'Waiting for stock', tone: 'info' };
  };
  var lossDoc = function (S, uid, f) {
    var lines = (f.lines || []).filter(function (l) { return Number(l.qty) > 0; }).map(function (l) { return { item: l.item, kind: l.kind, qty: Number(l.qty), prn: l.prn || null, idx: l.idx == null ? null : l.idx, photos: (l.photos || []).slice(0, ERP.MAX_PHOTOS), note: (l.note || '').trim() }; });
    if (!lines.length) fail('Type how much is damaged or missing');
    var room = {};
    lines.forEach(function (l) {
      if (!ERP.LOSS[l.kind]) fail('Say whether it is damaged or missing');
      if (l.kind === 'damaged' && !l.photos.length) fail(ERP.iname(l.item) + ': a photo of the damage is needed');
      if (l.kind !== 'extra') { if (room[l.item] == null) room[l.item] = (S.store.on[l.item] || 0) - ERP.underReview(S, l.item); room[l.item] -= l.qty; if (room[l.item] < -0.0005) fail(ERP.iname(l.item) + ': only ' + ERP.q(Math.max(0, room[l.item] + l.qty), l.item) + ' is on the books that is not already under review'); }
    });
    var d = { id: ERP.nextId(S, 'DM', 'DM'), store: f.store || 'STORE', source: f.source || 'direct', ref: f.ref || '', date: ERP.TODAY, by: uid, status: 'pending', lines: lines, chain: newChain(2, uid) };
    (S.dmgs = S.dmgs || []).unshift(d);
    log(S, uid, 'DAMAGE', d.id, null, 'Reported ' + lines.map(function (l) { return ERP.LOSS[l.kind].toLowerCase() + ' ' + ERP.q(l.qty, l.item) + ' ' + ERP.iname(l.item); }).join(', '));
    return d;
  };
  ERP.reportLoss = function (S, uid, f) { mustRole(S, uid, ['STORE'], 'report damage or loss at the store'); if (ERP.storesOf(S, uid).indexOf(f.store || 'STORE') < 0) fail('You do not keep this store'); return lossDoc(S, uid, f); };

  /* Pack and dispatch: one challan for the PRNs picked for one site. picks: [{ prn, idx, qty, kind, photos, note }]
     — anything packed short of what is ready must say why, and becomes a damage / missing note. */
  ERP.pack = function (S, uid, to, f) {
    mustRole(S, uid, ['STORE'], 'pack and dispatch from the store');
    var ready = {}; ERP.fulfilLines(S).forEach(function (x) { ready[x.prn.id + ':' + x.idx] = x; });
    var send = [], short = [], use = {};
    (f.picks || []).forEach(function (p) {
      var x = ready[p.prn + ':' + p.idx]; if (!x) fail(p.prn + ' has nothing ready to send on that line');
      if (x.prn.project !== to) fail('All PRNs on one challan must be for the same site');
      var q = Number(p.qty) || 0; if (q < 0) fail('Quantities cannot be negative');
      if (q > x.ready + 0.0005) fail(x.prn.id + ' · ' + ERP.iname(x.item) + ': only ' + ERP.q(x.ready, x.item) + ' is ready');
      if (q > 0) { send.push({ x: x, q: q }); use[x.item] = (use[x.item] || 0) + q; }
      var gap = Math.round((x.ready - q) * 1000) / 1000;
      if (gap > 0.0005) {
        var dmg = Number(p.damaged) || 0, mis = Number(p.missing) || 0, later = Number(p.later) || 0;
        if (!dmg && !mis && !later && ERP.LOSS[p.kind]) { if (p.kind === 'damaged') dmg = gap; else mis = gap; }
        if (dmg < 0 || mis < 0 || later < 0) fail('Quantities cannot be negative');
        if (Math.abs(dmg + mis + later - gap) > 0.0005) fail(x.prn.id + ' · ' + ERP.iname(x.item) + ': ' + ERP.q(gap, x.item) + ' less than ready — say how much is damaged, how much is missing' + ' and how much waits for the next trip');
        if (dmg > 0.0005) short.push({ item: x.item, kind: 'damaged', qty: dmg, prn: x.prn.id, idx: x.idx, photos: p.photos, note: p.note });
        if (mis > 0.0005) short.push({ item: x.item, kind: 'missing', qty: mis, prn: x.prn.id, idx: x.idx, photos: [], note: p.note });
      }
    });
    if (!send.length && !short.length) fail('Pick at least one PRN line');
    Object.keys(use).forEach(function (it) { if (use[it] > (S.store.on[it] || 0) + 0.0005) fail(ERP.iname(it) + ': only ' + ERP.q(S.store.on[it] || 0, it) + ' on the shelf'); });
    var dm = short.length ? lossDoc(S, uid, { store: 'STORE', source: 'dispatch', lines: short }) : null, dc = null;
    if (send.length) {
      if (!(f.vehicle || '').trim()) fail('Type the vehicle number');
      dc = { id: ERP.nextId(S, 'DC', 'DC'), from: 'STORE', to: to, date: ERP.TODAY, vehicle: f.vehicle.trim(), driver: (f.driver || '').trim(), mode: f.mode || 'OWN', transporter: (f.transporter || '').trim(), status: 'transit', by: uid, lines: [], packed: true };
      send.forEach(function (o) { var l = o.x.l; l.sent += o.q; S.store.on[l.item] -= o.q; dc.lines.push({ item: l.item, qty: o.q, rcv: null, prn: o.x.prn.id, idx: o.x.idx }); S.moves.push({ date: ERP.TODAY, doc: dc.id, place: 'STORE', dir: 'out', item: l.item, qty: o.q, by: uid, note: 'to ' + ERP.pname(S, to) + ' · ' + o.x.prn.id }); });
      S.challans.unshift(dc);
      log(S, uid, 'DC', dc.id, to, 'Packed and dispatched ' + dc.lines.length + ' lines');
    }
    if (dm) dm.ref = dc ? dc.id : '';
    return { dc: dc, dm: dm };
  };

  /* Stock audit: count what is on the shelf. lines: { item: { counted, damaged, missing, photos, note } }.
     Short of the books must be split into damaged and missing; more than the books is found extra. */
  ERP.saveAudit = function (S, uid, f, submit) {
    mustRole(S, uid, ['STORE'], 'audit the store');
    var a = f.id ? (S.audits || []).filter(function (x) { return x.id === f.id; })[0] : null;
    if (a && a.status !== 'draft') fail(a.id + ' is already submitted');
    if (!a) { a = { id: ERP.nextId(S, 'AUD', 'AUD'), store: f.store || 'STORE', date: ERP.TODAY, by: uid, status: 'draft', lines: [] }; (S.audits = S.audits || []).unshift(a); }
    var out = [], loss = [];
    Object.keys(f.lines || {}).forEach(function (it) {
      var v = f.lines[it]; if (v.counted === '' || v.counted == null) return;
      var c = Number(v.counted); if (!(c >= 0)) fail(ERP.iname(it) + ': type the count');
      var sys = Math.max(0, (S.store.on[it] || 0) - ERP.underReview(S, it)), diff = Math.round((c - sys) * 1000) / 1000, dmg = Number(v.damaged) || 0, mis = Number(v.missing) || 0, ext = 0;
      if (diff < 0) { if (v.missing === '' || v.missing == null) mis = Math.max(0, Math.round((-diff - dmg) * 1000) / 1000); if (Math.abs(dmg + mis + diff) > 0.0005) fail(ERP.iname(it) + ': ' + ERP.q(-diff, it) + ' short — damaged and missing must add up to that'); }
      else { dmg = 0; mis = 0; ext = diff; }
      if (submit && dmg > 0 && !(v.photos || []).length) fail(ERP.iname(it) + ': a photo of the damage is needed');
      out.push({ item: it, system: sys, counted: c, damaged: dmg, missing: mis, extra: ext, photos: (v.photos || []).slice(0, ERP.MAX_PHOTOS), note: (v.note || '').trim() });
      if (dmg) loss.push({ item: it, kind: 'damaged', qty: dmg, photos: v.photos, note: v.note });
      if (mis) loss.push({ item: it, kind: 'missing', qty: mis, photos: [], note: v.note });
      if (ext) loss.push({ item: it, kind: 'extra', qty: ext, photos: [], note: v.note });
    });
    if (submit && !out.length) fail('Count at least one item');
    a.lines = out; a.date = ERP.TODAY;
    if (submit) { a.status = 'done'; if (loss.length) { var d = lossDoc(S, uid, { store: a.store, source: 'audit', ref: a.id, lines: loss }); a.dm = d.id; } log(S, uid, 'AUD', a.id, null, 'Stock audit of ' + out.length + ' items' + (loss.length ? ', differences sent for approval' : ', no differences')); }
    return a;
  };

  /* A damage / missing note is signed twice. Procurement checks it first (level 1): anything that was set aside
     for a PRN goes straight back to Procurement to buy again, so the site is not kept waiting. Management
     approves it (level 2): only then does the stock come off the books — or found stock go on. Until then the
     quantity is under review: still counted, but nobody can pack it or assign it. Either can refuse, with a
     reason; a refused note releases what it held. */
  ERP.decideLoss = function (S, uid, id, action, note) {
    var d = (S.dmgs || []).filter(function (x) { return x.id === id; })[0]; if (!d) fail('No such note');
    if (!ERP.canSign(S, uid, 'DAMAGE', d)) fail(d.chain.level === 1 ? 'Procurement checks a damage or missing note first' : d.chain.signed.some(function (g) { return g.by === uid; }) ? 'You checked it at level 1; Management approves level 2' : 'Management approves it after Procurement has checked it');
    note = (note || '').trim();
    if (action !== 'approve' && !note) fail('Say why');
    var lv = d.chain.level, ev = function (act) { d.chain.events.push({ at: ERP.TODAY, by: uid, act: act, note: note }); };
    if (action === 'approve' && lv === 1) {
      var back = 0;
      d.lines.forEach(function (l) { if (!l.prn || l.requeued) return; var r = findPrn(S, l.prn), pl = r && r.lines[l.idx]; if (pl) { pl.store = Math.max(pl.sent, pl.store - l.qty); l.requeued = true; back++; } });
      d.chain.signed.push({ by: uid, at: ERP.TODAY, lv: 1 }); d.chain.level = 2; d.chain.since = ERP.TODAY; d.checkedBy = uid; d.checkedAt = ERP.TODAY; d.checkNote = note;
      ev('Checked by Procurement');
      log(S, uid, 'DAMAGE', d.id, null, 'Checked by Procurement · with Management');
      return d.id + ' checked. It is with Management to approve' + (back ? '; what was set aside for the PRN is back with you to buy again.' : '.');
    }
    if (action === 'approve') {
      d.lines.forEach(function (l) { if (l.kind !== 'extra' && l.qty > (S.store.on[l.item] || 0) + 0.0005) fail(ERP.iname(l.item) + ': the store holds only ' + ERP.q(S.store.on[l.item] || 0, l.item) + ' now'); });
      d.lines.forEach(function (l) {
        var sg = l.kind === 'extra' ? 1 : -1; S.store.on[l.item] = (S.store.on[l.item] || 0) + sg * l.qty;
        S.moves.push({ date: ERP.TODAY, doc: d.id, place: d.store === 'STORE' ? 'STORE' : d.store, dir: l.kind === 'extra' ? 'found' : 'loss', kind: l.kind, item: l.item, qty: l.qty, by: uid, note: ERP.LOSS[l.kind].toLowerCase() + ' · ' + ({ audit: 'stock audit ' + d.ref, dispatch: 'while packing ' + (d.ref || ''), direct: 'reported at the store' }[d.source] || '') });
        if (l.prn && !l.requeued) { var r = findPrn(S, l.prn), pl = r && r.lines[l.idx]; if (pl) { pl.store = Math.max(pl.sent, pl.store - l.qty); l.requeued = true; } }
      });
      d.status = 'approved'; d.chain.status = 'approved'; d.chain.signed.push({ by: uid, at: ERP.TODAY, lv: 2 }); d.decidedBy = uid; d.decidedAt = ERP.TODAY; d.note = note;
      ev('Approved by Management');
      log(S, uid, 'DAMAGE', d.id, null, 'Approved — stock adjusted');
      return d.id + ' approved. The stock is adjusted.';
    }
    d.status = 'refused'; d.chain.status = 'refused'; d.decidedBy = uid; d.decidedAt = ERP.TODAY; d.note = note;
    ev('Refused at level ' + lv);
    log(S, uid, 'DAMAGE', d.id, null, 'Refused at level ' + lv);
    return d.id + ' refused. ' + (d.lines.some(function (l) { return l.requeued; }) ? 'The stock it held is free again; the PRN stays with Procurement.' : d.lines.some(function (l) { return l.prn; }) ? 'What it held is ready to pack again.' : 'The stock it held is free again.');
  };


  /* ================================================================ buying, the way an online order works
     Procurement decides each PRN line: the store sends it from its stock, or it goes to the cart. The store can
     ask for stock too (a store request), which goes straight to the cart's list. From the cart Procurement
     compares quotes, chooses where each site's share is delivered (the rest comes to the central store) and sends
     it for approval in one go. Management signs the rates; the order is then placed on its own and goes to the GM
     of the project it serves, then Management — the real system's two documents, without two forms to fill. */
  var r3b = function (n) { return Math.round(n * 1000) / 1000; };
  ERP.TYPE.SREQ = 'Store request';

  /* ---- store requests */
  ERP.raiseStoreReq = function (S, uid, f) {
    mustRole(S, uid, ['STORE'], 'ask Procurement for stock');
    var lines = (f.lines || []).map(function (l) { return { item: l.item, qty: Number(l.qty) || 0 }; }).filter(function (l) { return l.qty > 0; });
    if (!lines.length) fail('Add at least one item with a quantity');
    var seen = {}; lines.forEach(function (l) { if (!I[l.item]) fail('Unknown item ' + l.item); if (seen[l.item]) fail(ERP.iname(l.item) + ' is on the request twice'); seen[l.item] = 1; });
    if (!(f.forWhom || '').trim()) fail('Say who or what it is for');
    if (f.need && f.need < ERP.TODAY) fail('The needed-by date cannot be in the past');
    S.sreqs = S.sreqs || []; if (!S.seq.SR) S.seq.SR = 1;
    var q = { id: ERP.nextId(S, 'SR', 'SR'), store: 'STORE', by: uid, date: ERP.TODAY, need: f.need || ERP.addDays(ERP.TODAY, 10), forWhom: f.forWhom.trim(), note: (f.note || '').trim(), status: 'open',
      lines: lines.map(function (l) { return { item: l.item, qty: l.qty, cart: 0, ord: 0, rcv: 0, declined: 0 }; }) };
    S.sreqs.unshift(q); log(S, uid, 'SREQ', q.id, null, 'Asked Procurement for ' + lines.length + (lines.length === 1 ? ' item' : ' items') + ' · for ' + q.forWhom);
    return q;
  };
  ERP.srState = function (q) {
    if (q.status === 'closed') return { k: 'closed', label: 'Closed' + (q.closedNote ? ' · ' + q.closedNote : ''), tone: 'neutral' };
    var t = function (k) { return ERP.sum(q.lines, function (l) { return l[k] || 0; }); }, want = t('qty') - t('declined');
    if (t('rcv') > 0.0005 && t('rcv') >= want - 0.0005) return { k: 'done', label: 'Received in full', tone: 'done' };
    if (t('rcv') > 0.0005) return { k: 'part', label: 'Part received', tone: 'attention' };
    if (t('ord') > 0.0005) return { k: 'ordered', label: 'Ordered', tone: 'info' };
    if (t('cart') > 0.0005 && ERP.sum(q.lines, ERP.srLeft) < 0.0005) return { k: 'cart', label: 'Being bought', tone: 'info' };
    if (t('cart') > 0.0005) return { k: 'cart', label: 'Part in the cart', tone: 'info' };
    return { k: 'open', label: 'With Procurement', tone: 'attention' };
  };
  ERP.srToCart = function (S, uid, id, qtys) {
    mustRole(S, uid, ['PROC'], 'buy for a store request');
    var q = srOf(S, id); if (q.status === 'closed') fail(id + ' is closed');
    var n = 0;
    q.lines.forEach(function (l, i) {
      var left = ERP.srLeft(l), v = qtys && qtys[i] != null ? Number(qtys[i]) || 0 : left;
      if (v < 0) fail('Quantities cannot be negative'); if (v > left + 0.0005) fail(ERP.iname(l.item) + ': only ' + ERP.q(left, l.item) + ' is still to decide');
      if (v > 0) { l.cart = (l.cart || 0) + v; n++; }
    });
    if (!n) fail('Nothing left to add from ' + id);
    log(S, uid, 'SREQ', id, null, 'Added to the cart');
    return id + ': ' + n + (n === 1 ? ' item' : ' items') + ' added to the cart. They will be delivered to the central store.';
  };
  ERP.closeStoreReq = function (S, uid, id, note) {
    var q = srOf(S, id), r = ERP.role(S, uid);
    if (q.status === 'closed') fail(id + ' is already closed');
    if (r !== 'PROC' && !(r === 'STORE' && q.by === uid)) fail('Only Procurement, or the store keeper who asked, can close it');
    if (r === 'PROC' && !(note || '').trim()) fail('Say why — the store sees it');
    if (q.lines.some(function (l) { return (l.ord || 0) > 0.0005; })) fail('Part of it is on an order already. It closes itself when that arrives.');
    q.lines.forEach(function (l) { l.declined = (l.declined || 0) + ERP.srLeft(l) + (l.cart || 0); l.cart = 0; });
    q.status = 'closed'; q.closedBy = uid; q.closedNote = (note || '').trim() || 'withdrawn by the store';
    log(S, uid, 'SREQ', id, null, 'Closed · ' + q.closedNote);
    return id + ' closed.';
  };

  /* ---- the suggestion: what the store has free goes first, to the PRN needed soonest */
  ERP.suggestions = function (S) {
    var free = {}, out = {};
    ERP.approvedLines(S).filter(function (x) { return x.s.toDecide > 0.0005; })
      .sort(function (a, b) { return a.prn.need < b.prn.need ? -1 : a.prn.need > b.prn.need ? 1 : a.prn.id < b.prn.id ? -1 : a.prn.id > b.prn.id ? 1 : a.idx - b.idx; })
      .forEach(function (x) {
        if (free[x.l.item] == null) free[x.l.item] = Math.max(0, ERP.storeRow(S, x.l.item).free);
        var st = r3b(Math.min(free[x.l.item], x.s.toDecide)); free[x.l.item] = r3b(free[x.l.item] - st);
        (out[x.prn.id] = out[x.prn.id] || []).push({ idx: x.idx, item: x.l.item, toDecide: x.s.toDecide, store: st, buy: r3b(x.s.toDecide - st) });
      });
    return out;
  };
  ERP.decideSuggested = function (S, uid, id) {
    var sg = ERP.suggestions(S)[id]; if (!sg) fail(id + ' has nothing left to decide');
    return ERP.decidePrn(S, uid, id, sg.map(function (x) { return { idx: x.idx, store: x.store, buy: x.buy }; }));
  };

  /* ---- how a PRN is being fulfilled: from the store's own stock, bought by Procurement, or from another site —
     and how much of each has reached the site. Bought material that came through the store counts as bought. */
  ERP.prnFill = function (S, r) {
    var lines = r.lines.map(function (l, i) {
      var bought = 0, boughtIn = 0, viaStore = 0, viaSite = 0;
      S.pos.forEach(function (po) { po.locs.forEach(function (lc) { lc.alloc.forEach(function (a) { if (a.prn === r.id && a.idx === i) { bought += a.qty; if (lc.place === 'STORE') boughtIn += a.rel || 0; } }); }); });
      S.challans.forEach(function (d) { d.lines.forEach(function (dl) { if (dl.prn !== r.id || (dl.idx != null ? dl.idx !== i : dl.item !== l.item)) return; if (d.from === 'STORE') viaStore += dl.rcv || 0; else viaSite += dl.rcv || 0; }); });
      var s = ERP.ls(l), stock = Math.max(0, l.store - boughtIn), xfer = (l.xfer || 0) + (l.xsent || 0);
      var dStock = Math.min(stock, viaStore), dBought = Math.min(bought, (l.direct || 0) + Math.max(0, viaStore - dStock)), dXfer = Math.min(xfer, viaSite);
      return { idx: i, item: l.item, asked: l.qty, stock: stock, bought: bought, xfer: xfer, cart: l.cart, toDecide: s.toDecide, dStock: dStock, dBought: dBought, dXfer: dXfer, got: dStock + dBought + dXfer };
    });
    var sum = function (k) { return ERP.sum(lines, function (x) { return x[k] * I[x.item].rate; }); }, tot = sum('asked') || 1, pct = {};
    ['stock', 'bought', 'xfer', 'cart', 'toDecide', 'dStock', 'dBought', 'dXfer', 'got'].forEach(function (k) { pct[k] = sum(k) / tot * 100; });
    return { lines: lines, pct: pct, decided: lines.every(function (x) { return x.toDecide < 0.0005 && x.cart < 0.0005; }), atSite: lines.every(function (x) { return x.got >= x.asked - 0.0005; }) };
  };

  /* ---- what in the cart is already in an order request: waiting for approval, approved, or sent back to fix */
  ERP.cartLocked = function (S) {
    var o = {};
    S.cmps.forEach(function (c) { if (c.po || ['pending', 'approved', 'returned', 'draft'].indexOf(c.status) < 0) return; c.items.forEach(function (x) { var e = o[x.item] = o[x.item] || { qty: 0, by: [] }; e.qty += x.qty; e.by.push(c); }); });
    return o;
  };

  /* ---- where an order would deliver each item, worked out the way the order itself will be (nothing changes):
     store-request lines and PRNs not sent straight to their site go to the central store; extra goes there too */
  ERP.planSplit = function (S, qty, direct) {
    var out = {}, add = function (pl, it, q, who) { var o = out[pl] = out[pl] || { items: {}, for: {} }; o.items[it] = r3b((o.items[it] || 0) + q); if (who) o.for[who] = 1; };
    var cart = ERP.cart(S);
    Object.keys(qty).forEach(function (it) {
      var rem = Number(qty[it]) || 0, g = cart.filter(function (x) { return x.item === it; })[0];
      (g ? g.parts : []).forEach(function (pt) { if (rem <= 0.0005) return; var take = Math.min(rem, pt.qty); rem = r3b(rem - take); add(pt.sr ? 'STORE' : direct && (direct[pt.project] || direct[pt.prn]) ? pt.project : 'STORE', it, take, pt.prn || pt.sr); });
      if (rem > 0.0005) add('STORE', it, rem, 'stock');
    });
    return out;
  };

  /* ---- placing an order: the comparison and its delivery plan go for approval together */
  var planPo = function (S, c) {
    var t = c.terms[c.chosen] || {}, items = {};
    c.items.forEach(function (x) { items[x.item] = { qty: x.qty, rate: Math.round((Number(c.quotes[c.chosen][x.item]) || 0) * (1 - (Number(t.disc) || 0) / 100) * 100) / 100, gst: c.plan.gst && c.plan.gst[x.item] != null ? Number(c.plan.gst[x.item]) : 18 }; });
    return { sup: c.chosen, expected: ERP.addDays(ERP.TODAY, Number(c.plan.days || t.days) || 7), notes: c.plan.notes || '', items: items, direct: c.plan.direct || {}, cmp: c.id, freight: Number(t.freight) || 0 };
  };
  ERP.placeOrder = function (S, uid, f) {
    mustRole(S, uid, ['PROC'], 'place an order');
    var items = (f.items || []).map(function (x) { return { item: x.item, qty: r3b(Number(x.qty) || 0) }; }).filter(function (x) { return x.qty > 0; });
    if (!items.length) fail('Nothing to order — every quantity is 0');
    var sups = (f.sups || []).filter(function (s, i, a) { return ERP.SUPPLIERS[s] && a.indexOf(s) === i; }); if (!sups.length) fail('Add at least one supplier’s quote');
    var old = f.cmp ? S.cmps.filter(function (x) { return x.id === f.cmp; })[0] : null;
    if (f.cmp && (!old || old.po || ['returned', 'draft'].indexOf(old.status) < 0)) fail((f.cmp || 'This request') + ' cannot be changed now');
    var c = { items: items, sups: sups, quotes: {}, terms: {} };
    sups.forEach(function (s) {
      c.quotes[s] = {}; items.forEach(function (x) { var v = f.quotes && f.quotes[s] ? Number(f.quotes[s][x.item]) : 0; if (v > 0) c.quotes[s][x.item] = v; });
      var t = (f.terms && f.terms[s]) || {}; c.terms[s] = { disc: Number(t.disc) || 0, freight: Number(t.freight) || 0, credit: t.credit === '' || t.credit == null ? ERP.SUPPLIERS[s].credit || 30 : Number(t.credit) || 0, days: Number(t.days) || 7, dest: 'STORE' };
    });
    if (!f.chosen || sups.indexOf(f.chosen) < 0) fail('Choose the supplier to order from');
    var l = ERP.cmpLanded(c, f.chosen); if (!l.complete) fail(ERP.SUPPLIERS[f.chosen].name + ' has not quoted every item');
    var best = ERP.cmpBest(c); if (best && best !== f.chosen && !(f.reason || '').trim()) fail('Say why ' + ERP.SUPPLIERS[f.chosen].name + ' over ' + ERP.SUPPLIERS[best].name + ', which lands cheaper');
    var doc = old || { id: ERP.nextId(S, 'CMP', 'CMP'), by: uid, on: ERP.TODAY, po: '' };
    Object.assign(doc, c, { chosen: f.chosen, reason: (f.reason || '').trim(), status: 'pending', chain: newChain(2, uid), on: ERP.TODAY,
      plan: { direct: Object.assign({}, f.direct || {}), days: Number(c.terms[f.chosen].days) || 7, gst: Object.assign({}, f.gst || {}), notes: (f.notes || '').trim() } });
    delete doc.returnNote;
    if (!old) S.cmps.unshift(doc);
    log(S, uid, 'COMPARISON', doc.id, null, (old ? 'Fixed and sent again' : 'Order sent for approval') + ' · ' + ERP.SUPPLIERS[f.chosen].name);
    return doc;
  };
  ERP.cancelOrderReq = function (S, uid, id) {
    mustRole(S, uid, ['PROC'], 'cancel an order request');
    var c = S.cmps.filter(function (x) { return x.id === id; })[0];
    if (!c || c.po || ['returned', 'draft'].indexOf(c.status) < 0) fail('Only a request that was sent back can be cancelled');
    c.status = 'cancelled'; log(S, uid, 'COMPARISON', id, null, 'Cancelled');
    return id + ' cancelled. Its items are free in the cart again.';
  };
  /* a comparison approved before it carried a delivery plan: choose the delivery now and place the order */
  ERP.orderFromCmp = function (S, uid, id, f) {
    mustRole(S, uid, ['PROC'], 'place an order');
    var c = S.cmps.filter(function (x) { return x.id === id; })[0];
    if (!c || c.status !== 'approved' || c.po) fail('This comparison cannot be ordered now');
    c.plan = { direct: Object.assign({}, f.direct || {}), days: Number(f.days || (c.terms[c.chosen] || {}).days) || 7, gst: Object.assign({}, f.gst || {}), notes: (f.notes || '').trim() };
    var po = buildPo(S, uid, planPo(S, c), true); c.po = po.id;
    log(S, uid, 'PO', po.id, ERP.poProjects(S, po)[0] || null, 'Placed from ' + c.id);
    return po;
  };
  /* every order, from the moment it is sent: rates with Management, the order with GM and Management, then delivery */
  ERP.orders = function (S) {
    var out = [];
    S.cmps.forEach(function (c) {
      if (c.status === 'cancelled' || (c.po && S.pos.some(function (x) { return x.id === c.po; }))) return;
      out.push({ key: c.id, cmp: c, po: null, sup: c.chosen, date: c.on, by: c.by, stage: c.status === 'returned' ? 'back' : c.status === 'approved' ? 'toorder' : c.status === 'draft' ? 'draft' : 'rates' });
    });
    S.pos.forEach(function (po) {
      var c = po.cmp ? S.cmps.filter(function (x) { return x.id === po.cmp; })[0] : null, rv = ERP.poRecv(po);
      out.push({ key: po.id, cmp: c || null, po: po, sup: po.sup, date: po.date, by: po.by, stage: po.status === 'returned' ? 'back' : po.status === 'draft' ? 'draft' : po.status === 'pending' ? 'order' : rv.full ? 'done' : rv.none ? 'placed' : 'part' });
    });
    return out.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : a.key < b.key ? 1 : -1; });
  };

})(typeof window !== 'undefined' ? window : globalThis);
