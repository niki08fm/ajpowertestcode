/* AJ Power ERP prototype — the site and site-store reports.
   Built the way stock software keeps its books: a stock summary for any period (opening, in, out,
   closing), an item ledger behind every line of it, a register of every receipt and of everything still
   coming, PRN reports by document and by item, consumption, and an audit of each person material was
   issued to. All of it is worked out from the documents; quantities only, no money. */
(function (G) {
  var ERP = G.ERP, I = ERP.ITEMS, num = function (n) { return ERP.num(n); };
  var col = function (k, label, o) { return Object.assign({ k: k, label: label, al: '', money: null, kind: 'text' }, o || {}); };
  var unit = function (it) { return I[it] ? I[it].unit : ''; };
  var inRange = ERP.inRange = function (iso, f) {
    if (!iso) return false; f = f || {};
    if (f.from && iso < f.from) return false; if (f.to && iso > f.to) return false;
    if (f.period && f.period !== 'all' && ERP.days(iso, ERP.TODAY) > Number(f.period)) return false;
    return true;
  };
  var sites = function (S, uid, f) { var sc = ERP.scope(S, uid).filter(function (p) { return S.siteStock[p]; }); return f.project && f.project !== 'ALL' ? sc.filter(function (p) { return p === f.project; }) : sc; };
  var many = function (S, uid, f) { return sites(S, uid, f).length > 1; };
  var itemOk = function (f, it) { return !f.item || f.item === 'ALL' || f.item === it; };
  var kindOk = function (f, k) { return !f.kind || f.kind === 'ALL' || f.kind === k; };
  var span = function (f) { return f.from || f.to ? (f.from ? ERP.d(f.from, true) : 'the start') + ' to ' + (f.to ? ERP.d(f.to, true) : 'today') : 'everything on record'; };
  var items = function (S, uid) { var o = {}; ERP.scope(S, uid).forEach(function (p) { Object.keys(S.siteStock[p] || {}).forEach(function (it) { if (S.siteStock[p][it].rx || S.siteStock[p][it].iss) o[it] = 1; }); }); return Object.keys(o).sort(function (a, b) { return ERP.iname(a) < ERP.iname(b) ? -1 : 1; }).map(function (it) { return [it, ERP.iname(it)]; }); };
  var people = function (S, uid) { var sc = ERP.scope(S, uid), o = {}; (S.issues || []).forEach(function (d) { if (sc.indexOf(d.project) >= 0) o[d.person] = 1; }); return Object.keys(o).sort(); };
  var WHAT = { in: ['Received', 'done'], issue: ['Issued', 'info'], return: ['Taken back', 'neutral'], out: ['Sent to a site', 'attention'] };
  var gof = function (doc) { return /^DC\//.test(doc) ? ['challan', { id: doc }] : null; };

  var find = function (id) { return ERP.REPORTS.filter(function (r) { return r.id === id; })[0]; };
  var drop = function (id) { ERP.REPORTS = ERP.REPORTS.filter(function (r) { return r.id !== id; }); };
  ['sitestock', 'consumption'].forEach(drop);

  ERP.REPORTS.push(
    /* ------------------------------------------------------------ PRNs */
    { id: 'prnpending', area: 'PRNs', title: 'Pending PRNs', desc: 'Everything still to come on the PRNs: overall by item, or PRN by PRN — asked, received, pending, and where it is now.', roles: ['MGMT', 'GM', 'PM', 'SITE', 'STORE', 'PROC'], filters: ['project', 'kind', 'dates', 'item'], options: { item: items },
      kinds: [['ALL', 'Overall pending, by item'], ['line', 'PRN by PRN']],
      run: function (S, uid, f) {
        var ps = sites(S, uid, f), rows = [], prns = {}, late = 0, agg = {};
        S.prns.filter(function (r) { return ps.indexOf(r.project) >= 0 && (r.status === 'approved' || r.status === 'pending') && inRange(r.raised, f); }).forEach(function (r) {
          ERP.prnLeft(r).forEach(function (x) {
            if (x.left < 0.0005 || !itemOk(f, x.item)) return;
            var s = x.s, where = r.status === 'pending' ? ['Waiting for approval', 'neutral'] : s.onWay > 0.0005 ? ['On the road', 'info'] : s.aside > 0.0005 ? ['Set aside at the store', 'info'] : s.ord > 0.0005 ? ['Ordered', 'info'] : s.cart > 0.0005 ? ['Being bought', 'attention'] : s.xfer > 0.0005 ? ['Asked of another site', 'info'] : ['Waiting for Procurement', 'attention'];
            var isLate = r.need < ERP.TODAY; prns[r.id] = 1; if (isLate) late++;
            var ak = r.project + '|' + x.item, a = agg[ak] = agg[ak] || { p: r.project, it: x.item, q: 0, got: 0, left: 0, road: 0, prns: {}, need: r.need, late: 0 };
            a.q += x.qty; a.got += x.got; a.left += x.left; a.road += r.status === 'approved' ? Math.min(x.left, s.onWay) : 0; a.prns[r.id] = 1; if (r.need < a.need) a.need = r.need; if (isLate) a.late++;
            rows.push({ prn: r.id, raised: 'raised ' + ERP.d(r.raised), proj: ERP.pname(S, r.project), item: ERP.iname(x.item), code: x.item, u: unit(x.item), asked: num(x.qty), got: x.got ? num(x.got) : '—', left: num(x.left), leftTone: 'warn', pct: [ERP.pct(x.got, x.qty), ERP.pct(x.got, x.qty) + '%'], where: where, need: ERP.d(r.need), _s_need: r.need, needTone: isLate ? 'bad' : '', _go: ['prn', { id: r.id }] });
          });
        });
        rows.sort(function (a, b) { return a._s_need < b._s_need ? -1 : 1; });
        var tiles = [{ label: 'PRNs with something pending', value: Object.keys(prns).length }, { label: 'Items pending', value: Object.keys(agg).length }, { label: 'PRN lines past needed-by', value: late, tone: late ? 'stopped' : '' }];
        if (!f.kind || f.kind === 'ALL') {
          var ov = Object.keys(agg).map(function (k) { var a = agg[k], wait = Math.max(0, a.left - a.road), ids = Object.keys(a.prns); return { proj: ERP.pname(S, a.p), item: ERP.iname(a.it), code: a.it, u: unit(a.it), q: num(a.q), got: a.got ? num(a.got) : '—', left: num(a.left), leftTone: 'warn', road: a.road > 0.0005 ? num(a.road) : '—', wait: wait > 0.0005 ? num(wait) : '—', prns: ids.length + (ids.length === 1 ? ' PRN · ' : ' PRNs · ') + ids.slice(0, 3).join(', ') + (ids.length > 3 ? ' …' : ''), need: ERP.d(a.need) + (a.late ? ' · ' + a.late + ' late' : ''), _s_need: a.need, needTone: a.late ? 'bad' : '', _go: ['report', { id: 'prnpending', f: { project: a.p, item: a.it, kind: 'line', from: f.from || '', to: f.to || '' } }], _key: k }; })
            .sort(function (a, b) { return a._s_need < b._s_need ? -1 : 1; });
          tiles[1].tone = ov.length ? 'attention' : 'done';
          return { tiles: tiles, chart: ov.length ? { title: 'How much of each item has come', unit: '% of what was asked, received at site', horizontal: true, max: 100, series: ['Received'], groups: Object.keys(agg).map(function (k) { var a = agg[k]; return { label: ERP.iname(a.it), values: [ERP.pct(a.got, a.q)] }; }) } : null,
            cols: (many(S, uid, f) ? [col('proj', 'Site')] : []).concat([col('item', 'Item', { sub: 'code' }), col('u', 'Unit'), col('q', 'Asked', { al: 'r' }), col('got', 'Received', { al: 'r' }), col('left', 'Pending', { al: 'r' }), col('road', 'On the road', { al: 'r' }), col('wait', 'Not yet sent', { al: 'r' }), col('prns', 'On PRNs'), col('need', 'Earliest needed by')]),
            rows: ov, foot: 'Overall: every PRN raised ' + span(f) + ' that is approved or waiting for approval, added up item by item. Click an item for the PRNs behind it.' };
        }
        return { tiles: tiles,
          cols: [col('prn', 'PRN', { kind: 'code', sub: 'raised' })].concat(many(S, uid, f) ? [col('proj', 'Site')] : []).concat([col('item', 'Item', { sub: 'code' }), col('u', 'Unit'), col('asked', 'Asked', { al: 'r' }), col('got', 'Received', { al: 'r' }), col('left', 'Pending', { al: 'r' }), col('pct', 'Received', { kind: 'bar' }), col('where', 'Where it is', { kind: 'tag' }), col('need', 'Needed by')]),
          rows: rows, foot: 'Raised ' + span(f) + '. Soonest needed first. Click a row for the PRN.' };
      } },
    { id: 'prnitems', area: 'PRNs', title: 'PRN summary by item', desc: 'For the period you pick: how much of each item was asked for across all PRNs, how much came, and what is still pending.', roles: ['MGMT', 'GM', 'PM', 'SITE', 'STORE', 'PROC'], filters: ['project', 'dates'],
      run: function (S, uid, f) {
        var ps = sites(S, uid, f), by = {};
        S.prns.filter(function (r) { return ps.indexOf(r.project) >= 0 && (r.status === 'approved' || r.status === 'pending') && inRange(r.raised, f); }).forEach(function (r) {
          ERP.prnLeft(r).forEach(function (x) { var k = (many(S, uid, f) ? r.project : '') + '|' + x.item, o = by[k] = by[k] || { p: r.project, it: x.item, n: {}, q: 0, got: 0, left: 0 }; o.n[r.id] = 1; o.q += x.qty; o.got += x.got; o.left += x.left; });
        });
        var rows = Object.keys(by).map(function (k) { var o = by[k]; return { proj: ERP.pname(S, o.p), item: ERP.iname(o.it), code: o.it, u: unit(o.it), n: Object.keys(o.n).length, q: num(o.q), got: num(o.got), left: o.left > 0.0005 ? num(o.left) : '—', leftTone: o.left > 0.0005 ? 'warn' : '', pct: [ERP.pct(o.got, o.q), ERP.pct(o.got, o.q) + '%'], _s_pct: ERP.pct(o.got, o.q), _go: ['report', { id: 'prnpending', f: { project: many(S, uid, f) ? o.p : f.project || 'ALL', item: o.it, from: f.from || '', to: f.to || '' } }], _key: k }; })
          .sort(function (a, b) { return a._s_pct - b._s_pct; });
        return { tiles: [{ label: 'Items asked for', value: rows.length }, { label: 'Fully received', value: rows.filter(function (r) { return r._s_pct >= 100; }).length, tone: 'done' }, { label: 'Still pending', value: rows.filter(function (r) { return r._s_pct < 100; }).length, tone: 'attention' }],
          cols: (many(S, uid, f) ? [col('proj', 'Site')] : []).concat([col('item', 'Item', { sub: 'code' }), col('u', 'Unit'), col('n', 'PRNs', { al: 'r' }), col('q', 'Asked', { al: 'r' }), col('got', 'Received', { al: 'r' }), col('left', 'Pending', { al: 'r' }), col('pct', 'Received', { kind: 'bar' })]),
          rows: rows, foot: 'PRNs raised ' + span(f) + ', approved or waiting for approval. Click an item for the PRNs still pending on it.' };
      } },

    /* ------------------------------------------------------------ deliveries */
    { id: 'receipts', area: 'Deliveries', title: 'Received at site', desc: 'Everything the site received: challans from the store or another site, each with the site’s acknowledgement slip, and orders delivered straight to site, each with its GRN. Dates, PRNs and who signed.', roles: ['MGMT', 'GM', 'PM', 'SITE', 'KEEPER'], filters: ['project', 'dates', 'kind', 'item'], options: { item: items },
      kinds: [['ALL', 'Challans and direct POs'], ['DC', 'Delivery challans only'], ['PO', 'Direct POs only']],
      run: function (S, uid, f) {
        var rs = ERP.siteReceipts(S, sites(S, uid, f)).filter(function (g) { return inRange(g.date, f) && kindOk(f, g.kind) && (!f.item || f.item === 'ALL' || g.lines.some(function (l) { return l.item === f.item; })); });
        var what = function (g) { var ls = g.lines.filter(function (l) { return itemOk(f, l.item); }); return ls.slice(0, 2).map(function (l) { return ERP.q(l.qty, l.item) + ' ' + ERP.iname(l.item); }).join(', ') + (ls.length > 2 ? ' + ' + (ls.length - 2) + ' more' : ''); };
        var mon = {}, MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']; rs.forEach(function (g) { var k = g.date.slice(0, 7); mon[k] = mon[k] || [0, 0]; mon[k][g.kind === 'DC' ? 0 : 1]++; });
        return { tiles: [{ label: 'Receipts', value: rs.length }, { label: 'Challans acknowledged', value: rs.filter(function (g) { return g.kind === 'DC'; }).length, tone: 'info' }, { label: 'GRNs · straight from suppliers', value: rs.filter(function (g) { return g.kind === 'PO'; }).length, tone: 'attention' }],
          chart: rs.length ? { title: 'Receipts by month', unit: 'receipts', series: ['Delivery challans', 'Direct POs'], groups: Object.keys(mon).sort().map(function (k) { return { label: MN[Number(k.slice(5, 7)) - 1], values: mon[k] }; }) } : null,
          cols: [col('date', 'Received on'), col('doc', 'Ack slip / GRN', { kind: 'code', sub: 'ref' }), col('type', 'Type', { kind: 'tag' })].concat(many(S, uid, f) ? [col('proj', 'Site')] : []).concat([col('from', 'From'), col('prn', 'For PRN'), col('what', 'What came'), col('by', 'Signed by'), col('note', 'Note'), col('x', '', { render: function (r) { return G.UI.html`<${G.SCR.GrnPapers} g=${r._g} />`; } })]),
          rows: rs.map(function (g) { return { _g: g, date: ERP.d(g.date), _s_date: g.date, doc: g.kind === 'DC' ? g.doc + '-A' + (Number(g.key.split('#')[1]) + 1) : g.doc, ref: g.kind === 'DC' ? 'challan ' + g.doc + (g.vehicle ? ' · ' + g.vehicle : '') : 'against ' + g.ref, type: g.kind === 'DC' ? ['Challan acknowledged', 'info'] : ['GRN · direct PO', 'attention'], proj: ERP.pname(S, g.place), from: g.from, prn: g.prns.join(', ') || '—', what: what(g), by: ERP.uname(S, g.by), note: g.note || '—', _go: g.go, _key: g.key }; }),
          foot: 'Received ' + span(f) + '. Newest first. Click a row for the challan or the order.' };
      } },
    { id: 'incoming', area: 'Deliveries', title: 'Still to receive', desc: 'Challans dispatched to the site and direct orders not yet received in full, oldest first.', roles: ['MGMT', 'GM', 'PM', 'SITE', 'KEEPER', 'STORE'], filters: ['project', 'kind'],
      kinds: [['ALL', 'Challans and direct POs'], ['DC', 'Delivery challans only'], ['PO', 'Direct POs only']],
      run: function (S, uid, f) {
        var rs = ERP.siteIncoming(S, sites(S, uid, f)).filter(function (x) { return kindOk(f, x.kind); });
        return { tiles: [{ label: 'To receive', value: rs.length }, { label: 'Late', value: rs.filter(function (x) { return x.late; }).length, tone: rs.some(function (x) { return x.late; }) ? 'stopped' : '' }],
          cols: [col('doc', 'Document', { kind: 'code' }), col('type', 'Type', { kind: 'tag' })].concat(many(S, uid, f) ? [col('proj', 'Site')] : []).concat([col('from', 'From'), col('prn', 'For PRN'), col('when', 'Dispatched / expected'), col('so', 'Received so far', { kind: 'bar' }), col('what', 'Still to come'), col('x', '', { render: function (r) { return r._dc ? G.UI.html`<${G.SCR.DcPapers} id=${r._dc} />` : null; } })]),
          rows: rs.map(function (x) { return { _dc: x.kind === 'DC' ? x.doc : null, doc: x.doc, type: x.kind === 'DC' ? ['Delivery challan', 'info'] : ['Direct PO', 'attention'], proj: ERP.pname(S, x.place), from: x.from, prn: x.prns.join(', ') || '—', when: (x.kind === 'DC' ? 'Dispatched ' : 'Expected ') + ERP.d(x.date) + (x.late ? ' · ' + x.late + ' days late' : ''), _s_when: x.date, whenTone: x.late ? 'bad' : '', so: [ERP.pct(x.got, x.sent), ERP.pct(x.got, x.sent) + '%'], what: x.lines.map(function (l) { return ERP.q(l.qty, l.item) + ' ' + ERP.iname(l.item); }).join(', '), _go: x.go, _key: x.key }; }) };
      } },

    /* ------------------------------------------------------------ stock */
    { id: 'stocksum', area: 'Stock', title: 'Stock summary', desc: 'Item by item for any period: opening, received, issued, taken back, sent to other sites and closing — with the last in and last out dates.', roles: ['MGMT', 'GM', 'PM', 'SITE', 'KEEPER'], filters: ['project', 'dates', 'item'], options: { item: items },
      run: function (S, uid, f) {
        var ps = sites(S, uid, f), rows = [], m = many(S, uid, f);
        ps.forEach(function (p) {
          var by = {};
          S.moves.forEach(function (mv) {
            if (mv.place !== p || !itemOk(f, mv.item) || (f.to && mv.date > f.to)) return;
            var o = by[mv.item] = by[mv.item] || { open: 0, in: 0, issue: 0, return: 0, out: 0, lin: null, lout: null };
            var sg = mv.dir === 'in' || mv.dir === 'return' ? 1 : -1;
            if (f.from && mv.date < f.from) o.open += sg * mv.qty; else o[mv.dir] += mv.qty;
            if (mv.dir === 'in') o.lin = mv.date; if (mv.dir === 'issue' || mv.dir === 'out') o.lout = mv.date;
          });
          Object.keys(by).forEach(function (it) { var o = by[it], close = o.open + o.in - o.issue + o.return - o.out;
            if (Math.abs(close) < 0.0005 && !o.in && !o.issue && !o.return && !o.out) return;
            var z = function (v) { return v > 0.0005 ? num(v) : '—'; };
            rows.push({ proj: ERP.pname(S, p), item: ERP.iname(it), code: it, u: unit(it), open: z(o.open), in: z(o.in), iss: z(o.issue), ret: z(o.return), out: z(o.out), close: num(close), closeTone: close < 0.0005 ? 'bad' : '', _s_close: close, lin: o.lin ? ERP.d(o.lin) : '—', _s_lin: o.lin || '', lout: o.lout ? ERP.d(o.lout) : '—', _s_lout: o.lout || '', _go: ['report', { id: 'ledger', f: { project: p, item: it, from: f.from || '', to: f.to || '' } }], _key: p + it });
          });
        });
        rows.sort(function (a, b) { return a.proj === b.proj ? (a.item < b.item ? -1 : 1) : a.proj < b.proj ? -1 : 1; });
        return { tiles: [{ label: 'Items', value: rows.length }, { label: 'In stock at the end', value: rows.filter(function (r) { return r._s_close > 0.0005; }).length }, { label: 'Nothing left', value: rows.filter(function (r) { return r._s_close <= 0.0005; }).length, tone: rows.some(function (r) { return r._s_close <= 0.0005; }) ? 'attention' : '' }],
          cols: (m ? [col('proj', 'Site')] : []).concat([col('item', 'Item', { sub: 'code' }), col('u', 'Unit'), col('open', 'Opening', { al: 'r' }), col('in', 'Received', { al: 'r' }), col('iss', 'Issued', { al: 'r' }), col('ret', 'Taken back', { al: 'r' }), col('out', 'Sent to sites', { al: 'r' }), col('close', 'Closing', { al: 'r' }), col('lin', 'Last in'), col('lout', 'Last out')]),
          rows: rows, foot: 'Period: ' + span(f) + '. Opening + received − issued + taken back − sent = closing. Click an item for its dated history.' };
      } },
    { id: 'ledger', area: 'Stock', title: 'Item history', desc: 'The stock ledger: every movement of an item, dated, with the document, who did it and the running balance.', roles: ['MGMT', 'GM', 'PM', 'SITE', 'KEEPER'], filters: ['project', 'item', 'dates', 'kind'], options: { item: items },
      kinds: [['ALL', 'Every movement'], ['in', 'Received'], ['issue', 'Issued'], ['return', 'Taken back'], ['out', 'Sent to a site']],
      run: function (S, uid, f) {
        var ps = sites(S, uid, f), one = f.item && f.item !== 'ALL' && ps.length === 1, bal = 0, rows = [], open = 0, tin = 0, tout = 0;
        S.moves.forEach(function (mv) {
          if (ps.indexOf(mv.place) < 0 || !itemOk(f, mv.item)) return;
          var sg = mv.dir === 'in' || mv.dir === 'return' ? 1 : -1;
          if (f.to && mv.date > f.to) return;
          if (f.from && mv.date < f.from) { bal += sg * mv.qty; open = bal; return; }
          bal += sg * mv.qty;
          if (!kindOk(f, mv.dir)) return;
          if (sg > 0) tin += mv.qty; else tout += mv.qty;
          rows.push({ date: ERP.d(mv.date, true), _s_date: mv.date, doc: mv.doc, proj: ERP.pname(S, mv.place), item: ERP.iname(mv.item), u: unit(mv.item), w: WHAT[mv.dir], note: mv.note || '—', in: sg > 0 ? num(mv.qty) : '', out: sg < 0 ? num(mv.qty) : '', bal: one ? num(bal) : '', by: mv.by ? ERP.uname(S, mv.by) : '—', _go: gof(mv.doc), _key: rows.length });
        });
        return { tiles: one ? [{ label: 'Opening', value: ERP.q(open, f.item) }, { label: 'In', value: ERP.q(tin, f.item), tone: 'done' }, { label: 'Out', value: ERP.q(tout, f.item) }, { label: 'Closing', value: ERP.q(bal, f.item) }] : [{ label: 'Movements', value: rows.length }],
          cols: [col('date', 'Date'), col('doc', 'Document', { kind: 'code' })].concat(many(S, uid, f) ? [col('proj', 'Site')] : []).concat(f.item && f.item !== 'ALL' ? [] : [col('item', 'Item')]).concat([col('w', 'What', { kind: 'tag' }), col('note', 'From / to'), col('in', 'In', { al: 'r' }), col('out', 'Out', { al: 'r' })]).concat(one ? [col('bal', 'Balance', { al: 'r' })] : []).concat([col('by', 'By')]),
          rows: rows, foot: one ? 'Oldest first. The balance runs from the opening of the period.' : 'Pick one item and one site to see the running balance.' };
      } },
    { id: 'stocknow', area: 'Stock', title: 'Current stock', desc: 'What each site store holds today: in stock, on the road to it, and when each item last came in and went out.', roles: ['MGMT', 'GM', 'PM', 'SITE', 'KEEPER', 'STORE', 'PROC'], filters: ['project', 'item'], options: { item: items },
      run: function (S, uid, f) {
        var rows = [];
        sites(S, uid, f).forEach(function (p) {
          var road = {}; ERP.siteIncoming(S, [p]).forEach(function (x) { if (x.kind === 'DC') x.lines.forEach(function (l) { road[l.item] = (road[l.item] || 0) + l.qty; }); });
          var its = {}; Object.keys(S.siteStock[p]).forEach(function (it) { its[it] = 1; }); Object.keys(road).forEach(function (it) { its[it] = 1; });
          Object.keys(its).forEach(function (it) {
            if (!itemOk(f, it)) return; var h = ERP.siteHand(S, p, it); if (h < 0.0005 && !road[it]) return;
            var mv = S.moves.filter(function (m) { return m.place === p && m.item === it; }), li = mv.filter(function (m) { return m.dir === 'in'; }).pop(), lo = mv.filter(function (m) { return m.dir === 'issue' || m.dir === 'out'; }).pop();
            rows.push({ proj: ERP.pname(S, p), item: ERP.iname(it), code: it, u: unit(it), h: num(h), _s_h: h, road: road[it] ? num(road[it]) : '—', li: li ? ERP.d(li.date) : '—', _s_li: li ? li.date : '', lo: lo ? ERP.d(lo.date) : '—', _s_lo: lo ? lo.date : '', _go: ['report', { id: 'ledger', f: { project: p, item: it } }], _key: p + it });
          });
        });
        rows.sort(function (a, b) { return a.item < b.item ? -1 : 1; });
        return { tiles: [{ label: 'Items in stock', value: rows.filter(function (r) { return r._s_h > 0.0005; }).length }, { label: 'Items on the road', value: rows.filter(function (r) { return r.road !== '—'; }).length }],
          cols: (many(S, uid, f) ? [col('proj', 'Site')] : []).concat([col('item', 'Item', { sub: 'code' }), col('u', 'Unit'), col('h', 'In stock', { al: 'r' }), col('road', 'On the road', { al: 'r' }), col('li', 'Last in'), col('lo', 'Last out')]),
          rows: rows, foot: 'As of today. Click an item for its history.' };
      } },
    { id: 'consumption', area: 'Stock', title: 'Consumption', desc: 'For the period you pick: what was issued to the people working, what they brought back, and what was used — item by item.', roles: ['MGMT', 'GM', 'PM', 'SITE', 'KEEPER'], filters: ['project', 'dates', 'item'], options: { item: items },
      run: function (S, uid, f) {
        var ps = sites(S, uid, f), by = {}, m = many(S, uid, f);
        (S.issues || []).forEach(function (d) { if (ps.indexOf(d.project) < 0 || !inRange(d.date, f)) return; d.lines.forEach(function (l) { if (!itemOk(f, l.item)) return; var k = d.project + '|' + l.item, o = by[k] = by[k] || { p: d.project, it: l.item, iss: 0, ret: 0, rx: 0, slips: {} }; o[d.kind === 'issue' ? 'iss' : 'ret'] += l.qty; o.slips[d.id] = 1; }); });
        S.moves.forEach(function (mv) { if (mv.dir !== 'in' || ps.indexOf(mv.place) < 0 || !inRange(mv.date, f) || !itemOk(f, mv.item)) return; var k = mv.place + '|' + mv.item, o = by[k] = by[k] || { p: mv.place, it: mv.item, iss: 0, ret: 0, rx: 0, slips: {} }; o.rx += mv.qty; });
        var rows = Object.keys(by).map(function (k) { var o = by[k], net = o.iss - o.ret, all = S.siteStock[o.p][o.it] || { rx: 0, iss: 0 }; return { proj: ERP.pname(S, o.p), item: ERP.iname(o.it), code: o.it, u: unit(o.it), iss: o.iss ? num(o.iss) : '—', ret: o.ret ? num(o.ret) : '—', net: num(net), _s_net: net, rx: o.rx ? num(o.rx) : '—', slips: Object.keys(o.slips).length, use: [ERP.pct(all.iss, all.rx), ERP.pct(all.iss, all.rx) + '% of all received'], _go: ['report', { id: 'ledger', f: { project: o.p, item: o.it, from: f.from || '', to: f.to || '' } }], _key: k }; })
          .sort(function (a, b) { return a.proj === b.proj ? (a.item < b.item ? -1 : 1) : a.proj < b.proj ? -1 : 1; });
        return { tiles: [{ label: 'Items used', value: rows.filter(function (r) { return r._s_net > 0.0005; }).length, tone: 'info' }, { label: 'Issue and take-back slips', value: ERP.sum(rows, function (r) { return r.slips; }) }],
          chart: rows.length ? { title: 'Used to date, as a share of what arrived', unit: '%', horizontal: true, max: 100, series: ['Used'], groups: rows.map(function (r) { return { label: (m ? r.proj + ' · ' : '') + r.item, values: [r.use[0]] }; }) } : null,
          cols: (m ? [col('proj', 'Site')] : []).concat([col('item', 'Item', { sub: 'code' }), col('u', 'Unit'), col('rx', 'Received', { al: 'r' }), col('iss', 'Issued', { al: 'r' }), col('ret', 'Taken back', { al: 'r' }), col('net', 'Used', { al: 'r' }), col('use', 'Used to date', { kind: 'bar' })]),
          rows: rows, foot: 'Period: ' + span(f) + '. Used = issued − taken back. “Used to date” is everything issued against everything received since the site started.' };
      } },
    { id: 'person', area: 'Stock', title: 'Person audit', desc: 'Pick a person: everything issued to them and brought back, what they hold now, and — for any item — the date-wise slips.', roles: ['MGMT', 'GM', 'PM', 'SITE', 'KEEPER'], filters: ['project', 'person', 'item', 'dates'], options: { person: people, item: items },
      run: function (S, uid, f) {
        var ps = sites(S, uid, f), docs = (S.issues || []).filter(function (d) { return ps.indexOf(d.project) >= 0; }), m = many(S, uid, f);
        var who = f.person || '';
        if (!who) {
          var by = {};
          docs.forEach(function (d) { var o = by[d.person] = by[d.person] || { iss: 0, ret: 0, hold: {}, items: {}, last: '', sites: {} }; o.sites[d.project] = 1; d.lines.forEach(function (l) { o.hold[l.item] = (o.hold[l.item] || 0) + (d.kind === 'issue' ? l.qty : -l.qty); o.items[l.item] = 1; }); if (!inRange(d.date, f)) return; o[d.kind === 'issue' ? 'iss' : 'ret']++; if (d.date > o.last) o.last = d.date; });
          var rows = Object.keys(by).sort().map(function (w) { var o = by[w], held = Object.keys(o.hold).filter(function (it) { return o.hold[it] > 0.0005; }).length; return { w: w, proj: Object.keys(o.sites).map(function (p) { return ERP.pname(S, p); }).join(', '), iss: o.iss, ret: o.ret || '—', items: Object.keys(o.items).length, held: held ? [held + (held === 1 ? ' item' : ' items'), 'attention'] : ['Nothing', 'neutral'], last: o.last ? ERP.d(o.last) : '—', _s_last: o.last, _go: ['report', { id: 'person', f: { project: f.project || 'ALL', person: w, from: f.from || '', to: f.to || '' } }], _key: w }; });
          return { tiles: [{ label: 'People', value: rows.length }, { label: 'Holding material now', value: rows.filter(function (r) { return r.held[0] !== 'Nothing'; }).length, tone: 'attention' }],
            chart: { title: 'Slips by person', unit: 'slips', horizontal: true, series: ['Issued', 'Taken back'], groups: rows.map(function (r) { return { label: r.w, values: [r.iss, r.ret === '—' ? 0 : r.ret] }; }) },
            cols: [col('w', 'Person')].concat(m ? [col('proj', 'Site')] : []).concat([col('iss', 'Issue slips', { al: 'r' }), col('ret', 'Take-backs', { al: 'r' }), col('items', 'Items handled', { al: 'r' }), col('held', 'Holds now', { kind: 'tag' }), col('last', 'Last movement')]),
            rows: rows, foot: 'Pick a person above, or click one, for what they took and brought back.' };
        }
        var mine = docs.filter(function (d) { return d.person === who; });
        if (f.item && f.item !== 'ALL') {
          var it = f.item, hold = 0, rows2 = [], ti = 0, tr = 0;
          mine.slice().sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1; }).forEach(function (d) { d.lines.forEach(function (l) { if (l.item !== it) return; hold += d.kind === 'issue' ? l.qty : -l.qty; if (f.to && d.date > f.to) return; if (f.from && d.date < f.from) return; if (d.kind === 'issue') ti += l.qty; else tr += l.qty;
            rows2.push({ date: ERP.d(d.date, true), _s_date: d.date, id: d.id, w: d.kind === 'issue' ? ['Issued', 'info'] : ['Taken back', 'done'], proj: ERP.pname(S, d.project), iss: d.kind === 'issue' ? num(l.qty) : '', ret: d.kind === 'return' ? num(l.qty) : '', hold: num(hold), by: ERP.uname(S, d.by), note: d.note || '—', _key: d.id }); }); });
          return { tiles: [{ label: 'Issued', value: ERP.q(ti, it) }, { label: 'Taken back', value: ERP.q(tr, it) }, { label: 'Holds now', value: ERP.q(Math.max(0, hold), it), tone: hold > 0.0005 ? 'attention' : '' }],
            cols: [col('date', 'Date'), col('id', 'Slip', { kind: 'code' }), col('w', 'What', { kind: 'tag' })].concat(m ? [col('proj', 'Site')] : []).concat([col('iss', 'Issued', { al: 'r' }), col('ret', 'Taken back', { al: 'r' }), col('hold', 'Holding after', { al: 'r' }), col('by', 'Store keeper'), col('note', 'For / note')]),
            rows: rows2, foot: who + ' · ' + ERP.iname(it) + ' · oldest first.' };
        }
        var per = {}, mon = {}, nI = 0, nR = 0;
        mine.forEach(function (d) { d.lines.forEach(function (l) { var o = per[l.item] = per[l.item] || { iss: 0, ret: 0, all: 0, last: '' }; o.all += d.kind === 'issue' ? l.qty : -l.qty; if (!inRange(d.date, f)) return; o[d.kind === 'issue' ? 'iss' : 'ret'] += l.qty; if (d.date > o.last) o.last = d.date; });
          if (!inRange(d.date, f)) return; if (d.kind === 'issue') nI++; else nR++; var mk = d.date.slice(0, 7); mon[mk] = mon[mk] || [0, 0]; mon[mk][d.kind === 'issue' ? 0 : 1]++; });
        var rows3 = Object.keys(per).map(function (it) { var o = per[it]; return { item: ERP.iname(it), code: it, u: unit(it), iss: o.iss ? num(o.iss) : '—', ret: o.ret ? num(o.ret) : '—', hold: o.all > 0.0005 ? num(o.all) : '—', holdTone: o.all > 0.0005 ? 'warn' : '', back: [ERP.pct(o.ret, o.iss), ERP.pct(o.ret, o.iss) + '% brought back'], last: o.last ? ERP.d(o.last) : '—', _s_last: o.last, _go: ['report', { id: 'person', f: { project: f.project || 'ALL', person: who, item: it, from: f.from || '', to: f.to || '' } }], _key: it }; });
        var MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        return { tiles: [{ label: 'Issue slips', value: nI }, { label: 'Take-backs', value: nR }, { label: 'Items held now', value: rows3.filter(function (r) { return r.hold !== '—'; }).length, tone: 'attention' }],
          chart: { title: who + ' — slips by month', unit: 'slips', series: ['Issued', 'Taken back'], groups: Object.keys(mon).sort().map(function (k) { return { label: MN[Number(k.slice(5, 7)) - 1], values: mon[k] }; }) },
          cols: [col('item', 'Item', { sub: 'code' }), col('u', 'Unit'), col('iss', 'Issued', { al: 'r' }), col('ret', 'Taken back', { al: 'r' }), col('hold', 'Holds now', { al: 'r' }), col('back', 'Brought back', { kind: 'bar' }), col('last', 'Last movement')],
          rows: rows3, foot: 'Click an item for ' + who + '’s date-wise slips on it.' };
      } }
  );

  /* the PRN register gains a date range and an open / fully received choice */
  var prn = find('prn');
  if (prn) { prn.area = 'PRNs'; prn.filters = ['project', 'dates', 'kind']; prn.kinds = [['ALL', 'All PRNs'], ['open', 'Still to receive'], ['done', 'Fully received']];
    var run0 = prn.run; prn.run = function (S, uid, f) { var out = run0(S, uid, Object.assign({}, f, { period: 'all' })); var keep = {}; S.prns.forEach(function (r) { if (!inRange(r.raised, f)) return; var k = ERP.prnState(S, r).key === 'site' ? 'done' : 'open'; if (kindOk(f, k)) keep[r.id] = 1; });
      out.rows = out.rows.filter(function (r) { return keep[r.id]; }); out.tiles[0].value = out.rows.length; out.foot = 'Raised ' + span(f) + '.'; return out; }; }

  /* who sees what in the Report center: the site team, the project manager and the store keeper get the
     site reports above instead of the store-wide registers */
  var setRoles = function (id, roles) { var r = find(id); if (r) r.roles = roles; };
  setRoles('challans', ['MGMT', 'GM', 'PM', 'SITE', 'KEEPER']);
  setRoles('movement', ['MGMT', 'GM', 'STORE', 'PROC']);
  setRoles('reconcile', ['MGMT', 'GM', 'PM']);
  setRoles('stockall', ['MGMT', 'GM', 'STORE', 'PROC']);
  setRoles('portfolio', ['MGMT', 'GM', 'PLAN', 'BILL']);
  setRoles('unordered', ['MGMT', 'GM', 'PROC']);
  var iss = find('issues'); if (iss && iss.roles.indexOf('KEEPER') < 0) iss.roles = iss.roles.concat(['KEEPER']);
  var AREA = { prn: 'PRNs', prnpending: 'PRNs', prnitems: 'PRNs', receipts: 'Challans and GRNs', incoming: 'Challans and GRNs', challans: 'Challans and GRNs', grn: 'Challans and GRNs', stocksum: 'Stock', ledger: 'Stock', stocknow: 'Stock', consumption: 'Stock', person: 'Stock', movement: 'Stock', stockall: 'Stock', stock: 'Stock' };
  ERP.REPORTS.forEach(function (r) { if (AREA[r.id]) r.area = AREA[r.id]; });
  /* the site reports stay plain tables: no automatic picture over them */
  ['prnpending', 'prnitems', 'receipts', 'incoming', 'stocksum', 'ledger', 'stocknow', 'consumption', 'person'].forEach(function (id) { var r = find(id); if (!r) return; var run = r.run; r.run = function (S, uid, f) { var o = run(S, uid, f); o.plain = true; return o; }; });
  ERP.REPORT_AREAS = ['PRNs', 'Challans and GRNs', 'Stock', 'Position', 'Material', 'Procurement', 'Cost and margin', 'Billing'];
})(typeof window !== 'undefined' ? window : globalThis);
