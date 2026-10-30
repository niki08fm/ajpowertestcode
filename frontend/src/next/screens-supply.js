/* AJ Power ERP prototype — Store, Procurement and Billing screens. */
(function (G) {
  var R = G.React, ERP = G.ERP, UI = G.UI, html = UI.html, SCR = G.SCR;
  var useState = R.useState;
  var numOnly = function (v) { return v.replace(/[^0-9.]/g, ''); };

  /* ---------------------------------------------------------------- Store */
  SCR.Dispatch = function () {
    var ctx = UI.use(), S = ctx.S, rows = SCR.dispatchRows(ctx), sites = {};
    rows.forEach(function (r) { sites[r._p] = (sites[r._p] || 0) + 1; });
    return html`<${R.Fragment}>
      <${UI.Banner} tone="info">Procurement decides what the store sends; the stock is set aside for that PRN at once. Pick a site to make one challan for all its PRNs that are ready.</${UI.Banner}>
      <div className="cards">${Object.keys(sites).map(function (p) { return html`<button key=${p} type="button" className="dcard" onClick=${function () { ctx.nav('dispatchTo', { project: p }); }}><span className="h"><b>${ERP.pname(S, p)}</b><${UI.Tag} tone="attention">${sites[p] + (sites[p] === 1 ? ' PRN' : ' PRNs')}</${UI.Tag}></span><small className="muted">Make one challan</small></button>`; })}</div>
      <${UI.Card} title="Ready to send" sub="Soonest needed first" flush=${true}><${UI.Table} cols=${[{ k: 'id', label: 'PRN', kind: 'code' }, { k: 'proj', label: 'Site' }, { k: 'what', label: 'Set aside for it' }, { k: 'need', label: 'Needed by', sub: 'late' }]} rows=${rows} onRow=${function (r) { ctx.nav('dispatchTo', { project: r._p }); }} empty="Nothing waiting to go out." minw=${620} /></${UI.Card}>
    </${R.Fragment}>`;
  };
  SCR.DispatchTo = function (p) {
    var ctx = UI.use(), S = ctx.S, lines = ERP.dispatchable(S, p.project).sort(function (a, b) { return a.prn.need < b.prn.need ? -1 : 1; });
    var qS = useState(function () { var q = {}; lines.forEach(function (x) { q[x.prn.id + ':' + x.idx] = String(Math.min(x.s.aside, S.store.on[x.l.item] || 0)); }); return q; }), vS = useState('TS09 UB 4471');
    if (!lines.length) return html`<${UI.Empty} title="Nothing is set aside for this site">Procurement has not asked the store to send anything for it yet.</${UI.Empty}>`;
    return html`<${R.Fragment}>
      <${UI.Card} title=${'Challan to ' + ERP.pname(S, p.project)} sub="Every PRN line set aside for this site. Send all of it, or less if the shelf is short." flush=${true}>
        <${UI.Table} cols=${[{ k: 'prn', label: 'PRN', kind: 'code', sub: 'need' }, { k: 'i', label: 'Item' }, { k: 'a', label: 'Set aside', al: 'r' }, { k: 'on', label: 'On the shelf', al: 'r' }, { k: 'q', label: 'Send now', render: function (r) { return html`<${UI.Inp} num=${true} w="100px" label=${'Send of ' + r.i} value=${qS[0][r._k]} onChange=${function (v) { var n = Object.assign({}, qS[0]); n[r._k] = numOnly(v); qS[1](n); }} />`; } }]}
          rows=${lines.map(function (x) { return { prn: x.prn.id, need: 'needed ' + ERP.d(x.prn.need), i: ERP.iname(x.l.item), a: ERP.q(x.s.aside, x.l.item), on: ERP.q(S.store.on[x.l.item] || 0, x.l.item), _k: x.prn.id + ':' + x.idx, _key: x.prn.id + x.idx }; })} minw=${640} />
      </${UI.Card}>
      <div className="gap" style=${{ justifyContent: 'flex-end' }}><label className="field" style=${{ width: '220px' }}><span>Vehicle number</span><${UI.Inp} value=${vS[0]} onChange=${vS[1]} /></label>
        <${UI.Btn} onClick=${function () { ctx.back(); }}>Cancel</${UI.Btn}>
        <${UI.Btn} kind="pri" onClick=${function () { ctx.act(function (N) { var picks = Object.keys(qS[0]).map(function (k) { var a = k.split(':'); return { prn: a[0], idx: Number(a[1]), qty: qS[0][k] }; }); var m = ERP.dispatch(N, ctx.uid, p.project, picks, vS[0]); var id = N.challans[0].id; ctx.later(function () { ctx.nav('challan', { id: id }); }); return m; }); }}>Dispatch</${UI.Btn}></div>
    </${R.Fragment}>`;
  };
  SCR.Challans = function () {
    var ctx = UI.use(), S = ctx.S, fS = useState('all');
    if (ctx.role === 'STORE') {
      var mine = S.challans.filter(function (d) { return d.from === (ctx.store || 'STORE') && d.status !== 'done'; }), nr = mine.filter(function (d) { return d.status === 'transit'; }).length;
      var shown = mine.filter(function (d) { return fS[0] === 'all' || (fS[0] === 'open' ? d.status === 'transit' : d.status === 'part'); });
      return html`<${R.Fragment}><${UI.Chips} items=${[{ label: 'Not received in full', n: mine.length, on: fS[0] === 'all', go: function () { fS[1]('all'); } }, { label: 'On the road', n: nr, on: fS[0] === 'open', go: function () { fS[1]('open'); } }, { label: 'Part received', n: mine.length - nr, on: fS[0] === 'short', go: function () { fS[1]('short'); } }]} />
        <${UI.Card} flush=${true} foot=${html`<span>A challan leaves this list once the site has acknowledged it in full. Every challan the store sent, with its papers, is in Reports.</span> <button type="button" className="btn link" onClick=${function () { ctx.nav('report', { id: 'dcbook' }); }}>Challans sent</button>`}>
          <${SCR.DcTable} list=${shown} filters=${['to']} papers=${true} empty="Nothing on the road. Every challan the store sent has been received in full." /></${UI.Card}></${R.Fragment}>`;
    }
    var list = S.challans.filter(function (d) { return ['STORE', 'MGMT', 'PROC'].indexOf(ctx.role) >= 0 ? true : ctx.sc.indexOf(d.to) >= 0; }).filter(function (d) { return fS[0] === 'all' || (fS[0] === 'open' ? d.status === 'transit' : d.status === 'part'); });
    return html`<${R.Fragment}><${UI.Chips} items=${[{ label: 'All', on: fS[0] === 'all', go: function () { fS[1]('all'); } }, { label: 'Not received yet', on: fS[0] === 'open', go: function () { fS[1]('open'); } }, { label: 'Part received', on: fS[0] === 'short', go: function () { fS[1]('short'); } }]} /><${UI.Card} flush=${true}><${SCR.DcTable} list=${list} filters=${['to']} papers=${true} /></${UI.Card}></${R.Fragment}>`;
  };
  SCR.Grn = function () {
    var ctx = UI.use(), S = ctx.S, dS = useState(null), tS = useState('due');
    var due = []; S.pos.forEach(function (po) { po.locs.forEach(function (l) { if (l.place !== 'STORE') return; var left = Object.keys(l.items).filter(function (it) { return (l.rcv[it] || 0) < l.items[it]; }); if (left.length && po.status === 'approved') due.push({ po: po, l: l, left: left }); }); });
    var done = []; S.pos.forEach(function (po) { po.rcpts.filter(function (g) { return g.place === 'STORE'; }).forEach(function (g) { done.push({ g: g, po: po }); }); });
    return html`<${R.Fragment}>
      <${UI.Chips} items=${[{ label: 'To receive', n: due.length, on: tS[0] === 'due', go: function () { tS[1]('due'); } }, { label: 'Received', n: done.length, on: tS[0] === 'done', go: function () { tS[1]('done'); } }]} />
      ${tS[0] === 'due' ? html`<${UI.Card} title="Orders to receive" sub="Only orders delivering to the central store; an order straight to a site is received by that site." flush=${true}><${UI.Table} cols=${[{ k: 'id', label: 'Order', kind: 'code', sub: 'sup' }, { k: 'what', label: 'Still to come' }, { k: 'due', label: 'Due', sub: 'late' }, { k: 'x', label: '', render: function (r) { return html`<${UI.Btn} kind="sm pri" onClick=${function () { dS[1](r._d); }}>Receive</${UI.Btn}>`; } }]}
        rows=${due.map(function (x) { var late = ERP.days(x.po.expected, ERP.TODAY); return { id: x.po.id, sup: ERP.SUPPLIERS[x.po.sup].name, what: x.left.map(function (it) { return ERP.q(x.l.items[it] - (x.l.rcv[it] || 0), it) + ' ' + ERP.iname(it); }).join(', '), due: ERP.d(x.po.expected), late: late > 0 ? late + ' days late' : '', dueTone: late > 0 ? 'bad' : '', _d: x, _key: x.po.id }; })} empty="Nothing due at the store." minw=${640} /></${UI.Card}>
` : html`<${UI.Card} title="Received at the store" sub="Newest first. Each GRN downloads on its own; the GRN book under Reports has them all." flush=${true}><${UI.Table} cols=${[{ k: 'doc', label: 'GRN', kind: 'code' }, { k: 'po', label: 'Order', sub: 'sup' }, { k: 'date', label: 'Date' }, { k: 'what', label: 'What came' }, { k: 'x', label: '', render: function (r) { return html`<${UI.Btn} kind="sm" icon="down" onClick=${function (e) { e.stopPropagation(); var g = ERP.siteReceipts(S, ['STORE']).filter(function (y) { return y.doc === r.doc; })[0]; if (g) SCR.saveDoc(ctx, 'Goods receipt note ' + r.doc, SCR.grnPdf(S, g)); }}>GRN</${UI.Btn}>`; } }]} rows=${done.slice().sort(function (a, b) { return a.g.date < b.g.date ? 1 : -1; }).map(function (x) { return { doc: x.g.doc, po: x.po.id, sup: ERP.SUPPLIERS[x.po.sup].name, date: ERP.d(x.g.date), what: Object.keys(x.g.items).map(function (it) { return ERP.q(x.g.items[it], it) + ' ' + ERP.iname(it); }).join(', '), _go: ['po', { id: x.po.id }], _key: x.g.doc }; })} nav=${ctx.nav} maxh=${520} minw=${700} /></${UI.Card}>`}
      ${dS[0] ? html`<${SCR.ReceiveForm} po=${dS[0].po} place="STORE" onClose=${function () { dS[1](null); }} />` : null}
    </${R.Fragment}>`;
  };
  SCR.Stock = function (p) {
    var ctx = UI.use(), S = ctx.S, rows = ERP.storeRows(S), fS = useState(p.flt || 'all'), money = ctx.money('stock');
    var cnt = { all: rows.length, short: 0, coming: 0, enough: 0, idle: 0 }; rows.forEach(function (r) { cnt[r.st.k]++; });
    var list = rows.filter(function (r) { return fS[0] === 'all' || r.st.k === fS[0]; });
    var chip = function (k, l) { return { label: l, n: cnt[k], on: fS[0] === k, go: function () { fS[1](k); } }; };
    var cols = [{ k: 'i', label: 'Item', sub: 'code' }, { k: 'on', label: 'In store', al: 'r' }, { k: 'aside', label: 'Set aside', al: 'r' }, { k: 'free', label: 'Free', al: 'r' }, { k: 'need', label: 'PRNs need', al: 'r' }, { k: 'order', label: 'On order', al: 'r' }, { k: 'after', label: 'After orders', al: 'r' }, { k: 'st', label: 'Status', kind: 'tag' }];
    if (money) cols.push({ k: 'val', label: 'Value', al: 'r' });
    return html`<${R.Fragment}>
      ${ctx.role === 'PROC' ? html`<${SCR.StockCheck} />` : null}
      <${UI.Chips} label="Show" items=${[chip('all', 'All'), chip('short', 'Short'), chip('coming', 'Covered by orders'), chip('enough', 'Enough'), chip('idle', 'Not needed now')]} />
      <${UI.Card} flush=${true} foot="Free = in store minus what is set aside for approved PRNs. After orders = free + on order − what open PRNs still need. Below zero means buy more.">
        <${UI.Table} cols=${cols} filters=${[]} rows=${list.map(function (r) { var u = function (n) { return ERP.q(n, r.item); }; return { i: ERP.iname(r.item), code: r.item, on: u(r.on), aside: u(r.aside), free: u(r.free), freeTone: r.free > 0 ? 'good' : '', need: u(r.need), order: u(r.order), after: (r.after > 0 ? '+' : '') + u(r.after), afterTone: r.after < 0 ? 'bad' : '', st: [r.st.label, r.st.tone], val: ERP.money(r.value), _go: ['stockItem', { item: r.item }], _key: r.item }; })} nav=${ctx.nav} minw=${980} />
      </${UI.Card}>
    </${R.Fragment}>`;
  };
  SCR.StockItem = function (p) {
    var ctx = UI.use(), S = ctx.S, it = p.item, r = ERP.storeRow(S, it), u = function (n) { return ERP.q(n, it); }, money = ctx.money('stock') || ctx.money('purchase');
    var where = [['Hyderabad central store', r.on]].concat(Object.keys(S.projects).filter(function (x) { return S.siteStock[x][it] && S.siteStock[x][it].rx; }).map(function (x) { return [S.projects[x].name, ERP.siteHand(S, x, it)]; }));
    var max = Math.max.apply(null, where.map(function (w) { return w[1]; }).concat([1]));
    var needs = r.lines.filter(function (x) { return x.s.toDecide + x.s.cart + x.s.aside + x.s.ord > 0; }).sort(function (a, b) { return a.prn.need < b.prn.need ? -1 : 1; });
    var mv = S.moves.filter(function (m) { return m.item === it; }).slice(-8).reverse();
    return html`<${R.Fragment}>
      <${UI.Tiles} items=${[{ label: 'In store', value: u(r.on) }, { label: 'Set aside', value: u(r.aside), sub: 'for approved PRNs' }, { label: 'Free', value: u(r.free), tone: r.free > 0 ? 'done' : '' }, { label: 'PRNs still need', value: u(r.need) }, { label: 'On order', value: u(r.order), sub: r.pending ? u(r.pending) + ' more waiting approval' : '' }, { label: 'After orders', value: (r.after > 0 ? '+' : '') + u(r.after), sub: r.st.label, tone: r.after < 0 ? 'stopped' : '' }].concat(money ? [{ label: 'Last paid', value: ERP.inr(ERP.ITEMS[it].last), sub: 'store rate ' + ERP.inr(ERP.ITEMS[it].rate) }] : [])} />
      ${ctx.role === 'PROC' && r.st.k === 'short' ? html`<${UI.Banner} tone="warn" act=${html`<${UI.Btn} kind="pri" onClick=${function () { ctx.act(function (N) { var short = -ERP.storeRow(N, it).after, done = 0; ERP.approvedLines(N).filter(function (x) { return x.l.item === it && x.s.toDecide > 0; }).sort(function (a, b) { return a.prn.need < b.prn.need ? -1 : 1; }).forEach(function (x) { var t = Math.min(x.s.toDecide, short - done); if (t > 0) { x.l.cart += t; done += t; } }); if (!done) throw new Error('The shortfall is already in the cart'); return u(done) + ' added to the cart against the PRNs that need it, soonest first.'; }); }}>Add the shortfall to the cart</${UI.Btn}>`}>${u(-r.after) + ' is not covered by the shelf or by orders.'}</${UI.Banner}>` : null}
      <div className="row">
        <${UI.Card} title="Where it is now" sub=${'Central store and every site, in ' + ERP.ITEMS[it].unit} flush=${true}><${UI.Bars} rows=${where.map(function (w) { return { label: w[0], segs: [{ cls: 's1', w: w[1] / max * 100, tip: u(w[1]) }], value: u(w[1]) }; })} /></${UI.Card}>
        <${UI.Card} title="Coming on orders" flush=${true}><${UI.Table} cols=${[{ k: 'po', label: 'Order', kind: 'code', sub: 'sup' }, { k: 'q', label: 'Qty', al: 'r' }, { k: 'due', label: 'Due', sub: 'late' }]} rows=${r.incoming.map(function (x) { var late = ERP.days(x.po.expected, ERP.TODAY); return { po: x.po.id, sup: ERP.SUPPLIERS[x.po.sup].name, q: u(x.qty), due: ERP.d(x.po.expected), late: late > 0 ? late + ' days late' : '', dueTone: late > 0 ? 'bad' : '', _go: ['po', { id: x.po.id }], _key: x.po.id }; })} nav=${ctx.nav} empty="Nothing on order for the store." /></${UI.Card}>
      </div>
      <${UI.Card} title="PRNs that want it" sub="Set aside = the store is holding it for that PRN" flush=${true}><${UI.Table} cols=${[{ k: 'prn', label: 'PRN', kind: 'code' }, { k: 'p', label: 'Project' }, { k: 'need', label: 'Needed by' }, { k: 'td', label: 'To decide', al: 'r' }, { k: 'ct', label: 'In cart', al: 'r' }, { k: 'as', label: 'Set aside', al: 'r' }, { k: 'od', label: 'Ordered', al: 'r' }]} rows=${needs.map(function (x) { return { prn: x.prn.id, p: ERP.pname(S, x.prn.project), need: ERP.d(x.prn.need), td: x.s.toDecide ? u(x.s.toDecide) : '—', ct: x.s.cart ? u(x.s.cart) : '—', as: x.s.aside ? u(x.s.aside) : '—', od: x.s.ord ? u(x.s.ord) : '—', _go: ['prn', { id: x.prn.id }], _key: x.prn.id + x.idx }; })} nav=${ctx.nav} empty="No open PRN wants it." minw=${640} /></${UI.Card}>
      <${UI.Card} title="Last movements" flush=${true}><${UI.Table} cols=${[{ k: 'd', label: 'Date' }, { k: 'doc', label: 'Document', kind: 'code' }, { k: 'p', label: 'Where' }, { k: 'q', label: 'Qty', al: 'r' }, { k: 'n', label: 'From / to' }]} rows=${mv.map(function (m, i) { return { d: ERP.d(m.date), doc: m.doc, p: ERP.pname(S, m.place), q: (m.dir === 'in' || m.dir === 'return' ? '+' : '−') + u(m.qty), qTone: m.dir === 'in' ? 'good' : '', n: m.note, _key: i }; })} empty="No movement yet." minw=${560} /></${UI.Card}>
    </${R.Fragment}>`;
  };
  SCR.Items = function () {
    var ctx = UI.use(), S = ctx.S, fS = useState(null), f = fS[0], money = ctx.money('stock') || ctx.money('purchase');
    var cols = [{ k: 'c', label: 'Code', kind: 'code' }, { k: 'n', label: 'Item' }, { k: 'cat', label: 'Category' }, { k: 'u', label: 'Unit' }, { k: 'm', label: 'Make' }].concat(money ? [{ k: 'r', label: 'Store rate', al: 'r' }] : []);
    return html`<${R.Fragment}>
      ${ctx.role === 'STORE' ? html`<div><${UI.Btn} kind="pri" icon="plus" onClick=${function () { fS[1]({ code: '', name: '', cat: 'Cables', unit: 'nos', make: '', rate: '' }); }}>Add an item</${UI.Btn}></div>` : html`<${UI.Banner} tone="info">The item master is kept by the Store. Ask them to add an item you need.</${UI.Banner}>`}
      <${UI.Card} flush=${true}><${UI.Table} cols=${cols} rows=${Object.keys(ERP.ITEMS).map(function (k) { var i = ERP.ITEMS[k]; return { c: k, n: i.name, cat: i.cat || '—', u: i.unit, m: i.make || '—', r: ERP.inr(i.rate), _key: k }; })} minw=${520} /></${UI.Card}>
      ${f ? html`<${UI.Modal} title="Add an item" sub="A name or code already in use is refused" onClose=${function () { fS[1](null); }} foot=${html`<span className="sp"></span><${UI.Btn} kind="pri" onClick=${function () { var r = ctx.act(function (N) { var c = ERP.addItem(N, ctx.uid, f); return c + ' added to the item master.'; }); if (r !== undefined) fS[1](null); }}>Add item</${UI.Btn}>`}>
        <div className="form"><${UI.Field} label="Code"><${UI.Inp} value=${f.code} onChange=${function (v) { fS[1](Object.assign({}, f, { code: v })); }} placeholder="e.g. CB-3C-16" /></${UI.Field}><${UI.Field} label="Name"><${UI.Inp} value=${f.name} onChange=${function (v) { fS[1](Object.assign({}, f, { name: v })); }} /></${UI.Field}><${UI.Field} label="Category"><${UI.Sel} value=${f.cat} onChange=${function (v) { fS[1](Object.assign({}, f, { cat: v })); }} options=${ERP.CATS.map(function (c) { return [c, c]; })} /></${UI.Field}><${UI.Field} label="Unit"><${UI.Sel} value=${f.unit} onChange=${function (v) { fS[1](Object.assign({}, f, { unit: v })); }} options=${[['nos', 'nos'], ['m', 'm'], ['kg', 'kg'], ['set', 'set']]} /></${UI.Field}><${UI.Field} label="Make"><${UI.Inp} value=${f.make} onChange=${function (v) { fS[1](Object.assign({}, f, { make: v })); }} /></${UI.Field}><${UI.Field} label="Store rate (₹)"><${UI.Inp} num=${true} value=${f.rate} onChange=${function (v) { fS[1](Object.assign({}, f, { rate: numOnly(v) })); }} /></${UI.Field}></div></${UI.Modal}>` : null}
    </${R.Fragment}>`;
  };

  /* ---------------------------------------------------------------- Procurement */
  SCR.Decide = function () {
    var ctx = UI.use(), S = ctx.S, by = {};
    ERP.approvedLines(S).forEach(function (x) { if (x.s.toDecide <= 0) return; var r = by[x.prn.id] || (by[x.prn.id] = { prn: x.prn, n: 0, what: [] }); r.n++; r.what.push(ERP.q(x.s.toDecide, x.l.item) + ' ' + ERP.iname(x.l.item)); });
    var rows = Object.keys(by).map(function (k) { var r = by[k], late = ERP.days(r.prn.need, ERP.TODAY); return { id: k, p: ERP.pname(S, r.prn.project), lines: r.n + (r.n === 1 ? ' line' : ' lines'), what: r.what.join(', '), need: ERP.d(r.prn.need), needTone: late > 0 ? 'bad' : '', _n: r.prn.need, _go: ['decidePrn', { id: k }], _key: k }; }).sort(function (a, b) { return a._n < b._n ? -1 : 1; });
    return html`<${R.Fragment}><${UI.Banner} tone="info">Every approved PRN line not yet decided. For each line: the store sends what it has free, the rest goes to the cart to buy, or you ask a site that holds it.</${UI.Banner}>
      <${UI.Card} flush=${true}><${UI.Table} cols=${[{ k: 'id', label: 'PRN', kind: 'code', sub: 'lines' }, { k: 'p', label: 'Project' }, { k: 'what', label: 'Still to decide' }, { k: 'need', label: 'Needed by' }]} rows=${rows} nav=${ctx.nav} empty="Every approved PRN is decided." minw=${640} /></${UI.Card}></${R.Fragment}>`;
  };
  SCR.DecidePrn = function (p) {
    var ctx = UI.use(), S = ctx.S, r = S.prns.filter(function (x) { return x.id === p.id; })[0];
    var open = r ? r.lines.map(function (l, i) { return { l: l, i: i, s: ERP.ls(l) }; }).filter(function (x) { return x.s.toDecide > 0; }) : [];
    var dS = useState(function () { var run = {}, d = {}; open.forEach(function (x) { var fr = run[x.l.item] != null ? run[x.l.item] : Math.max(0, ERP.storeRow(S, x.l.item).free), st = Math.min(fr, x.s.toDecide); run[x.l.item] = fr - st; d[x.i] = { store: String(st), buy: String(x.s.toDecide - st), xferFrom: '', xferQty: '' }; }); return d; });
    if (!r) return html`<${UI.Empty} title="No such PRN" />`;
    if (!open.length) return html`<${UI.Empty} title="Nothing left to decide on this PRN">Every line is from store, in the cart, ordered or asked of a site.</${UI.Empty}>`;
    var set = function (i, k, v) { var n = Object.assign({}, dS[0]); n[i] = Object.assign({}, n[i]); n[i][k] = v; dS[1](n); };
    return html`<${R.Fragment}>
      <${UI.KV} items=${[['Project', ERP.pname(S, r.project)], ['Needed by', ERP.d(r.need, true)], ['Raised by', ERP.uname(S, r.by)], ['Approved by', r.chain.signed.map(function (x) { return ERP.uname(S, x.by); }).join(', ')]]} />
      <${UI.Card} title="Store, buy, or ask a site" sub="The split is suggested from free stock, soonest-needed PRN first. Change any number." flush=${true}>
        <${UI.Table} cols=${[{ k: 'i', label: 'Item', sub: 'asked' }, { k: 'td', label: 'To decide', al: 'r' }, { k: 'fr', label: 'Free in store', al: 'r' }, { k: 'st', label: 'From store', render: function (x) { return html`<${UI.Inp} num=${true} w="90px" label=${'From store, ' + x.i} value=${dS[0][x._i].store} onChange=${function (v) { set(x._i, 'store', numOnly(v)); }} />`; } }, { k: 'by', label: 'Buy', render: function (x) { return html`<${UI.Inp} num=${true} w="90px" label=${'Buy, ' + x.i} value=${dS[0][x._i].buy} onChange=${function (v) { set(x._i, 'buy', numOnly(v)); }} />`; } }, { k: 'xf', label: 'Ask a site', render: function (x) { return x._sites.length ? html`<span className="gap" style=${{ flexWrap: 'nowrap' }}><${UI.Sel} label=${'Site to ask, ' + x.i} blank="No" value=${dS[0][x._i].xferFrom} onChange=${function (v) { set(x._i, 'xferFrom', v); }} options=${x._sites} /><${UI.Inp} num=${true} w="72px" label=${'Quantity to ask, ' + x.i} value=${dS[0][x._i].xferQty} onChange=${function (v) { set(x._i, 'xferQty', numOnly(v)); }} /></span>` : html`<small className="muted">No site holds spare</small>`; } }]}
          rows=${open.map(function (x) { var sites = Object.keys(S.projects).filter(function (q) { return q !== r.project && ERP.siteHand(S, q, x.l.item) > 0; }).map(function (q) { return [q, S.projects[q].name + ' · ' + ERP.q(ERP.siteHand(S, q, x.l.item), x.l.item)]; }); return { i: ERP.iname(x.l.item), asked: 'asked ' + ERP.q(x.l.qty, x.l.item), td: ERP.q(x.s.toDecide, x.l.item), fr: ERP.q(Math.max(0, ERP.storeRow(S, x.l.item).free), x.l.item), _i: x.i, _sites: sites, _key: x.i }; })} minw=${900} />
      </${UI.Card}>
      <div className="gap" style=${{ justifyContent: 'flex-end' }}><${UI.Btn} onClick=${function () { ctx.back(); }}>Cancel</${UI.Btn}><${UI.Btn} kind="pri" onClick=${function () { ctx.act(function (N) { var m = ERP.decidePrn(N, ctx.uid, r.id, Object.keys(dS[0]).map(function (i) { return Object.assign({ idx: Number(i) }, dS[0][i]); })); ctx.later(function () { ctx.nav('decide'); }); return m; }); }}>Confirm decisions</${UI.Btn}></div>
    </${R.Fragment}>`;
  };
  SCR.Cart = function () {
    var ctx = UI.use(), S = ctx.S, cart = ERP.cart(S), selS = useState({}), openS = useState({}), eS = useState({});
    var sel = cart.filter(function (g) { return selS[0][g.item]; }).map(function (g) { return g.item; });
    var cmpOf = function (it) { var c = S.cmps.filter(function (x) { return x.items.some(function (y) { return y.item === it; }) && !x.po; })[0]; return c ? c.id + ' · ' + { draft: 'being filled in', pending: 'with Management', approved: 'approved', returned: 'sent back' }[c.status] : 'no comparison'; };
    return html`<${R.Fragment}>
      ${!cart.length ? html`<${UI.Card}><${UI.Empty} title="The cart is empty">Lines you decide to buy on PRNs to decide collect here.</${UI.Empty}></${UI.Card}>` : null}
      ${cart.length ? html`<${UI.Card} title=${cart.length + ' items in the cart'} sub="Added up across sites. Tick items to compare rates or order. Open one to change what each PRN gets." flush=${true}
          act=${html`<${UI.Btn} kind="sm" onClick=${function () { var n = {}; if (sel.length < cart.length) cart.forEach(function (g) { n[g.item] = true; }); selS[1](n); }}>${sel.length < cart.length ? 'Select all' : 'Clear selection'}</${UI.Btn}>`}>
        ${cart.map(function (g) { var open = openS[0][g.item];
          return html`<div key=${g.item} style=${{ borderTop: '1px solid var(--line-2)' }}>
            <div className="gap" style=${{ padding: '12px 20px', flexWrap: 'nowrap' }}>
              <input type="checkbox" style=${{ width: '20px', height: '20px', accentColor: 'var(--brand)' }} checked=${!!selS[0][g.item]} aria-label=${'Select ' + ERP.iname(g.item)} onChange=${function () { var n = Object.assign({}, selS[0]); n[g.item] = !n[g.item]; selS[1](n); }} />
              <span style=${{ flex: 1, minWidth: 0 }}><b>${ERP.iname(g.item)}</b><small className="muted" style=${{ display: 'block' }}>${g.parts.length + (g.parts.length === 1 ? ' PRN' : ' PRNs') + ' · ' + cmpOf(g.item)}</small></span>
              <span className="mono" style=${{ fontSize: '17px', fontWeight: 600 }}>${ERP.q(g.total, g.item)}</span>
              <${UI.Btn} kind="sm" onClick=${function () { var n = Object.assign({}, openS[0]); n[g.item] = !open; openS[1](n); }}>${open ? 'Hide PRNs' : 'Show PRNs'}</${UI.Btn}>
            </div>
            ${open ? html`<div style=${{ background: 'var(--sunk)' }}><${UI.Table} cols=${[{ k: 'prn', label: 'PRN', kind: 'code', sub: 'p' }, { k: 'need', label: 'Needed by' }, { k: 'q', label: 'Buy for it', render: function (r) { return html`<span className="gap" style=${{ flexWrap: 'nowrap' }}><${UI.Inp} num=${true} w="90px" label=${'Quantity for ' + r.prn} value=${eS[0][r._k] != null ? eS[0][r._k] : String(r._q)} onChange=${function (v) { var n = Object.assign({}, eS[0]); n[r._k] = numOnly(v); eS[1](n); }} /><${UI.Btn} kind="sm" disabled=${eS[0][r._k] == null} onClick=${function () { ctx.act(function (N) { ERP.cartSet(N, ctx.uid, r.prn, r._i, eS[0][r._k]); return r.prn + ': cart quantity changed.'; }); var n = Object.assign({}, eS[0]); delete n[r._k]; eS[1](n); }}>Set</${UI.Btn}></span>`; } }, { k: 'x', label: '', render: function (r) { return html`<span className="gap"><${UI.Btn} kind="sm" disabled=${!(r._free > 0)} title=${r._free > 0 ? '' : 'Nothing free in the store'} onClick=${function () { ctx.act(function (N) { return ERP.cartToStore(N, ctx.uid, r.prn, r._i); }); }}>${r._free > 0 ? 'From store · ' + ERP.q(Math.min(r._free, r._q), g.item) : 'None free in store'}</${UI.Btn}><${UI.Btn} kind="sm bad" onClick=${function () { ctx.act(function (N) { ERP.cartSet(N, ctx.uid, r.prn, r._i, 0); return 'Removed from the cart. It is back on ' + r.prn + ' as still to decide.'; }); }}>Remove</${UI.Btn}></span>`; } }]}
              rows=${g.parts.map(function (pt) { return { prn: pt.prn, p: ERP.pname(S, pt.project), need: ERP.d(pt.need), _q: pt.qty, _i: pt.idx, _k: pt.prn + ':' + pt.idx, _free: ERP.storeRow(S, g.item).free, _key: pt.prn + pt.idx }; })} minw=${720} /></div>` : null}
          </div>`; })}
      </${UI.Card}>
      <div className="card" style=${{ position: 'sticky', bottom: '12px', padding: '12px 16px', display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', boxShadow: 'var(--sh-float)' }}>
        <span style=${{ flex: 1, minWidth: '200px' }}><b>${sel.length} selected</b>${sel.length ? ': ' + sel.map(function (x) { return ERP.iname(x); }).join(', ') : ' — tick items above'}</span>
        <${UI.Btn} disabled=${!sel.length} onClick=${function () { ctx.act(function (N) { var c = ERP.newCmp(N, ctx.uid, sel); ctx.later(function () { ctx.nav('cmp', { id: c.id }); }); return c.id + ' started with the items and quantities from the cart.'; }); }}>Compare rates</${UI.Btn}>
        <${UI.Btn} kind="pri" disabled=${!sel.length} onClick=${function () { ctx.nav('poForm', { items: sel }); }}>Place order</${UI.Btn}>
      </div>` : null}
    </${R.Fragment}>`;
  };
  SCR.Cmps = function () {
    var ctx = UI.use(), S = ctx.S, money = ctx.money('purchase');
    return html`<${UI.Card} flush=${true} foot="Rate comparisons start from the cart. Management signs twice — two different people."><${UI.Table} cols=${[{ k: 'id', label: 'Comparison', kind: 'code' }, { k: 'items', label: 'Items' }, { k: 'ch', label: 'Chosen' }].concat(money ? [{ k: 'l', label: 'Landed', al: 'r' }] : []).concat([{ k: 'st', label: 'State', kind: 'tag' }])}
      rows=${S.cmps.map(function (c) { return { id: c.id, items: c.items.map(function (x) { return ERP.q(x.qty, x.item) + ' ' + ERP.iname(x.item); }).join(', '), ch: c.chosen ? ERP.SUPPLIERS[c.chosen].name : '—', l: c.chosen ? ERP.money(ERP.cmpLanded(c, c.chosen).landed) : '—', st: [{ draft: 'Being filled in', pending: 'With Management', approved: c.po ? 'Approved · ordered on ' + c.po : 'Approved · ready to order', returned: 'Sent back' }[c.status], { draft: 'neutral', pending: 'info', approved: 'done', returned: 'stopped' }[c.status]], _go: ['cmp', { id: c.id }], _key: c.id }; })} nav=${ctx.nav} minw=${720} /></${UI.Card}>`;
  };
  SCR.Cmp = function (p) {
    var ctx = UI.use(), S = ctx.S, c = S.cmps.filter(function (x) { return x.id === p.id; })[0], chS = useState(null);
    if (!c) return html`<${UI.Empty} title="No such comparison" />`;
    var edit = ctx.role === 'PROC' && (c.status === 'draft' || c.status === 'returned'), best = ERP.cmpBest(c), money = ctx.money('purchase');
    var upd = function (fn) { ctx.act(function (N) { fn(N.cmps.filter(function (x) { return x.id === c.id; })[0]); }); };
    var supCols = c.sups.map(function (s) { return { k: s, label: ERP.SUPPLIERS[s].name + (s === best ? ' · lowest' : ''), al: 'r', render: function (r) { if (r._term) return r._term(s); var v = c.quotes[s][r._it]; return edit ? html`<${UI.Inp} num=${true} w="96px" label=${ERP.SUPPLIERS[s].name + ' rate for ' + r.i} value=${v == null ? '' : String(v)} onChange=${function (x) { upd(function (m) { m.quotes[s][r._it] = numOnly(x); }); }} />` : money ? ERP.inr(Number(v) || 0) : '—'; } }; });
    var lowest = function (it) { var vs = c.sups.map(function (s) { return Number(c.quotes[s][it]) || 0; }).filter(Boolean); return vs.length ? Math.min.apply(null, vs) : 0; };
    var termRow = function (label, key, kind) { return { i: label, _term: function (s) { var v = c.terms[s][key]; if (kind === 'dest') return edit ? html`<${UI.Sel} label=${label} value=${v || ''} onChange=${function (x) { upd(function (m) { m.terms[s][key] = x; }); }} options=${[['STORE', 'To store'], ['SITE', 'Direct to site']]} />` : v === 'SITE' ? 'Direct to site' : 'To store'; return edit ? html`<${UI.Inp} num=${true} w="96px" label=${label + ', ' + ERP.SUPPLIERS[s].name} value=${String(v == null ? '' : v)} onChange=${function (x) { upd(function (m) { m.terms[s][key] = numOnly(x); }); }} />` : String(v || 0); }, _key: key }; };
    var rows = c.items.map(function (x) { return { i: ERP.iname(x.item), q: ERP.q(x.qty, x.item), store: ERP.q(Math.max(0, ERP.storeRow(S, x.item).free), x.item), _it: x.item, _key: x.item }; })
      .concat([termRow('Discount %', 'disc'), termRow('Freight (₹)', 'freight'), termRow('Credit days', 'credit'), termRow('Delivery days', 'days'), termRow('Delivers to', 'dest', 'dest'),
        { i: 'Landed cost', _term: function (s) { var l = ERP.cmpLanded(c, s); return html`<b className=${s === best ? 'good-t' : ''}>${money ? ERP.money(l.landed) : '—'}${!l.complete ? html`<small>${l.quoted} of ${c.items.length} quoted</small>` : null}</b>`; }, _key: 'landed' }]);
    if (edit) rows.push({ i: '', _term: function (s) { return html`<${UI.Btn} kind=${s === best ? 'sm pri' : 'sm'} onClick=${function () { chS[1]({ sup: s, reason: '' }); }}>Choose</${UI.Btn}>`; }, _key: 'choose' });
    var addable = Object.keys(ERP.SUPPLIERS).filter(function (s) { return c.sups.indexOf(s) < 0; });
    return html`<${R.Fragment}>
      <div className="gap"><${UI.Tag} tone=${{ draft: 'neutral', pending: 'info', approved: 'done', returned: 'stopped' }[c.status]}>${{ draft: 'Being filled in', pending: 'With Management', approved: 'Approved', returned: 'Sent back' }[c.status]}</${UI.Tag}>${c.chosen ? html`<span className="muted">Chosen: <b>${ERP.SUPPLIERS[c.chosen].name}</b>${c.reason ? ' · “' + c.reason + '”' : ''}</span>` : null}</div>
      ${c.returnNote && c.status === 'returned' ? html`<${UI.Banner} tone="bad"><b>Sent back:</b> ${c.returnNote}</${UI.Banner}>` : null}
      <${UI.Card} title="Quotes side by side" sub="Items and quantities come from the cart. Type each supplier’s rates and terms, then choose." flush=${true}
        act=${edit && addable.length ? html`<div className="gap">${addable.map(function (s) { return html`<${UI.Btn} key=${s} kind="sm" icon="plus" onClick=${function () { upd(function (m) { m.sups.push(s); }); }}>${ERP.SUPPLIERS[s].name}</${UI.Btn}>`; })}</div>` : null}>
        <${UI.Table} cols=${[{ k: 'i', label: 'Item', sub: 'q' }, { k: 'store', label: 'Free in store', al: 'r' }].concat(supCols)} rows=${rows.map(function (r) { if (!r._it) { r.store = ''; } return r; })} minw=${520 + c.sups.length * 150} />
      </${UI.Card}>
      ${c.chain ? html`<${UI.Card} title="Approval"><${UI.ChainView} S=${S} type="COMPARISON" doc=${c} /></${UI.Card}>` : null}
      ${c.status === 'approved' && !c.po && ctx.role === 'PROC' ? html`<div className="gap" style=${{ justifyContent: 'flex-end' }}><${UI.Btn} kind="pri" onClick=${function () { ctx.nav('checkout', { cmp: c.id }); }}>Choose delivery and place the order</${UI.Btn}></div>` : null}
      ${chS[0] ? html`<${UI.Modal} title=${'Choose ' + ERP.SUPPLIERS[chS[0].sup].name} sub=${chS[0].sup === best ? 'The lowest landed cost' : ERP.SUPPLIERS[best].name + ' lands cheaper by ' + ERP.money(ERP.cmpLanded(c, chS[0].sup).landed - ERP.cmpLanded(c, best).landed)} onClose=${function () { chS[1](null); }}
          foot=${html`<span className="sp"></span><${UI.Btn} onClick=${function () { chS[1](null); }}>Go back</${UI.Btn}><${UI.Btn} kind="pri" onClick=${function () { var r = ctx.act(function (N) { return ERP.submitCmp(N, ctx.uid, c.id, chS[0].sup, chS[0].reason); }); if (r !== undefined) chS[1](null); }}>Choose and send for approval</${UI.Btn}>`}>
          <${UI.Field} label=${chS[0].sup === best ? 'Why this one (optional)' : 'Why this one (required)'}><${UI.Area} value=${chS[0].reason} onChange=${function (v) { chS[1](Object.assign({}, chS[0], { reason: v })); }} /></${UI.Field}>
          <${UI.Banner} tone="info">It goes to Management. Two different Management people sign it.</${UI.Banner}>
        </${UI.Modal}>` : null}
    </${R.Fragment}>`;
  };
  SCR.PoForm = function (p) {
    var ctx = UI.use(), S = ctx.S, cart = ERP.cart(S).filter(function (g) { return (p.items || []).indexOf(g.item) >= 0; });
    var cmp = p.cmp ? S.cmps.filter(function (x) { return x.id === p.cmp; })[0] : null;
    var prns = {}; cart.forEach(function (g) { g.parts.forEach(function (pt) { prns[pt.prn] = pt.project; }); });
    var fS = useState(function () { var it = {}; cart.forEach(function (g) { var q = cmp && cmp.chosen ? Number(cmp.quotes[cmp.chosen][g.item]) : 0; it[g.item] = { qty: String(g.total), rate: String(q || ERP.ITEMS[g.item].last), gst: '18' }; }); var dir = {}; if (cmp && cmp.terms[cmp.chosen] && cmp.terms[cmp.chosen].dest === 'SITE') Object.keys(prns).forEach(function (k) { dir[k] = true; }); return { sup: p.sup || (cmp ? cmp.chosen : ''), expected: ERP.addDays(ERP.TODAY, cmp && cmp.terms[cmp.chosen] ? Number(cmp.terms[cmp.chosen].days) || 7 : 7), notes: '', items: it, direct: dir }; });
    var f = fS[0], set = function (o) { fS[1](Object.assign({}, f, o)); };
    if (!cart.length) return html`<${UI.Empty} title="Nothing from the cart to order">Pick items in the cart first.</${UI.Empty}>`;
    var total = ERP.sum(Object.keys(f.items), function (it) { var x = f.items[it]; return (Number(x.qty) || 0) * (Number(x.rate) || 0) * (1 + (Number(x.gst) || 0) / 100); });
    var sched = {}; cart.forEach(function (g) { g.parts.forEach(function (pt) { var pl = f.direct[pt.prn] ? pt.project : 'STORE'; (sched[pl] = sched[pl] || []).push(ERP.q(pt.qty, g.item) + ' ' + ERP.iname(g.item) + (pl === 'STORE' ? ' (' + ERP.pname(S, pt.project) + ')' : '')); }); });
    var setIt = function (it, k, v) { var n = Object.assign({}, f.items); n[it] = Object.assign({}, n[it]); n[it][k] = numOnly(v); set({ items: n }); };
    var save = function (submit) { ctx.act(function (N) { var po = ERP.createPo(N, ctx.uid, Object.assign({}, f, { cmp: p.cmp || '' }), submit); ctx.later(function () { ctx.nav('po', { id: po.id }); }); return po.id + (submit ? ' sent for approval.' : ' saved as a draft.'); }); };
    return html`<${R.Fragment}>
      ${cmp ? html`<${UI.Banner} tone="ok">${'From ' + cmp.id + ', approved by Management: ' + ERP.SUPPLIERS[cmp.chosen].name + '. The approved rates are filled in.'}</${UI.Banner}>` : null}
      <div className="form">
        <${UI.Field} label="Supplier"><${UI.Sel} blank="Choose a supplier" value=${f.sup} onChange=${function (v) { set({ sup: v }); }} options=${Object.keys(ERP.SUPPLIERS).map(function (k) { return [k, ERP.SUPPLIERS[k].name]; })} /></${UI.Field}>
        <${UI.Field} label="Order date"><${UI.Inp} value=${ERP.d(ERP.TODAY, true)} onChange=${function () { }} /></${UI.Field}>
        <${UI.Field} label="Expected delivery"><${UI.Inp} type="date" value=${f.expected} onChange=${function (v) { set({ expected: v }); }} /></${UI.Field}>
      </div>
      <${UI.Card} title="Deliver straight to site" sub="Tick a PRN and all its material on this order goes straight to its site. Everything else goes to the central store." >
        <div style=${{ display: 'flex', flexDirection: 'column', gap: '8px' }}>${Object.keys(prns).map(function (k) { var on = !!f.direct[k]; return html`<label key=${k} className=${'check ' + (on ? 'on' : '')}><input type="checkbox" checked=${on} onChange=${function () { var d = Object.assign({}, f.direct); d[k] = !on; set({ direct: d }); }} /><span style=${{ flex: 1 }}><b>${k}</b> · ${ERP.pname(S, prns[k])}</span><span className="muted">${on ? 'Straight to ' + ERP.pname(S, prns[k]) : 'To central store'}</span></label>`; })}</div>
        <div style=${{ marginTop: '14px' }}><span className="lbl">Delivery schedule on this order</span>${Object.keys(sched).map(function (pl) { return html`<div key=${pl} style=${{ padding: '8px 0', borderBottom: '1px dashed var(--line)' }}><b>${ERP.pname(S, pl)}</b><small className="muted" style=${{ display: 'block' }}>${sched[pl].join(', ')} · received by ${pl === 'STORE' ? 'the central store (GRN)' : 'the site (Receive deliveries)'}</small></div>`; })}</div>
      </${UI.Card}>
      <${UI.Card} title="What to order" flush=${true}><${UI.Table} cols=${[{ k: 'i', label: 'Item', sub: 'code' }, { k: 'c', label: 'In cart', al: 'r' }, { k: 'fr', label: 'Free in store', al: 'r' }, { k: 'lp', label: 'Last paid', al: 'r' }, { k: 'q', label: 'Order qty', render: function (r) { return html`<${UI.Inp} num=${true} w="90px" label=${'Order quantity, ' + r.i} value=${f.items[r._it].qty} onChange=${function (v) { setIt(r._it, 'qty', v); }} />`; } }, { k: 'r', label: 'Rate (₹)', render: function (r) { return html`<${UI.Inp} num=${true} w="90px" label=${'Rate, ' + r.i} value=${f.items[r._it].rate} onChange=${function (v) { setIt(r._it, 'rate', v); }} />`; } }, { k: 'g', label: 'GST %', render: function (r) { return html`<${UI.Inp} num=${true} w="64px" label=${'GST, ' + r.i} value=${f.items[r._it].gst} onChange=${function (v) { setIt(r._it, 'gst', v); }} />`; } }, { k: 'a', label: 'Amount', al: 'r' }]}
        rows=${cart.map(function (g) { var x = f.items[g.item], a = (Number(x.qty) || 0) * (Number(x.rate) || 0) * (1 + (Number(x.gst) || 0) / 100); return { i: ERP.iname(g.item), code: g.item, c: ERP.q(g.total, g.item), fr: ERP.q(Math.max(0, ERP.storeRow(S, g.item).free), g.item), lp: ERP.inr(ERP.ITEMS[g.item].last), a: ERP.inr(a), _it: g.item, _key: g.item }; })} minw=${900} /></${UI.Card}>
      <${UI.Field} label="Note to the supplier"><${UI.Area} value=${f.notes} onChange=${function (v) { set({ notes: v }); }} /></${UI.Field}>
      <div className="gap" style=${{ justifyContent: 'flex-end' }}><span style=${{ flex: 1, minWidth: '200px' }}><b>${ERP.inr(total)}</b> <span className="muted">incl. GST · goes to the GM of the project it serves, then Management</span></span><${UI.Btn} onClick=${function () { ctx.back(); }}>Cancel</${UI.Btn}><${UI.Btn} onClick=${function () { save(false); }}>Save as draft</${UI.Btn}><${UI.Btn} kind="pri" onClick=${function () { save(true); }}>Send for approval</${UI.Btn}></div>
    </${R.Fragment}>`;
  };
  SCR.Pos = function () {
    var ctx = UI.use(), S = ctx.S, fS = useState('open'), all = S.pos.filter(function (po) { return ['GM', 'PM', 'SITE'].indexOf(ctx.role) < 0 || ERP.poProjects(S, po).some(function (x) { return ctx.sc.indexOf(x) >= 0; }); });
    var key = function (po) { return po.status === 'approved' && ERP.poRecv(po).full ? 'done' : 'open'; };
    var list = all.filter(function (po) { return fS[0] === 'all' || key(po) === fS[0]; });
    return html`<${R.Fragment}><${UI.Chips} items=${[{ label: 'Still to receive', n: all.filter(function (x) { return key(x) === 'open'; }).length, on: fS[0] === 'open', go: function () { fS[1]('open'); } }, { label: 'Fully received', n: all.filter(function (x) { return key(x) === 'done'; }).length, on: fS[0] === 'done', go: function () { fS[1]('done'); } }, { label: 'All', n: all.length, on: fS[0] === 'all', go: function () { fS[1]('all'); } }]} />
      <${UI.Card} flush=${true}><${UI.Table} cols=${[{ k: 'id', label: 'Order', kind: 'code', sub: 'sup' }, { k: 'to', label: 'Delivers to', sub: 'val' }, { k: 'due', label: 'Due' }, { k: 'rcv', label: 'Received', kind: 'bar' }, { k: 'st', label: 'State', kind: 'tag' }]} rows=${SCR.poRows(ctx, list)} nav=${ctx.nav} filters=${['st']} minw=${720} /></${UI.Card}></${R.Fragment}>`;
  };
  SCR.Po = function (p) {
    var ctx = UI.use(), S = ctx.S, po = S.pos.filter(function (x) { return x.id === p.id; })[0], docS = useState(false), rcvS = useState(null), selS = useState(-1);
    if (!po) return html`<${UI.Empty} title="No such order" />`;
    var st = ERP.poState(S, po), rec = ERP.poRecv(po), money = ctx.money('purchase'), I = ERP.ITEMS;
    var locStat = function (lc) { var o = 0, r = 0, n = 0, d = 0; Object.keys(lc.items).forEach(function (it) { o += lc.items[it] * I[it].rate; r += Math.min(lc.rcv[it] || 0, lc.items[it]) * I[it].rate; n++; if ((lc.rcv[it] || 0) >= lc.items[it]) d++; }); return { pct: ERP.pct(r, o), n: n, d: d }; };
    var canRcv = function (lc) { return po.status === 'approved' && Object.keys(lc.items).some(function (it) { return (lc.rcv[it] || 0) < lc.items[it]; }) && ((lc.place === 'STORE' && ctx.role === 'STORE') || (lc.place !== 'STORE' && ['SITE', 'PM'].indexOf(ctx.role) >= 0 && ctx.sc.indexOf(lc.place) >= 0)); };
    var sel = selS[0], locs = po.locs.filter(function (_, i) { return sel < 0 || i === sel; });
    var itemRows = []; locs.forEach(function (lc) { Object.keys(lc.items).forEach(function (it) { var o = lc.items[it], r = lc.rcv[it] || 0; itemRows.push({ i: ERP.iname(it), at: ERP.pname(S, lc.place), o: ERP.q(o, it), r: ERP.q(r, it), rTone: 'good', d: o - r ? ERP.q(o - r, it) : '—', dTone: o - r ? 'warn' : '', b: [ERP.pct(r, o), ERP.pct(r, o) + '%'], _key: lc.place + it }); }); });
    return html`<${R.Fragment}>
      <div className="gap"><${UI.Tag} tone=${st.tone}>${st.label}</${UI.Tag}><span className="sp" style=${{ flex: 1 }}></span><${UI.Btn} kind="sm" icon="eye" onClick=${function () { docS[1](true); }}>Purchase order document</${UI.Btn}>${SCR.poStatusDocs ? html`<${SCR.DocMenu} label="Download status" items=${SCR.poStatusDocs(ctx, po)} />` : null}${po.status === 'draft' && ctx.role === 'PROC' ? html`<${UI.Btn} kind="sm pri" onClick=${function () { ctx.act(function (N) { return ERP.submitPo(N, ctx.uid, po.id); }); }}>Send for approval</${UI.Btn}>` : null}</div>
      <${UI.KV} items=${[['Supplier', ERP.SUPPLIERS[po.sup].name], ['Placed', ERP.d(po.date, true), 'by ' + ERP.uname(S, po.by)], ['Expected', ERP.d(po.expected, true), po.status === 'approved' && po.expected < ERP.TODAY && !rec.full ? ERP.days(po.expected, ERP.TODAY) + ' days late' : ''], money ? ['Value incl. GST', ERP.inr(ERP.poValue(po)), 'basic ' + ERP.inr(ERP.poBasic(po))] : null, ['Received', rec.pct + '%', po.locs.length + (po.locs.length === 1 ? ' location' : ' locations')]]} />
      <${UI.Card} title="Received by location" sub="Click a location to see only its items. Click it again for all.">
        <div className="cards">${po.locs.map(function (lc, i) { var s = locStat(lc), on = sel === i; return html`<button key=${lc.place} type="button" className="dcard" style=${on ? { borderColor: 'var(--brand)', background: 'var(--brand-soft)' } : null} aria-pressed=${on ? 'true' : 'false'} onClick=${function () { selS[1](on ? -1 : i); }}>
          <span className="h"><b>${ERP.pname(S, lc.place)}</b><${UI.Tag} tone=${s.d === s.n ? 'done' : s.pct ? 'attention' : 'neutral'}>${po.status !== 'approved' ? 'Not approved yet' : s.d === s.n ? 'Fully received' : s.pct ? 'Partly received' : 'Not received yet'}</${UI.Tag}></span>
          <small className="muted">${lc.place === 'STORE' ? 'Central store, then dispatched to sites' : 'Straight to site · signed by the site'}</small>
          <${UI.Bar} pct=${s.pct} cls="ok" label=${s.pct + '% received · ' + s.d + ' of ' + s.n + ' items complete'} /></button>`; })}</div>
        ${po.locs.some(canRcv) ? html`<div className="gap" style=${{ marginTop: '12px' }}>${po.locs.filter(canRcv).map(function (lc) { return html`<${UI.Btn} key=${lc.place} kind="pri" onClick=${function () { rcvS[1](lc.place); }}>${'Receive at ' + ERP.pname(S, lc.place)}</${UI.Btn}>`; })}</div>` : null}
      </${UI.Card}>
      <${UI.Card} title=${sel < 0 ? 'All items on this order' : 'Items for ' + ERP.pname(S, po.locs[sel].place)} flush=${true}><${UI.Table} cols=${[{ k: 'i', label: 'Item', sub: 'at' }, { k: 'o', label: 'Ordered', al: 'r' }, { k: 'r', label: 'Received', al: 'r' }, { k: 'd', label: 'To receive', al: 'r' }, { k: 'b', label: '', kind: 'bar' }]} rows=${itemRows} minw=${620} /></${UI.Card}>
      <div className="row">
        <${UI.Card} title="Deliveries received" sub="Each delivery against this order has its GRN" flush=${true}><${UI.Table} cols=${[{ k: 'doc', label: 'GRN', kind: 'code' }, { k: 'date', label: 'Date' }, { k: 'at', label: 'Where' }, { k: 'what', label: 'What came' }, { k: 'by', label: 'By' }, { k: 'x', label: '', render: function (r) { return html`<${SCR.GrnPapers} doc=${r.doc} place=${r._place} />`; } }]} rows=${po.rcpts.slice().reverse().map(function (g) { return { _place: g.place, doc: g.doc, date: ERP.d(g.date), at: ERP.pname(S, g.place), what: Object.keys(g.items).map(function (it) { return ERP.q(g.items[it], it) + ' ' + ERP.iname(it); }).join(', '), by: ERP.uname(S, g.by), _key: g.doc }; })} empty="Nothing received yet." minw=${560} /></${UI.Card}>
        <${UI.Card} title="Approval"><${UI.ChainView} S=${S} type="PO" doc=${po} /></${UI.Card}>
      </div>
      ${rcvS[0] ? html`<${SCR.ReceiveForm} po=${po} place=${rcvS[0]} onClose=${function () { rcvS[1](null); }} />` : null}
      ${docS[0] ? html`<${UI.Modal} wide=${true} title=${'Purchase order ' + po.id} sub="With its delivery schedule. Each location receives its own quantity." onClose=${function () { docS[1](false); }}>
        <div className="paper">
          <div style=${{ display: 'flex', justifyContent: 'space-between', gap: '16px', borderBottom: '2px solid #141414', paddingBottom: '10px' }}><div><h2>AJ Power Solutions</h2><div>Hyderabad branch · Electrical contracting</div></div><div style=${{ textAlign: 'right' }}><b>PURCHASE ORDER</b><div>${po.id}</div><div>${ERP.d(po.date, true)}</div></div></div>
          <div style=${{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '14px', margin: '14px 0' }}><div><b>Supplier</b><div>${ERP.SUPPLIERS[po.sup].name}</div><div>GSTIN ${ERP.SUPPLIERS[po.sup].gstin}</div></div><div><b>Against</b><div>${po.cmp || 'Direct order'}</div></div><div><b>Delivery</b><div>Expected by ${ERP.d(po.expected, true)}</div><div>${po.locs.length} ${po.locs.length === 1 ? 'location' : 'locations'}</div></div></div>
          <div className="pt h" style=${{ gridTemplateColumns: '30px 1fr 80px 80px 50px 100px' }}><span>Sl</span><span>Item</span><span style=${{ textAlign: 'right' }}>Qty</span><span style=${{ textAlign: 'right' }}>Rate</span><span style=${{ textAlign: 'right' }}>GST</span><span style=${{ textAlign: 'right' }}>Amount</span></div>
          ${po.lines.map(function (l, i) { return html`<div key=${i} className="pt" style=${{ gridTemplateColumns: '30px 1fr 80px 80px 50px 100px' }}><span>${i + 1}</span><span>${ERP.iname(l.item)}</span><span style=${{ textAlign: 'right' }}>${ERP.q(l.qty, l.item)}</span><span style=${{ textAlign: 'right' }}>${money ? ERP.inr(l.rate) : '—'}</span><span style=${{ textAlign: 'right' }}>${l.gst}%</span><span style=${{ textAlign: 'right' }}>${money ? ERP.inr(l.qty * l.rate * (1 + l.gst / 100)) : '—'}</span></div>`; })}
          ${money ? html`<div style=${{ textAlign: 'right', fontWeight: 700, fontSize: '14px', padding: '10px 0' }}>Total ${ERP.inr(ERP.poValue(po))}</div>` : null}
          <div style=${{ marginTop: '14px', fontWeight: 700, textTransform: 'uppercase', fontSize: '11px', letterSpacing: '.1em', borderBottom: '1.5px solid #141414', paddingBottom: '4px' }}>Delivery schedule</div>
          ${po.locs.map(function (lc, i) { return html`<div key=${lc.place} className="box"><b>${i + 1}. ${ERP.pname(S, lc.place)}</b><div style=${{ color: '#555' }}>${lc.place === 'STORE' ? 'Central store, then dispatched to sites' : 'Straight to site'}</div>${Object.keys(lc.items).map(function (it) { return html`<div key=${it} style=${{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px dotted #bbb', padding: '4px 0' }}><span>${ERP.iname(it)}</span><span>${ERP.q(lc.items[it], it)}</span></div>`; })}<div className="ack"><div>Received by (name)</div><div>Signature</div><div>Date</div></div></div>`; })}
          <div className="ack" style=${{ marginTop: '20px' }}><div>Prepared · Procurement</div><div>Approved · GM</div><div>Approved · Management</div></div>
        </div>
      </${UI.Modal}>` : null}
    </${R.Fragment}>`;
  };
  SCR.Suppliers = function () {
    var ctx = UI.use(), S = ctx.S, rep = ERP.runReport(S, ctx.uid, 'supplier', {});
    return html`<${UI.Card} flush=${true}><${UI.Table} cols=${rep.cols} rows=${rep.rows} minw=${620} /></${UI.Card}>`;
  };

  /* ---------------------------------------------------------------- Billing */
  /* ================================================================ billing
     Billing sees each project as an overview — contract, indented, billed, left to bill, its RA bills — and raises
     the next RA bill from it. The bill sheet shows, line by line: indented till date, the previous RA bill, billed
     till date, left to bill, and this bill. There is no ceiling: a line may be billed past what is indented, or
     past the contract; the sheet and the approvers see it flagged. */
  var bm = function (v) { return ERP.money(v); };
  var bq = function (n) { return ERP.num(Math.round(n * 1000) / 1000); };
  var billState = function (S, p) {
    var mine = S.bills.filter(function (b) { return b.project === p; }), open = mine.filter(function (b) { return ['draft', 'returned', 'pending'].indexOf(b.status) >= 0; })[0] || null;
    var next = Math.max.apply(null, [0].concat(mine.map(function (b) { return b.ra; }))) + 1;
    if (!open) return { k: 'ready', label: 'Ready for RA-' + next, tone: 'neutral', act: 'Raise RA-' + next, next: next };
    if (open.status === 'pending') return { k: 'pending', label: open.id + ' with approval', tone: 'info', bill: open, act: null, next: next };
    return { k: open.status, label: open.id + (open.status === 'returned' ? ' sent back' : ' draft'), tone: open.status === 'returned' ? 'stopped' : 'attention', bill: open, act: open.status === 'returned' ? 'Fix ' + open.id : 'Continue ' + open.id, next: open.ra };
  };
  SCR.billState = billState;
  var billSplit = function (x) {
    var c = x.contract || 1, b = Math.min(100, x.billed / c * 100), ind = Math.min(100, x.indVal / c * 100);
    return html`<span className="bl-bar" aria-hidden="true"><i className="bl-b" style=${{ width: b + '%' }}></i><i className="bl-i" style=${{ width: Math.max(0, ind - b) + '%' }}></i></span>`;
  };
  SCR.Billing = function () {
    var ctx = UI.use(), S = ctx.S, bill = ctx.role === 'BILL', ps = ctx.sc.map(function (p) { return ERP.proj(S, p); });
    var live = ps.filter(function (x) { return x.live; }), rest = ps.filter(function (x) { return !x.live; });
    var sum = function (k) { return ERP.sum(live, function (x) { return x[k]; }); }, left = sum('billable');
    var pend = S.bills.filter(function (b) { return b.status === 'pending' && ctx.sc.indexOf(b.project) >= 0; });
    var card = function (x) {
      var st = billState(S, x.id), lb = ERP.lastBill(S, x.id), open = function () { ctx.nav('billproj', { project: x.id }); };
      return html`<article key=${x.id} className="bl-card">
        <button type="button" className="bl-top" onClick=${open}><span className="t"><b>${x.name}</b><small>${x.client + ' · ' + (S.projects[x.id].clientWo || S.projects[x.id].wo)}</small></span><${UI.Tag} tone=${st.tone}>${st.label}</${UI.Tag}></button>
        <div className="bl-nums">
          <span><small>Contract</small><b>${bm(x.contract)}</b></span>
          <span><small>Billed till date</small><b>${bm(x.billed)}</b><em>${ERP.pct(x.billed, x.contract) + '% of contract'}</em></span>
          <span><small>Left to bill</small><b>${bm(x.billable)}</b><em>${x.inBill ? bm(x.inBill) + ' more in a bill' : 'indented, not billed'}</em></span>
        </div>
        ${billSplit(x)}
        <div className="bl-leg"><span><i className="bl-b"></i>${'Billed ' + ERP.pct(x.billed, x.contract) + '%'}</span><span><i className="bl-i"></i>${'Indented, not billed ' + Math.max(0, ERP.pct(x.indVal - x.billed, x.contract)) + '%'}</span><span className="sp"></span><span className="muted">${lb ? 'Last: ' + lb.id.split('/')[0] + ' on ' + ERP.d(lb.date) : 'No bill yet'}</span></div>
        <footer className="bl-f"><${UI.Btn} kind="sm" onClick=${open}>Overview</${UI.Btn}><span className="sp"></span>
          ${st.k === 'pending' ? html`<${UI.Btn} kind="sm" onClick=${function () { ctx.nav('bill', { id: st.bill.id }); }}>${'Open ' + st.bill.id.split('/')[0]}</${UI.Btn}>` : bill ? html`<${UI.Btn} kind="sm pri" icon=${st.k === 'ready' ? 'plus' : 'edit'} onClick=${function () { ctx.nav('billsheet', { project: x.id }); }}>${st.act}</${UI.Btn}>` : null}</footer>
      </article>`;
    };
    return html`<${R.Fragment}>
      <${UI.Tiles} items=${[{ label: 'Contract value', value: bm(sum('contract')), sub: live.length + ' projects with material moving' }, { label: 'Billed till date', value: bm(sum('billed')), sub: ERP.pct(sum('billed'), sum('contract')) + '% of the contracts' }, { label: 'Left to bill', value: bm(left), sub: 'indented, not billed or in a bill', tone: 'attention' }, { label: 'With approval', value: bm(ERP.sum(pend, function (b) { return ERP.billValue(S, b); })), sub: pend.map(function (b) { return b.id; }).join(', ') || 'nothing waiting', go: function () { ctx.nav('bills'); } }]} />
      <div className="bl-cards">${live.map(card)}</div>
      ${rest.length ? html`<${SCR.MiniList} title="Not billing yet" sub="No approved BOQ, so nothing is indented yet" max=${20} rows=${rest.map(function (x) { return { k: x.id, t: x.name, s: x.client, r: [ERP.STAGE[x.stage], 'neutral'], go: function () { ctx.nav('billproj', { project: x.id }); } }; })} />` : null}
    </${R.Fragment}>`;
  };

  /* one project, for billing: where the money stands, every RA bill, and line by line how far billing has got */
  SCR.BillProject = function (p) {
    var ctx = UI.use(), S = ctx.S, id = p.project, x = ERP.proj(S, id), pr = S.projects[id], st = billState(S, id), sh = ERP.billSheet(S, id);
    var bills = S.bills.filter(function (b) { return b.project === id; }).sort(function (a, b) { return b.ra - a.ra; });
    var act = ctx.role === 'BILL' && x.live && st.act ? html`<${UI.Btn} kind="pri" icon=${st.k === 'ready' ? 'plus' : 'edit'} onClick=${function () { ctx.nav('billsheet', { project: id }); }}>${st.act}</${UI.Btn}>` : null;
    return html`<${R.Fragment}>
      <div className="bl-head"><${UI.KV} items=${[['Client', x.client], ['Work order', pr.clientWo || pr.wo], ['GM', ERP.uname(S, pr.gm)], ['Site', pr.location || '—']]} />${act}</div>
      ${st.k === 'pending' ? html`<${UI.Banner} tone="info" act=${html`<${UI.Btn} kind="sm" onClick=${function () { ctx.nav('bill', { id: st.bill.id }); }}>Open it</${UI.Btn}>`}><b>${st.bill.id}</b>${' is with ' + ERP.desk(S, 'BILL', st.bill).who.map(function (u) { return ERP.uname(S, u); }).join(' or ') + '. The next bill can be raised once it is approved or sent back.'}</${UI.Banner}>` : null}
      <${UI.Tiles} items=${[{ label: 'Contract', value: bm(x.contract), sub: S.wo[id].length + ' work-order lines' }, { label: 'Indented till date', value: bm(x.indVal), sub: x.indPct + '% of the contract' }, { label: 'Billed till date', value: bm(x.billed), sub: ERP.pct(x.billed, x.contract) + '% · ' + sh.raised.length + (sh.raised.length === 1 ? ' bill raised' : ' bills raised') }, { label: 'Left to bill', value: bm(x.billable), sub: x.inBill ? bm(x.inBill) + ' more is in an open bill' : 'indented, not billed yet', tone: 'attention' }]} />
      ${x.live ? html`<${UI.Card} title="Billing so far" sub="The whole contract; dark is billed, light is indented but not billed yet"><div className="bl-wide">${billSplit(x)}<div className="bl-leg"><span><i className="bl-b"></i>${'Billed ' + bm(x.billed)}</span><span><i className="bl-i"></i>${'Indented, not billed ' + bm(Math.max(0, x.indVal - x.billed))}</span><span><i className="bl-n"></i>${'Not indented yet ' + bm(Math.max(0, x.contract - x.indVal))}</span></div></div></${UI.Card}>` : null}
      <${UI.Card} title="RA bills" sub="Newest first. Click one for its lines and approvals." flush=${true}><${SCR.BillTable} list=${bills} /></${UI.Card}>
      ${x.live ? html`<${UI.Card} title="Line by line" sub="Quantities, in each line's own unit" flush=${true}>
        <${UI.Table} tools=${false} cols=${[{ k: 'd', label: 'Line', sub: 'u' }, { k: 'c', label: 'Contract', al: 'r' }, { k: 'i', label: 'Indented till date', al: 'r' }, { k: 't', label: 'Billed till date', al: 'r' }, { k: 'l', label: 'Left to bill', al: 'r' }]}
          rows=${sh.lines.map(function (l) { return { d: l.ln + '. ' + l.desc, u: l.unit + ' · ' + ERP.inr(l.rate) + ' a ' + l.unit, c: bq(l.contract), i: bq(l.ind), t: bq(l.till), l: l.left > 0.0005 ? bq(l.left) : l.left < -0.0005 ? bq(-l.left) + ' over' : '—', lTone: l.left < -0.0005 ? 'bad' : l.left > 0.0005 ? 'warn' : '', _key: l.ln }; })} minw=${760} /></${UI.Card}>` : null}
    </${R.Fragment}>`;
  };

  /* Raise an RA bill: line, indented till date, the previous bill, billed till date, left to bill, this bill */
  SCR.BillSheet = function (p) {
    var ctx = UI.use(), S = ctx.S, id = p.project, sh = ERP.billSheet(S, id), draft = sh.bill, can = ctx.role === 'BILL' && !(sh.pending && !draft);
    var qS = useState(function () { var q = {}; sh.lines.forEach(function (l) { if (l.cur) q[l.item] = String(l.cur); }); return q; }), q = qS[0];
    var set = function (it, v) { var n = Object.assign({}, q); n[it] = v; qS[1](n); };
    var qty = function (l) { return Number(q[l.item]) || 0; };
    var prevName = sh.prev ? sh.prev.id.split('/')[0] : null, thisName = 'RA-' + sh.ra;
    var total = ERP.sum(sh.lines, function (l) { return qty(l) * l.rate; }), nLines = sh.lines.filter(function (l) { return qty(l) > 0; }).length;
    var flags = sh.lines.map(function (l) { return { l: l, f: ERP.billFlag(l, qty(l)) }; }).filter(function (x) { return x.f && qty(x.l) > 0; });
    var save = function (submit) { ctx.act(function (N) { var b = ERP.saveBill(N, ctx.uid, id, q, submit, draft ? draft.id : null); ctx.later(function () { ctx.nav('bill', { id: b.id }); }); return b.id + (submit ? ' sent for approval — to the project’s GM, then Management.' : ' saved as a draft.'); }); };
    var fill = function () { var n = {}; sh.lines.forEach(function (l) { if (l.left > 0.0005) n[l.item] = String(Math.round(l.left * 1000) / 1000); }); qS[1](n); };
    var inp = function (l) {
      var f = ERP.billFlag(l, qty(l));
      return html`<span className="bl-in"><input className=${'inp num' + (f && qty(l) > 0 ? (f.k === 'contract' ? ' bad' : ' warn') : '')} inputMode="decimal" placeholder="0" value=${q[l.item] || ''} aria-label=${thisName + ' quantity, line ' + l.ln} disabled=${!can} onChange=${function (e) { set(l.item, numOnly(e.target.value)); }} />
        ${f && qty(l) > 0 ? html`<small className=${f.k === 'contract' ? 'bad-t' : 'warn-t'}>${bq(f.by) + ' past the ' + (f.k === 'contract' ? 'contract' : 'indent')}</small>` : null}</span>`;
    };
    return html`<${R.Fragment}>
      ${sh.pending && !draft ? html`<${UI.Banner} tone="info" act=${html`<${UI.Btn} kind="sm" onClick=${function () { ctx.nav('bill', { id: sh.pending.id }); }}>Open it</${UI.Btn}>`}><b>${sh.pending.id}</b> is with approval. The next bill can be raised once it is approved or sent back.</${UI.Banner}>` : null}
      ${draft && draft.status === 'returned' ? html`<${UI.Banner} tone="bad"><b>${draft.id + ' was sent back: '}</b>${draft.returnNote || ''}</${UI.Banner}>` : null}
      <div className="bl-sh-h"><div><span className="lbl">${draft ? 'Editing' : 'New bill'}</span><b>${thisName + ' · ' + ERP.pname(S, id)}</b><small className="muted">${S.clients[S.projects[id].client].name + (sh.prev ? ' · previous bill ' + sh.prev.id + ' on ' + ERP.d(sh.prev.date) : ' · first bill on this project')}</small></div>
        <span className="sp"></span>${can ? html`<${UI.Btn} kind="sm" onClick=${fill}>Fill what is left to bill</${UI.Btn}><${UI.Btn} kind="sm" onClick=${function () { qS[1]({}); }}>Clear</${UI.Btn}>` : null}</div>
      <div className="bl-sheet" role="table" aria-label=${thisName + ' bill sheet'}>
        <div className="bl-r bl-hd" role="row"><span role="columnheader">Line</span><span role="columnheader">Indented till date</span><span role="columnheader">${prevName ? 'Previous · ' + prevName : 'Previous bill'}</span><span role="columnheader">Billed till date</span><span role="columnheader">Left to bill</span><span role="columnheader" className="bl-this">${'This bill · ' + thisName}</span><span role="columnheader">Amount</span></div>
        ${sh.lines.map(function (l) { var qn = qty(l);
          return html`<div key=${l.ln} className=${'bl-r' + (qn > 0 ? ' on' : '')} role="row">
            <span className="bl-d" role="cell"><b>${l.ln + '. ' + l.desc}</b><small>${l.unit + ' · ' + ERP.inr(l.rate) + ' a ' + l.unit + ' · contract ' + bq(l.contract)}</small></span>
            <span role="cell" data-l="Indented till date">${bq(l.ind)}</span>
            <span role="cell" data-l=${prevName ? 'Previous · ' + prevName : 'Previous bill'} className=${l.prev ? '' : 'muted'}>${l.prev ? bq(l.prev) : '—'}</span>
            <span role="cell" data-l="Billed till date">${bq(l.till)}</span>
            <span role="cell" data-l="Left to bill" className=${l.left < -0.0005 ? 'bad-t' : l.left > 0.0005 ? 'warn-t' : 'muted'}>${l.left > 0.0005 ? bq(l.left) : l.left < -0.0005 ? bq(-l.left) + ' over' : '—'}</span>
            <span role="cell" data-l=${'This bill · ' + thisName} className="bl-this">${inp(l)}</span>
            <span role="cell" data-l="Amount" className=${qn > 0 ? '' : 'muted'}>${qn > 0 ? ERP.inr(qn * l.rate) : '—'}</span>
          </div>`; })}
      </div>
      ${can ? html`<div className="pk-bar bl-bar-f"><span className="bl-tot"><small>${thisName + ' · ' + nLines + (nLines === 1 ? ' line' : ' lines')}</small><b>${ERP.inr(total)}</b></span>
        ${flags.length ? html`<span className="warn-t bl-flags">${flags.length + (flags.length === 1 ? ' line goes' : ' lines go') + ' past ' + (flags.some(function (x) { return x.f.k === 'contract'; }) ? 'the indent or the contract' : 'what is indented') + ' — the approvers will see it'}</span>` : html`<span className="muted bl-flags">Goes to the project’s GM, then Management</span>`}
        <span className="sp"></span><${UI.Btn} disabled=${!nLines} onClick=${function () { save(false); }}>Save draft</${UI.Btn}><${UI.Btn} kind="pri" icon="send" disabled=${!nLines} onClick=${function () { save(true); }}>Send for approval</${UI.Btn}></div>` : null}
    </${R.Fragment}>`;
  };
  /* a bill's lines with the same columns, for the bill page and its approval */
  SCR.BillLines = function (p) {
    var S = p.S, b = p.bill, sh = ERP.billSheet(S, b.project, b.id), prevName = sh.prev ? sh.prev.id.split('/')[0] : null;
    var ls = sh.lines.filter(function (l) { return l.cur > 0; }), flags = ls.filter(function (l) { return ERP.billFlag(l, l.cur); });
    return html`<${R.Fragment}>
      ${flags.length && b.status !== 'raised' ? html`<${UI.Banner} tone="warn">${flags.length + (flags.length === 1 ? ' line is' : ' lines are') + ' billed past what is indented: ' + flags.map(function (l) { var f = ERP.billFlag(l, l.cur); return 'line ' + l.ln + ' by ' + bq(f.by) + ' ' + l.unit + (f.k === 'contract' ? ' (past the contract too)' : ''); }).join(', ') + '.'}</${UI.Banner}>` : null}
      <${UI.Card} title="Lines" sub=${'Quantities in each line’s unit · billed till date is every bill raised before ' + b.id.split('/')[0]} flush=${true}>
        <${UI.Table} tools=${false} cols=${[{ k: 'd', label: 'Line', sub: 'u' }, { k: 'i', label: 'Indented till date', al: 'r' }, { k: 'pv', label: prevName ? 'Previous · ' + prevName : 'Previous bill', al: 'r' }, { k: 't', label: 'Billed till date', al: 'r' }, { k: 'q', label: 'This bill', al: 'r' }, { k: 'a', label: 'Amount', al: 'r' }]}
          rows=${ls.map(function (l) { var f = ERP.billFlag(l, l.cur); return { d: l.ln + '. ' + l.desc, u: l.unit + ' · ' + ERP.inr(l.rate) + ' a ' + l.unit + (f ? ' · ' + bq(f.by) + ' past the ' + (f.k === 'contract' ? 'contract' : 'indent') : ''), i: bq(l.ind), pv: l.prev ? bq(l.prev) : '—', t: bq(l.till), q: bq(l.cur), qTone: f ? (f.k === 'contract' ? 'bad' : 'warn') : '', a: ERP.inr(l.cur * l.rate), _key: l.ln }; })} minw=${820} />
      </${UI.Card}>
    </${R.Fragment}>`;
  };
  SCR.Bills = function () {
    var ctx = UI.use(), all = ctx.S.bills.filter(function (b) { return ctx.sc.indexOf(b.project) >= 0; }), open = all.filter(function (b) { return b.status !== 'raised'; });
    var tS = useState(open.length ? 'open' : 'raised'), list = tS[0] === 'open' ? open : all.filter(function (b) { return b.status === 'raised'; }).sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    return html`<${R.Fragment}><${UI.Chips} items=${[{ label: 'Open', n: open.length, on: tS[0] === 'open', go: function () { tS[1]('open'); } }, { label: 'Raised to the client', n: all.length - open.length, on: tS[0] === 'raised', go: function () { tS[1]('raised'); } }]} />
      <${UI.Card} flush=${true} foot=${tS[0] === 'open' ? 'Drafts, bills sent back and bills with approval.' : 'Newest first. The RA bill register in Reports has every bill with its value.'}><${SCR.BillTable} list=${list} /></${UI.Card}></${R.Fragment}>`;
  };
  SCR.Bill = function (p) {
    var ctx = UI.use(), S = ctx.S, b = S.bills.filter(function (x) { return x.id === p.id; })[0];
    if (!b) return html`<${UI.Empty} title="No such bill" />`;
    var wo = S.wo[b.project];
    return html`<${R.Fragment}>
      <${UI.KV} items=${[['Project', ERP.pname(S, b.project)], ['Client', S.clients[S.projects[b.project].client].name], ['RA number', b.ra], ['Date', ERP.d(b.date, true)], ['Value', ERP.inr(ERP.billValue(S, b))]]} />
      <${SCR.BillLines} S=${S} bill=${b} />
      <${UI.Card} title="Approval"><${UI.ChainView} S=${S} type="BILL" doc=${b} /></${UI.Card}>
      ${ctx.role === 'BILL' && (b.status === 'draft' || b.status === 'returned') ? html`<div className="gap" style=${{ justifyContent: 'flex-end' }}><${UI.Btn} kind="pri" onClick=${function () { ctx.nav('billsheet', { project: b.project }); }}>Open on the bill sheet</${UI.Btn}></div>` : null}
    </${R.Fragment}>`;
  };
})(window);
