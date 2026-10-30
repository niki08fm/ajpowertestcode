/* AJ Power ERP prototype — the analysis layer behind Reports & trends and the
   extra registers in the Report centre. Everything is worked out from the live
   documents; nothing here is stored.
   Material is valued at the store rate, so every stage of the flow is in the
   same unit and the drops between stages are comparable. */
(function (G) {
  var ERP = G.ERP, I = ERP.ITEMS;
  var M = function (n) { return ERP.money(n); };
  var rate = function (it) { return I[it] ? I[it].rate : 0; };
  var col = function (k, label, o) { return Object.assign({ k: k, label: label, al: '', money: null, kind: 'text' }, o || {}); };
  var AN = ERP.AN = {};
  ERP.CATS = ['Cables', 'Conduits and trays', 'Earthing', 'Switchgear', 'Accessories'];
  ERP.MONTHS = [['2026-05', 'May'], ['2026-06', 'Jun'], ['2026-07', 'Jul'], ['2026-08', 'Aug'], ['2026-09', 'Sep'], ['2026-10', 'Oct']];
  var storeSeen = function (S, uid) { return ['MGMT', 'GM', 'STORE', 'PROC'].indexOf(ERP.role(S, uid)) >= 0; };

  /* ---- material flow: indented → committed → reached site → used → billed */
  AN.spine = function (S, sc) {
    var ind = 0, open = 0, rx = 0, used = 0, billed = 0;
    sc.forEach(function (p) { Object.keys(I).forEach(function (it) { var r = rate(it), x = S.siteStock[p] && S.siteStock[p][it]; ind += ERP.indQty(S, p, it) * r; if (x) { rx += x.rx * r; used += x.iss * r; } billed += ERP.billedQty(S, p, it, ['raised']) * r; }); });
    ERP.approvedLines(S).forEach(function (x) { if (sc.indexOf(x.prn.project) >= 0) open += (x.s.toDecide + x.s.cart) * rate(x.l.item); });
    return [
      { k: 'ind', name: 'Indented', sub: 'approved PRNs', v: ind, go: ['report', { id: 'prn' }] },
      { k: 'com', name: 'Ordered or sent', sub: 'from store, bought or transferred', v: ind - open, go: ['report', { id: 'purchase' }] },
      { k: 'rx', name: 'Reached site', sub: 'received at site', v: rx, go: ['report', { id: 'challans' }] },
      { k: 'used', name: 'Used at site', sub: 'issued to workers', v: used, go: ['report', { id: 'consumption' }] },
      { k: 'bill', name: 'Billed to client', sub: 'in raised RA bills', v: billed, go: ['report', { id: 'bills' }] }
    ];
  };

  /* ---- where value is sitting still, each row a queue someone can act on */
  AN.stuck = function (S, sc) {
    var inSc = function (p) { return sc.indexOf(p) >= 0; }, rows = [];
    var td = { n: 0, v: 0 }, ct = { n: 0, v: 0 }, as = { n: 0, v: 0 };
    ERP.approvedLines(S).forEach(function (x) { if (!inSc(x.prn.project)) return; var r = rate(x.l.item);
      if (x.s.toDecide > 0) { td.n++; td.v += x.s.toDecide * r; } if (x.s.cart > 0) { ct.n++; ct.v += x.s.cart * r; } if (x.s.aside > 0) { as.n++; as.v += x.s.aside * r; } });
    var od = { n: 0, v: 0 }; S.pos.forEach(function (po) { if (po.status !== 'approved') return; var serves = ERP.poProjects(S, po).some(inSc) || po.locs.some(function (l) { return l.place === 'STORE'; }); if (!serves) return; var left = 0; po.locs.forEach(function (lc) { Object.keys(lc.items).forEach(function (it) { var q = lc.items[it] - (lc.rcv[it] || 0); if (q > 0) { var pl = po.lines.filter(function (l) { return l.item === it; })[0]; left += q * (pl ? pl.rate : rate(it)); } }); }); if (left > 0.5) { od.n++; od.v += left; } });
    var tr = { n: 0, v: 0 }; S.challans.forEach(function (d) { if (d.status !== 'done' && inSc(d.to)) { tr.n++; tr.v += ERP.sum(d.lines, function (l) { return Math.max(0, l.qty - (l.rcv || 0)) * rate(l.item); }); } });
    var wip = AN.wip(S, sc), wv = ERP.sum(wip, function (w) { return w.val; });
    var aps = ERP.approvals(S).filter(function (a) { return !a.project || inSc(a.project); });
    if (td.n) rows.push({ stage: 'Approved, not decided', by: 'Procurement has not chosen store, buy or transfer', n: td.n, v: td.v, owner: 'Procurement', go: ['report', { id: 'unordered' }] });
    if (ct.n) rows.push({ stage: 'In the cart, not ordered', by: 'No purchase order placed yet', n: ct.n, v: ct.v, owner: 'Procurement', go: ['report', { id: 'unordered' }] });
    if (od.n) rows.push({ stage: 'Ordered, not received', by: 'The supplier has not delivered in full', n: od.n, v: od.v, owner: 'Supplier, Store', go: ['report', { id: 'pending' }] });
    if (as.n) rows.push({ stage: 'Set aside at store, not sent', by: 'Waiting for the store to dispatch', n: as.n, v: as.v, owner: 'Store', go: ['report', { id: 'stock' }] });
    if (tr.n) rows.push({ stage: 'On the way, not signed', by: 'The site has not signed the challan', n: tr.n, v: tr.v, owner: 'Site', go: ['report', { id: 'challans' }] });
    if (wv > 0) rows.push({ stage: 'Used at site, not billed', by: 'Not yet in an RA bill (at work-order rates)', n: wip.length, v: wv, owner: 'Billing', go: ['report', { id: 'wip' }] });
    if (aps.length) rows.push({ stage: 'Waiting for a signature', by: 'Sitting with an approver', n: aps.length, v: ERP.sum(aps, function (a) { return a.type === 'BOQ' ? 0 : a.amount || 0; }), owner: 'Approvers', go: ['approvals', {}] });
    return rows;
  };

  /* ---- how long documents have waited, in age bands */
  AN.BANDS = ['0–7 days', '8–15 days', '16–30 days', '30+ days'];
  var band = function (d) { return d <= 7 ? 0 : d <= 15 ? 1 : d <= 30 ? 2 : 3; };
  AN.ageing = function (S, sc) {
    var inSc = function (p) { return sc.indexOf(p) >= 0; }, docs = [];
    ERP.approvals(S).forEach(function (a) { if (a.project && !inSc(a.project)) return; docs.push({ id: a.id, type: 'Waiting for approval', what: ERP.TYPE[a.type], proj: a.project, since: a.chain.since, days: a.days, go: ['approvals', {}] }); });
    S.pos.forEach(function (po) { if (po.status !== 'approved' || ERP.poRecv(po).full) return; var ps = ERP.poProjects(S, po); if (ps.length && !ps.some(inSc)) return; docs.push({ id: po.id, type: 'Order not fully received', what: ERP.SUPPLIERS[po.sup].name, proj: ps[0] || 'STORE', since: po.date, days: Math.max(0, ERP.days(po.date, ERP.TODAY)), go: ['po', { id: po.id }] }); });
    S.challans.forEach(function (d) { if (d.status === 'done' || !inSc(d.to)) return; docs.push({ id: d.id, type: d.status === 'part' ? 'Challan part received' : 'Challan not received', what: ERP.num(ERP.dcLeft(d)) + ' not yet received', proj: d.to, since: d.date, days: Math.max(0, ERP.days(d.date, ERP.TODAY)), go: ['challan', { id: d.id }] }); });
    docs.forEach(function (x) { x.band = band(x.days); });
    var types = ['Waiting for approval', 'Order not fully received', 'Challan not signed'];
    return { docs: docs.sort(function (a, b) { return b.days - a.days; }), types: types, groups: AN.BANDS.map(function (b, i) { return { label: b, values: types.map(function (t) { return docs.filter(function (x) { return x.type === t && x.band === i; }).length; }) }; }) };
  };

  /* ---- used at site but not yet billed, at work-order rates */
  AN.wip = function (S, sc) {
    var out = [];
    sc.forEach(function (p) { (S.wo[p] || []).forEach(function (w) { var x = S.siteStock[p] && S.siteStock[p][w.item]; if (!x) return; var billed = ERP.billedQty(S, p, w.item, ['raised']), inBill = ERP.billedQty(S, p, w.item, ['pending', 'draft']), q = x.iss - billed - inBill; if (q > 0.0005) out.push({ p: p, w: w, used: x.iss, billed: billed, inBill: inBill, q: q, val: q * w.rate }); }); });
    return out.sort(function (a, b) { return b.val - a.val; });
  };

  /* ---- where the material is: every item at the store and at every site */
  AN.stockEverywhere = function (S, uid) {
    var rows = [], last = {};
    S.moves.forEach(function (m) { var k = m.place + '|' + m.item; if (!last[k] || m.date > last[k]) last[k] = m.date; });
    if (storeSeen(S, uid)) Object.keys(I).forEach(function (it) { var q = S.store.on[it] || 0; if (q > 0) rows.push({ place: 'STORE', item: it, q: q, val: q * rate(it), last: last['STORE|' + it] || null }); });
    ERP.scope(S, uid).forEach(function (p) { Object.keys(I).forEach(function (it) { var q = ERP.siteHand(S, p, it); if (q > 0) rows.push({ place: p, item: it, q: q, val: q * rate(it), last: last[p + '|' + it] || null }); }); });
    return rows;
  };
  AN.byLocation = function (S, uid) {
    var by = {}; AN.stockEverywhere(S, uid).forEach(function (r) { var b = by[r.place] || (by[r.place] = { place: r.place, v: 0, n: 0 }); b.v += r.val; b.n++; });
    return Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return b.v - a.v; });
  };

  /* ---- buying: what has been bought, by category and supplier, and month by month */
  AN.bought = function (S) { var out = {}; Object.keys(I).forEach(function (it) { var q = S.store.on[it] || 0; Object.keys(S.projects).forEach(function (p) { var x = S.siteStock[p] && S.siteStock[p][it]; if (x) q += x.rx; }); out[it] = q; }); return out; };
  AN.categorySpend = function (S) {
    var b = AN.bought(S), by = {};
    Object.keys(b).forEach(function (it) { var c = I[it].cat || 'Accessories', x = by[c] || (by[c] = { cat: c, v: 0, items: [] }); x.v += b[it] * I[it].last; if (b[it] > 0) x.items.push(it); });
    return Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return b.v - a.v; });
  };
  AN.topSuppliers = function (S) {
    var by = {};
    S.pos.forEach(function (po) { po.rcpts.forEach(function (g) { Object.keys(g.items).forEach(function (it) { var pl = po.lines.filter(function (l) { return l.item === it; })[0]; by[po.sup] = (by[po.sup] || 0) + g.items[it] * (pl ? pl.rate : rate(it)); }); }); });
    return Object.keys(ERP.SUPPLIERS).map(function (k) { return { sup: k, v: by[k] || 0 }; }).sort(function (a, b) { return b.v - a.v; });
  };
  AN.monthlyBuying = function (S) {
    var oct = ERP.MONTHS[5][0], recvOct = 0, ordOct = 0;
    S.pos.forEach(function (po) { if (po.status === 'approved' && po.date.slice(0, 7) === oct) ordOct += ERP.poBasic(po); po.rcpts.forEach(function (g) { if (g.date.slice(0, 7) !== oct) return; Object.keys(g.items).forEach(function (it) { var pl = po.lines.filter(function (l) { return l.item === it; })[0]; recvOct += g.items[it] * (pl ? pl.rate : rate(it)); }); }); });
    // Sample data carries the year's purchases as totals; spread them over the months by the
    // cost curve. In the live system each month is summed from PO and GRN dates.
    var total = ERP.sum(AN.categorySpend(S), function (c) { return c.v; }), ws = ERP.sum(S.costCurve, function (x) { return x; }) || 1;
    var recv = S.costCurve.map(function (x) { return total * x / ws; });
    recv[5] = Math.max(recv[5], recvOct);
    var ord = recv.map(function (r, i) { return i < 5 ? (r + recv[i + 1]) / 2 : r + ordOct; });
    return ERP.MONTHS.map(function (m, i) { return { label: m[1], values: [ord[i] / 1e5, recv[i] / 1e5] }; });
  };

  /* ---- money: billed and cost month by month, and running totals */
  AN.monthlyPL = function (S, sc) {
    var ps = sc.map(function (p) { return ERP.proj(S, p); }).filter(function (p) { return p.live; });
    return ERP.MONTHS.map(function (m, i) {
      var bill = ERP.sum(S.bills.filter(function (x) { return x.status === 'raised' && x.date && x.date.slice(0, 7) === m[0] && ps.some(function (p) { return p.id === x.project; }); }), function (x) { return ERP.billValue(S, x); });
      return { label: m[1], billed: bill, cost: ERP.sum(ps, function (p) { return p.cost * S.costCurve[i]; }) };
    });
  };
  AN.expenseHeads = function (S, sc) {
    var by = {}; S.expenses.forEach(function (e) { if (sc.indexOf(e.project) < 0) return; var v = e.status === 'approved' ? e.amt : e.status === 'part' ? (e.approved || 0) : 0; if (v) by[e.cat] = (by[e.cat] || 0) + v; });
    return Object.keys(by).map(function (k) { return { cat: k, v: by[k] }; }).sort(function (a, b) { return b.v - a.v; });
  };

  /* ---------------------------------------------------------------- the extra registers */
  var placeName = function (S, p) { return p === 'STORE' ? 'Central store' : S.projects[p].name; };
  ERP.REPORTS.push(
    { id: 'stockall', area: 'Material', title: 'Stock everywhere', desc: 'What the stock is worth at every store and site you can see, and on the road, in lakh rupees: each place’s share, then every item at every place.', roles: ['MGMT', 'GM', 'STORE', 'PROC', 'PM', 'SITE'], filters: [],
      run: function (S, uid) {
        var money = ERP.sees(S, uid, 'stock'), open = ['MGMT', 'GM', 'STORE', 'PROC'].indexOf(ERP.role(S, uid)) >= 0, seeStore = storeSeen(S, uid);
        var places = ERP.stockPlaces(S, { sites: ERP.scope(S, uid) }).filter(function (pl) { return pl.kind === 'site' || seeStore; }), keys = places.map(function (pl) { return pl.key; });
        var road = ERP.roadLines(S, keys), last = {};
        S.moves.forEach(function (m) { var k = m.place + '|' + m.item; if (!last[k] || m.date > last[k]) last[k] = m.date; });
        var rows = [], byItem = {};
        Object.keys(I).forEach(function (it) {
          places.forEach(function (pl) { var q = pl.kind === 'store' ? (pl.key === 'STORE' ? S.store.on[it] || 0 : 0) : ERP.siteHand(S, pl.key, it); if (q > 0.0005) rows.push({ pl: pl, where: pl.name, item: it, q: q, val: q * rate(it), last: last[pl.key + '|' + it] || null }); });
          road.filter(function (x) { return x.item === it; }).forEach(function (x) { rows.push({ pl: { key: 'ROAD', kind: 'road' }, where: 'On the road · ' + x.dc.id + ' to ' + ERP.pname(S, x.dc.to), item: it, q: x.q, val: x.q * rate(it), last: x.dc.date }); });
        });
        rows.forEach(function (r) { byItem[r.item] = (byItem[r.item] || 0) + r.q; });
        var sumBy = function (f) { return ERP.sum(rows.filter(f), function (r) { return r.val; }); }, T = sumBy(function () { return true; }), pc = function (v) { return T > 0 ? v / T * 100 : 0; };
        var sv = sumBy(function (r) { return r.pl.kind === 'store'; }), siv = sumBy(function (r) { return r.pl.kind === 'site'; }), rv = sumBy(function (r) { return r.pl.kind === 'road'; });
        var at = places.map(function (pl) { var mine = rows.filter(function (r) { return r.pl.key === pl.key; }); return { pl: pl, v: ERP.sum(mine, function (r) { return r.val; }), n: mine.length }; });
        var siteAt = at.filter(function (x) { return x.pl.kind === 'site' && x.v > 0.5; }).sort(function (a, b) { return b.v - a.v; }), siteNone = at.filter(function (x) { return x.pl.kind === 'site' && x.v <= 0.5; });
        var dcs = {}; road.forEach(function (x) { dcs[x.dc.id] = x.dc; }); var dcl = Object.keys(dcs).map(function (k) { return dcs[k]; });
        var nm = function (xs) { return xs.length <= 2 ? xs.join(' and ') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]; };
        var share = money ? { title: 'Where the stock’s value lies', sub: 'Lakh rupees at store rates · click a place to list only its rows below', hasAny: T > 0.5,
          kinds: [{ kind: 'store', title: 'In the stores', val: M(sv), pct: pc(sv), show: seeStore }, { kind: 'site', title: 'At sites', val: M(siv), pct: pc(siv) }, { kind: 'road', title: 'On the road', val: M(rv), pct: pc(rv), show: rv > 0.5 }],
          center: [M(T), 'stock everywhere'], legendTitle: 'Value by kind of place', label: 'Stock value: in the stores ' + Math.round(pc(sv)) + '%, at sites ' + Math.round(pc(siv)) + '%, on the road ' + Math.round(pc(rv)) + '%',
          groups: (seeStore ? [{ kind: 'store', val: M(sv), pct: pc(sv), rows: at.filter(function (x) { return x.pl.kind === 'store'; }).map(function (x) { return { key: x.pl.name, name: x.pl.name, sub: x.pl.sub + (x.n ? ' · ' + x.n + (x.n === 1 ? ' item' : ' items') : ''), q: x.v, pct: pc(x.v), val: M(x.v) }; }) }] : [])
            .concat([{ kind: 'site', val: M(siv), pct: pc(siv), rows: siteAt.map(function (x) { return { key: x.pl.name, name: x.pl.name, sub: x.pl.sub + ' · ' + x.n + (x.n === 1 ? ' item' : ' items'), q: x.v, pct: pc(x.v), val: M(x.v) }; }), none: !siteAt.length ? 'Nothing at any site.' : siteNone.length ? 'Nothing at ' + nm(siteNone.map(function (x) { return x.pl.name; })) + '.' : '' }])
            .concat(rv > 0.5 ? [{ kind: 'road', val: M(rv), pct: pc(rv), rows: [{ key: 'On the road', name: 'On ' + dcl.length + (dcl.length === 1 ? ' challan' : ' challans'), sub: dcl.map(function (d) { return d.id + ' to ' + ERP.pname(S, d.to); }).join(' · '), q: rv, pct: pc(rv), val: M(rv) }] }] : []),
          total: T > 0.5 ? { label: 'Everywhere', val: M(T) } : null } : null;
        var held = at.filter(function (x) { return x.n > 0; });
        return { tiles: money ? [{ label: 'Stock value', value: M(T), sub: 'at store rates, everywhere you can see' }].concat(seeStore ? [{ label: 'In the stores', value: M(sv), sub: Math.round(pc(sv)) + '% of it' }] : [], [{ label: 'At sites', value: M(siv), sub: Math.round(pc(siv)) + '% of it · on ' + siteAt.length + (siteAt.length === 1 ? ' site' : ' sites') }, { label: 'On the road', value: rv > 0.5 ? M(rv) : '—', sub: rv > 0.5 ? Math.round(pc(rv)) + '% · on ' + dcl.length + (dcl.length === 1 ? ' challan' : ' challans') : 'nothing in transit' }])
            : [{ label: 'Item lines in hand', value: rows.filter(function (r) { return r.pl.kind !== 'road'; }).length, sub: 'at ' + held.length + (held.length === 1 ? ' place' : ' places') }, { label: 'On the road', value: rows.filter(function (r) { return r.pl.kind === 'road'; }).length, sub: 'item lines on challans not received yet' }],
          share: share,
          chart: money ? null : { title: 'Item lines in hand by place', horizontal: true, series: ['Item lines'], groups: held.map(function (x) { return { label: x.pl.name, values: [x.n] }; }) },
          cols: [col('item', 'Item', { sub: 'code' }), col('cat', 'Category'), col('where', 'Where'), col('q', 'Quantity', { al: 'r' }), col('sh', 'Share of the item', { al: 'r' }), col('val', 'Value', { al: 'r', money: 'stock' }), col('last', 'Last movement')],
          rows: rows.sort(function (a, b) { return b.val - a.val; }).map(function (r) { return { item: ERP.iname(r.item), code: r.item, cat: I[r.item].cat, where: r.where, q: ERP.q(r.q, r.item), sh: Math.round(r.q / byItem[r.item] * 100) + '%', _s_sh: r.q / byItem[r.item], val: M(r.val), last: r.last ? ERP.d(r.last) : '—', _s_val: r.val, _go: open ? ['stockItem', { item: r.item }] : null, _key: r.where + r.item }; }),
          foot: 'Store: on the shelf, including what is set aside for PRNs. Site: what reached the site less what was issued to workers. On the road: dispatched on a challan, not received yet. Values at store rates.' };
      } },
    { id: 'unordered', area: 'Procurement', title: 'PRN lines not yet ordered', desc: 'Approved PRN lines still to decide or sitting in the cart, oldest need first.', roles: ['MGMT', 'GM', 'PROC', 'PM'], filters: ['project'],
      run: function (S, uid, f) {
        var sc = ERP.scope(S, uid).filter(function (p) { return !f.project || f.project === 'ALL' || p === f.project; });
        var ls = ERP.approvedLines(S).filter(function (x) { return sc.indexOf(x.prn.project) >= 0 && x.s.toDecide + x.s.cart > 0; }).sort(function (a, b) { return a.prn.need < b.prn.need ? -1 : 1; });
        var late = ls.filter(function (x) { return x.prn.need < ERP.TODAY; });
        return { tiles: [{ label: 'Lines waiting', value: ls.length, sub: ls.filter(function (x) { return x.s.toDecide > 0; }).length + ' still to decide' }, { label: 'Value', value: M(ERP.sum(ls, function (x) { return (x.s.toDecide + x.s.cart) * I[x.l.item].last; })), sub: 'at last paid rates', money: 'purchase' }, { label: 'Already past needed-by', value: late.length, tone: late.length ? 'stopped' : '' }],
          cols: [col('prn', 'PRN', { kind: 'code', sub: 'proj' }), col('item', 'Item'), col('need', 'Needed by'), col('td', 'To decide', { al: 'r' }), col('ct', 'In the cart', { al: 'r' }), col('val', 'Value', { al: 'r', money: 'purchase' })],
          rows: ls.map(function (x) { var q = x.s.toDecide + x.s.cart; return { prn: x.prn.id, proj: ERP.pname(S, x.prn.project), item: ERP.iname(x.l.item), need: ERP.d(x.prn.need), needTone: x.prn.need < ERP.TODAY ? 'bad' : '', td: x.s.toDecide ? ERP.q(x.s.toDecide, x.l.item) : '—', ct: x.s.cart ? ERP.q(x.s.cart, x.l.item) : '—', val: M(q * I[x.l.item].last), _go: ['prn', { id: x.prn.id }], _key: x.prn.id + x.idx }; }) };
      } },
    { id: 'wip', area: 'Billing', title: 'Used at site, not billed', desc: 'Material issued to workers that is not yet in any RA bill, valued at work-order rates.', roles: ['MGMT', 'GM', 'BILL'], filters: ['project'],
      run: function (S, uid, f) {
        var sc = ERP.scope(S, uid).filter(function (p) { return !f.project || f.project === 'ALL' || p === f.project; }), ws = AN.wip(S, sc);
        return { tiles: [{ label: 'Not yet billed', value: M(ERP.sum(ws, function (w) { return w.val; })), sub: 'at work-order rates', money: 'billing' }, { label: 'Lines', value: ws.length, sub: [].concat.apply([], ws.map(function (w) { return [w.p]; })).filter(function (v, i, a) { return a.indexOf(v) === i; }).length + ' projects' }],
          chart: { title: 'Unbilled by project', unit: '₹ lakh', horizontal: true, series: ['Unbilled'], groups: sc.map(function (p) { return { label: S.projects[p].name, values: [Math.round(ERP.sum(ws.filter(function (w) { return w.p === p; }), function (w) { return w.val; }) / 1e3) / 100] }; }).filter(function (g) { return g.values[0] > 0; }) },
          cols: [col('proj', 'Project'), col('line', 'Work-order line'), col('used', 'Used', { al: 'r' }), col('billed', 'Billed', { al: 'r' }), col('inb', 'In a bill', { al: 'r' }), col('q', 'Not billed', { al: 'r' }), col('val', 'Value', { al: 'r', money: 'billing' })],
          rows: ws.map(function (w) { return { proj: ERP.pname(S, w.p), line: w.w.ln + '. ' + w.w.desc, used: ERP.q(w.used, w.w.item), billed: ERP.q(w.billed, w.w.item), inb: w.inBill ? ERP.q(w.inBill, w.w.item) : '—', q: ERP.q(w.q, w.w.item), qTone: 'warn', val: M(w.val), _go: ['billsheet', { project: w.p }], _key: w.p + w.w.ln }; }),
          foot: 'You can bill up to what has been indented. This list shows work already used at site that billing has not caught up with yet.' };
      } },
    { id: 'category', area: 'Procurement', title: 'Spend by item category', desc: 'What has been bought so far in each category of material, valued at the last price paid.', roles: ['MGMT', 'GM', 'PROC'], filters: [],
      run: function (S) {
        var cs = AN.categorySpend(S), tot = ERP.sum(cs, function (c) { return c.v; });
        return { tiles: [{ label: 'Bought so far', value: M(tot), sub: 'all projects and the store', money: 'purchase' }, { label: 'Biggest category', value: cs[0] ? cs[0].cat : '—', sub: cs[0] ? ERP.pct(cs[0].v, tot) + '% of spend' : '' }],
          chart: { title: 'Spend by category', unit: '₹ lakh', horizontal: true, series: ['Spend'], groups: cs.map(function (c) { return { label: c.cat, values: [Math.round(c.v / 1e3) / 100] }; }) },
          cols: [col('cat', 'Category', { sub: 'items' }), col('n', 'Items', { al: 'r' }), col('v', 'Spend', { al: 'r', money: 'purchase' }), col('share', 'Share', { kind: 'bar' })],
          rows: cs.map(function (c) { return { cat: c.cat, items: c.items.map(function (it) { return ERP.iname(it); }).join(', '), n: c.items.length, v: M(c.v), share: [ERP.pct(c.v, tot), ERP.pct(c.v, tot) + '%'], _key: c.cat }; }) };
      } },
    { id: 'ageing', area: 'Position', title: 'Document ageing', desc: 'How long each open document has waited where it is now: approvals, orders and challans.', roles: ['MGMT', 'GM'], filters: [],
      run: function (S, uid) {
        var a = AN.ageing(S, ERP.scope(S, uid)), old = a.docs.filter(function (x) { return x.band === 3; });
        return { tiles: [{ label: 'Open documents', value: a.docs.length }, { label: 'Waiting over 30 days', value: old.length, tone: old.length ? 'stopped' : '' }, { label: 'Oldest', value: a.docs[0] ? ERP.dW(a.docs[0].days) : '—', sub: a.docs[0] ? a.docs[0].id : '' }],
          chart: { title: 'Open documents by age', unit: 'documents', series: a.types, groups: a.groups },
          cols: [col('id', 'Document', { kind: 'code', sub: 'what' }), col('type', 'Waiting as', { kind: 'tag' }), col('proj', 'Where'), col('since', 'Since'), col('age', 'Waiting', { al: 'r' }), col('band', 'Age band')],
          rows: a.docs.map(function (x) { return { id: x.id, what: x.what, type: [x.type, x.band === 3 ? 'stopped' : x.band === 2 ? 'attention' : 'info'], proj: ERP.pname(S, x.proj || 'STORE'), since: x.since ? ERP.d(x.since) : '—', age: ERP.dW(x.days), ageTone: x.band >= 2 ? 'bad' : '', band: AN.BANDS[x.band], _s_age: x.days, _go: x.go, _key: x.id }; }) };
      } },
    { id: 'stuck', area: 'Position', title: 'Where value is stuck', desc: 'Every stage where material or money is sitting still, with its value and who can move it.', roles: ['MGMT', 'GM'], filters: [],
      run: function (S, uid) {
        var rs = AN.stuck(S, ERP.scope(S, uid));
        return { tiles: [{ label: 'Queues', value: rs.length }, { label: 'Value sitting still', value: M(ERP.sum(rs.filter(function (r) { return r.owner !== 'Approvers'; }), function (r) { return r.v; })), sub: 'excluding papers waiting for a signature', money: 'cost' }],
          cols: [col('stage', 'Stage', { sub: 'by' }), col('n', 'Documents', { al: 'r' }), col('v', 'Value', { al: 'r', money: 'cost' }), col('owner', 'Who moves it')],
          rows: rs.map(function (r, i) { return { stage: r.stage, by: r.by, n: r.n, v: M(r.v), owner: r.owner, _s_v: r.v, _go: r.go, _key: i }; }),
          foot: 'Material is valued at store rates; unbilled work at work-order rates.' };
      } }
  );

  ERP.REPORTS.push(
    { id: 'overest', area: 'Material', title: 'Lines past the estimate', desc: 'Every BOQ item indented past its estimate, and whether it is still inside the allowance.', roles: ['MGMT', 'GM', 'PLAN', 'PM'], filters: ['project'],
      run: function (S, uid, f) {
        var rows = [];
        ERP.scope(S, uid).filter(function (p) { return (!f.project || f.project === 'ALL' || p === f.project) && S.boqs[p].status === 'approved'; }).forEach(function (p) {
          var b = S.boqs[p];
          ERP.boqComps(S, p).forEach(function (c) { if (c.ra || c.ind <= c.est + 0.0005) return; rows.push({ proj: S.projects[p].name, line: c.ln + c.sub + ' · ' + c.w.desc, item: ERP.iname(c.item), est: ERP.q(c.est, c.item), ind: ERP.q(c.ind, c.item), past: '+' + ERP.q(c.ind - c.est, c.item), pct: '+' + c.overPct + '%', st: c.over ? ['Past the limit · amend', 'stopped'] : ['Inside the allowance', 'attention'], pol: ERP.policyText(b), _s_pct: c.overPct, _go: ['boq', { project: p }], _key: p + c.ln + c.sub }); });
        });
        var hard = rows.filter(function (r) { return r.st[1] === 'stopped'; }).length;
        return { tiles: [{ label: 'Items past the estimate', value: rows.length }, { label: 'Past the limit', value: hard, sub: 'Planning must amend these', tone: hard ? 'stopped' : '' }],
          cols: [col('proj', 'Project'), col('line', 'BOQ line', { sub: 'item' }), col('est', 'Estimate', { al: 'r' }), col('ind', 'Indented', { al: 'r' }), col('past', 'Past by', { al: 'r' }), col('pct', '%', { al: 'r' }), col('st', 'State', { kind: 'tag' }), col('pol', 'Rule')],
          rows: rows.sort(function (a, b) { return b._s_pct - a._s_pct; }), foot: 'Compared on quantities only — the BOQ carries estimated quantities, not estimated rates.' };
      } },
    { id: 'woreg', area: 'Position', title: 'Work order register', desc: 'Every work-order line on every site: contract quantity, amendments, rates, and what has been indented and billed.', roles: ['MGMT', 'GM', 'PLAN', 'BILL'], filters: ['project'],
      run: function (S, uid, f) {
        var rows = [], val = 0;
        ERP.scope(S, uid).filter(function (p) { return !f.project || f.project === 'ALL' || p === f.project; }).forEach(function (p) {
          var bl = ERP.boqLines(S, p);
          S.wo[p].forEach(function (w) { var l = bl.filter(function (x) { return x.ln === w.ln; })[0] || {}, am = ERP.amendSum(S, p, w.ln); val += w.qty * w.rate; rows.push({ proj: S.projects[p].name, wo: S.projects[p].wo + ' · line ' + w.ln, d: w.desc, q: w.qty ? w.qty.toLocaleString('en-IN') + ' ' + w.unit : 'RA', am: am ? (am > 0 ? '+' : '') + am.toLocaleString('en-IN') : '—', sr: M(w.srate), ir: M(w.irate), amt: w.qty ? M(w.qty * w.rate) : 'RA', ind: l.ind ? (Math.round(l.ind * 1000) / 1000).toLocaleString('en-IN') + ' ' + w.unit : '—', bil: l.billed ? l.billed.toLocaleString('en-IN') + ' ' + w.unit : '—', _go: ['site', { id: p }], _key: p + w.ln }); });
        });
        return { tiles: [{ label: 'Work-order lines', value: rows.length }, { label: 'Contract value', value: M(val), money: 'contract' }],
          cols: [col('proj', 'Project', { sub: 'wo' }), col('d', 'Description'), col('q', 'Contract qty', { al: 'r' }), col('am', 'Amended', { al: 'r' }), col('sr', 'Supply rate', { al: 'r', money: 'contract' }), col('ir', 'Installation rate', { al: 'r', money: 'contract' }), col('amt', 'Amount', { al: 'r', money: 'contract' }), col('ind', 'Indented', { al: 'r' }), col('bil', 'Billed', { al: 'r' })],
          rows: rows };
      } }
  );

  /* v22's report families. Reports that need estimated rates are left out on purpose:
     the BOQ carries estimated quantities, not estimated rates. */
  ERP.REPORT_AREAS = ['Position', 'Cost and margin', 'Procurement', 'Material', 'Billing'];
  var AREA = { portfolio: 'Position', issues: 'Position', approvals: 'Position', ageing: 'Position', stuck: 'Position',
    pl: 'Cost and margin', expense: 'Cost and margin', expenses: 'Cost and margin',
    unordered: 'Procurement', purchase: 'Procurement', pending: 'Procurement', supplier: 'Procurement', spend: 'Procurement', category: 'Procurement', cmp: 'Procurement', grn: 'Procurement',
    stockall: 'Material', overest: 'Material', woreg: 'Position', stock: 'Material', sitestock: 'Material', movement: 'Material', reconcile: 'Material', consumption: 'Material', boq: 'Material', prn: 'Material', challans: 'Material',
    bills: 'Billing', billable: 'Billing', wip: 'Billing' };
  ERP.REPORTS.forEach(function (r) { if (AREA[r.id]) r.area = AREA[r.id]; });
  /* Planning sees only its own reports: the BOQs, the lines past the estimate, and the work orders */
  var PLAN_REPORTS = ['boq', 'overest', 'woreg'];
  ERP.REPORTS.forEach(function (r) { if (PLAN_REPORTS.indexOf(r.id) < 0) r.roles = r.roles.filter(function (x) { return x !== 'PLAN'; }); else if (r.roles.indexOf('PLAN') < 0) r.roles.push('PLAN'); });
})(typeof window !== 'undefined' ? window : globalThis);
