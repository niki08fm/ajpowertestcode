/* AJ Power ERP prototype — Reports & trends.
   The analysis page from v22, rebuilt on the live documents: Position, Cost and margin,
   Procurement and Material. Each tab reads top to bottom: headline numbers, the
   picture, then the rows behind it. Every chart and row opens the documents behind it.
   Who sees what: Management and GMs every tab; Procurement buying and material;
   the Store material; PM and Site material at their own sites, quantities only. */
(function (G) {
  var R = G.React, ERP = G.ERP, UI = G.UI, html = UI.html, SCR = G.SCR, AN = ERP.AN;
  var useState = R.useState;
  var L = function (v) { return Math.round(v / 1e3) / 100; };
  var TABS = { position: 'Position', money: 'Cost and margin', buying: 'Procurement', material: 'Material' };
  var FOR = { MGMT: ['position', 'money', 'buying', 'material'], GM: ['position', 'money', 'buying', 'material'], PROC: ['buying', 'material'], STORE: ['material'], PM: ['material'], SITE: ['material'] };
  SCR.TRENDS_FOR = FOR;

  var Position = function () {
    var ctx = UI.use(), S = ctx.S, sc = ctx.sc, go = function (t) { return function () { ctx.nav(t[0], t[1]); }; };
    var ps = sc.map(function (p) { return ERP.proj(S, p); }), stuck = AN.stuck(S, sc), age = AN.ageing(S, sc);
    var val = function (stage) { var r = stuck.filter(function (x) { return x.stage === stage; })[0]; return r ? r.v : 0; };
    var steps = AN.spine(S, sc).map(function (s) { return Object.assign({}, s, { go: go(s.go) }); });
    return html`<${R.Fragment}>
      <${UI.Tiles} items=${[
        { label: 'Order book', value: ERP.money(ERP.sum(ps, function (p) { return p.contract; })), sub: ps.length + ' projects · work orders in hand', go: go(['report', { id: 'portfolio' }]) },
        { label: 'Used at site, not billed', value: ERP.money(val('Used at site, not billed')), sub: 'at work-order rates', tone: val('Used at site, not billed') > 0 ? 'attention' : '', go: go(['report', { id: 'wip' }]) },
        { label: 'Approved, not ordered', value: ERP.money(val('Approved, not decided') + val('In the cart, not ordered')), sub: 'PRN lines still with Procurement', go: go(['report', { id: 'unordered' }]) },
        { label: 'Ordered, not received', value: ERP.money(val('Ordered, not received')), sub: 'with suppliers', go: go(['report', { id: 'pending' }]) }
      ]} />
      <${UI.Card} title="Material flow" sub="Every rupee of material moves left to right, valued at store rates. A big drop between two stages is material or money sitting still. Click a stage for its register."><${UI.Spine} steps=${steps} fmt=${ERP.money} /></${UI.Card}>
      <div className="half">
        <${UI.Card} title="How long documents have waited" sub="Open approvals, orders and challans, by age" act=${html`<${UI.Btn} kind="sm" onClick=${go(['report', { id: 'ageing' }])}>See all</${UI.Btn}>`}><${UI.Chart} groups=${age.groups} series=${age.types} unit="documents" title="Open documents by age" /></${UI.Card}>
        <${UI.Card} title="Where value is stuck" sub="Each row is a queue someone can move today" flush=${true}>
          <${UI.Table} tools=${false} cols=${[{ k: 'stage', label: 'Stage', sub: 'owner' }, { k: 'n', label: 'Docs', al: 'r' }, { k: 'v', label: 'Value', al: 'r' }]} rows=${stuck.map(function (r, i) { return { stage: r.stage, owner: r.owner, n: r.n, v: ERP.money(r.v), _go: r.go, _key: i }; })} nav=${ctx.nav} empty="Nothing is stuck." />
        </${UI.Card}>
      </div>
    </${R.Fragment}>`;
  };

  var Money = function () {
    var ctx = UI.use(), S = ctx.S, sc = ctx.sc, go = function (t) { return function () { ctx.nav(t[0], t[1]); }; };
    var ps = sc.map(function (p) { return ERP.proj(S, p); }).filter(function (p) { return p.live; });
    var b = ERP.sum(ps, function (p) { return p.billed; }), c = ERP.sum(ps, function (p) { return p.cost; });
    var mon = AN.monthlyPL(S, sc), runB = 0, runC = 0;
    var cum = mon.map(function (m) { runB += m.billed; runC += m.cost; return { label: m.label, values: [L(runB), L(runC)] }; });
    var heads = AN.expenseHeads(S, sc);
    return html`<${R.Fragment}>
      <${UI.Tiles} items=${[
        { label: 'Billed to clients', value: ERP.money(b), sub: 'raised RA bills', go: go(['report', { id: 'bills' }]) },
        { label: 'Cost to date', value: ERP.money(c), sub: 'material, labour and other', go: go(['report', { id: 'pl' }]) },
        { label: 'Margin so far', value: ERP.money(b - c), sub: ERP.pct(b - c, b) + '% of billed', tone: b - c < 0 ? 'stopped' : 'done', go: go(['report', { id: 'pl' }]) },
        { label: 'Used at site, not billed', value: ERP.money(ERP.sum(AN.wip(S, sc), function (w) { return w.val; })), sub: 'billing to catch up', go: go(['report', { id: 'wip' }]) }
      ]} />
      <div className="half">
        <${UI.Card} title="Billed and cost by month" sub="Billing arrives in RA bills; cost every month"><${UI.Chart} groups=${mon.map(function (m) { return { label: m.label, values: [L(m.billed), L(m.cost)] }; })} series=${['Billed', 'Cost']} unit="₹ lakh" title="Billed and cost by month" /></${UI.Card}>
        <${UI.Card} title="Running totals" sub="When cost runs above billing, the projects are funding the client"><${UI.Chart} groups=${cum} series=${['Billed so far', 'Cost so far']} unit="₹ lakh" title="Running totals" /></${UI.Card}>
      </div>
      <${UI.Card} title="Margin by project" sub="Click a project for its detail" flush=${true}>
        <${UI.Table} tools=${false} cols=${[{ k: 'n', label: 'Project', sub: 'c' }, { k: 'b', label: 'Billed', al: 'r' }, { k: 'mat', label: 'Material', al: 'r' }, { k: 'lab', label: 'Labour', al: 'r' }, { k: 'oth', label: 'Other', al: 'r' }, { k: 'm', label: 'Margin', al: 'r', sub: 'mp' }]}
          rows=${ps.map(function (p) { return { n: p.name, c: p.client, b: ERP.money(p.billed), mat: ERP.money(p.matCost), lab: ERP.money(p.lab), oth: ERP.money(p.oth), m: ERP.money(p.margin), mTone: p.margin < 0 ? 'bad' : 'good', mp: ERP.pct(p.margin, p.billed) + '% of billed', _go: ['project', { id: p.id }], _key: p.id }; })} nav=${ctx.nav} minw=${720} />
      </${UI.Card}>
      <div className="half">
        <${UI.Card} title="Where the cost went" sub="All live projects, ₹ lakh"><${UI.Chart} horizontal=${true} groups=${[{ label: 'Material', values: [L(ERP.sum(ps, function (p) { return p.matCost; }))] }, { label: 'Labour', values: [L(ERP.sum(ps, function (p) { return p.lab; }))] }, { label: 'Other site costs', values: [L(ERP.sum(ps, function (p) { return p.oth; }))] }]} title="Where the cost went" /></${UI.Card}>
        <${UI.Card} title="Site expenses by head" sub="Approved claims, ₹ thousand" act=${html`<${UI.Btn} kind="sm" onClick=${go(['report', { id: 'expenses' }])}>See all</${UI.Btn}>`}>${heads.length ? html`<${UI.Chart} horizontal=${true} groups=${heads.map(function (h) { return { label: h.cat, values: [Math.round(h.v / 100) / 10] }; })} title="Site expenses by head" />` : html`<${UI.Empty} title="No approved expenses yet" />`}</${UI.Card}>
      </div>
    </${R.Fragment}>`;
  };

  var Buying = function () {
    var ctx = UI.use(), S = ctx.S, go = function (t) { return function () { ctx.nav(t[0], t[1]); }; };
    var open = S.pos.filter(function (po) { return po.status === 'approved' && !ERP.poRecv(po).full; });
    var late = open.filter(function (po) { return po.expected < ERP.TODAY; });
    var left = ERP.sum(open, function (po) { var v = 0; po.locs.forEach(function (lc) { Object.keys(lc.items).forEach(function (it) { var q = lc.items[it] - (lc.rcv[it] || 0); if (q > 0) { var pl = po.lines.filter(function (l) { return l.item === it; })[0]; v += q * (pl ? pl.rate : 0); } }); }); return v; });
    var un = ERP.approvedLines(S).filter(function (x) { return x.s.toDecide + x.s.cart > 0; });
    var cats = AN.categorySpend(S), sups = AN.topSuppliers(S).filter(function (s) { return s.v > 0; });
    return html`<${R.Fragment}>
      <${UI.Tiles} items=${[
        { label: 'On order now', value: ERP.money(left), sub: open.length + ' orders still to arrive', go: go(['report', { id: 'pending' }]) },
        { label: 'Orders late', value: late.length, sub: late.length ? 'chase the supplier' : 'all on time', tone: late.length ? 'stopped' : 'done', go: go(['report', { id: 'pending' }]) },
        { label: 'Approved, not ordered', value: un.length + ' lines', sub: ERP.money(ERP.sum(un, function (x) { return (x.s.toDecide + x.s.cart) * ERP.ITEMS[x.l.item].last; })) + ' at last paid', go: go(['report', { id: 'unordered' }]) },
        { label: 'Bought so far', value: ERP.money(ERP.sum(cats, function (c) { return c.v; })), sub: 'all projects and the store', go: go(['report', { id: 'category' }]) }
      ]} />
      <div className="half">
        <${UI.Card} title="Ordered and received by month" sub="Basic value before GST"><${UI.Chart} groups=${AN.monthlyBuying(S)} series=${['Ordered', 'Received']} unit="₹ lakh" title="Ordered and received by month" /></${UI.Card}>
        <${UI.Card} title="Spend by category" sub="What has been bought, ₹ lakh" act=${html`<${UI.Btn} kind="sm" onClick=${go(['report', { id: 'category' }])}>See all</${UI.Btn}>`}><${UI.Chart} horizontal=${true} groups=${cats.map(function (c) { return { label: c.cat, values: [L(c.v)] }; })} title="Spend by category" /></${UI.Card}>
      </div>
      <div className="half">
        <${UI.Card} title="Suppliers by value received" sub="This year's orders, ₹ thousand" act=${html`<${UI.Btn} kind="sm" onClick=${go(['report', { id: 'supplier' }])}>See all</${UI.Btn}>`}>${sups.length ? html`<${UI.Chart} horizontal=${true} groups=${sups.map(function (s) { return { label: ERP.SUPPLIERS[s.sup].name, values: [Math.round(s.v / 100) / 10] }; })} title="Suppliers by value received" />` : html`<${UI.Empty} title="Nothing received yet" />`}</${UI.Card}>
        <${SCR.MiniList} title="Orders still to arrive" sub="Latest due first" all=${go(['report', { id: 'pending' }])} rows=${open.slice().sort(function (a, b) { return a.expected < b.expected ? -1 : 1; }).map(function (po) { var d = ERP.days(po.expected, ERP.TODAY); return { k: po.id, t: po.id + ' · ' + ERP.SUPPLIERS[po.sup].name, s: ERP.poRecv(po).pct + '% received · to ' + po.locs.map(function (l) { return ERP.pname(S, l.place); }).join(' + '), r: d > 0 ? d + ' days late' : 'due ' + ERP.d(po.expected), tone: d > 0 ? 'bad' : '', go: go(['po', { id: po.id }]) }; })} empty="Nothing on order" />
      </div>
    </${R.Fragment}>`;
  };

  var Material = function () {
    var ctx = UI.use(), S = ctx.S, money = ctx.money('stock'), pickS = useState(null);
    var rows = AN.stockEverywhere(S, ctx.uid), loc = AN.byLocation(S, ctx.uid), rep = ERP.runReport(S, ctx.uid, 'stockall', {});
    var name = function (p) { return p === 'STORE' ? 'Central store' : S.projects[p].name; };
    var store = rows.filter(function (r) { return r.place === 'STORE'; }), site = rows.filter(function (r) { return r.place !== 'STORE'; });
    var big = rows.slice().sort(function (a, b) { return b.val - a.val; }).slice(0, 8);
    var tiles = money ? [
      { label: 'Stock value', value: ERP.money(ERP.sum(rows, function (r) { return r.val; })), sub: 'everything in hand, at store rates' },
      { label: 'At the central store', value: ERP.money(ERP.sum(store, function (r) { return r.val; })), sub: store.length + ' item lines' },
      { label: 'At sites', value: ERP.money(ERP.sum(site, function (r) { return r.val; })), sub: site.length + ' item lines on ' + loc.filter(function (l) { return l.place !== 'STORE'; }).length + ' sites' },
      { label: 'Biggest single holding', value: big[0] ? ERP.money(big[0].val) : '—', sub: big[0] ? ERP.iname(big[0].item) + ' · ' + name(big[0].place) : '' }
    ] : [
      { label: 'Item lines in hand', value: rows.length, sub: 'at ' + loc.length + (loc.length === 1 ? ' site' : ' sites') },
      { label: 'Items running low', value: site.filter(function (r) { var x = S.siteStock[r.place][r.item]; return x && x.rx && r.q / x.rx < 0.15; }).length, sub: 'under 15% of what arrived' }
    ];
    return html`<${R.Fragment}>
      <${UI.Tiles} items=${tiles} />
      ${loc.length > 1 ? html`<div className="half">
        <${UI.Card} title="Where the material is" sub=${(money ? 'Value in hand by place, ₹ lakh' : 'Item lines in hand by place') + ' · click a place to list only its stock below'}><${UI.Chart} horizontal=${true} groups=${loc.map(function (l) { return { label: name(l.place), values: [money ? L(l.v) : l.n] }; })} title="Where the material is" picked=${pickS[0]} onPick=${pickS[1]} /></${UI.Card}>
        ${money ? html`<${UI.Card} title="Biggest holdings" sub="Item at a place, ₹ lakh"><${UI.Chart} horizontal=${true} groups=${big.map(function (r) { return { label: ERP.iname(r.item), sub: name(r.place), values: [L(r.val)] }; })} title="Biggest holdings" /></${UI.Card}>` : html`<span></span>`}
      </div>` : null}
      <${UI.Card} title="Stock everywhere" sub="Every item at every place you can see. Search an item to find where it is and how much." flush=${true} foot=${rep.foot}>
        <${UI.Table} cols=${rep.cols} rows=${rep.rows} nav=${ctx.nav} tools=${true} visual=${true} pick=${pickS[0]} onPick=${pickS[1]} minw=${720} empty="No stock in hand." />
      </${UI.Card}>
    </${R.Fragment}>`;
  };

  SCR.Trends = function (p) {
    var ctx = UI.use(), tabs = FOR[ctx.role] || ['material'], tS = useState(p.tab && tabs.indexOf(p.tab) >= 0 ? p.tab : tabs[0]), tab = tS[0];
    var Body = { position: Position, money: Money, buying: Buying, material: Material }[tab];
    return html`<${R.Fragment}>
      ${tabs.length > 1 ? html`<div className="tabbar" role="tablist" aria-label="Analysis">${tabs.map(function (t) { return html`<button key=${t} type="button" role="tab" aria-selected=${tab === t ? 'true' : 'false'} onClick=${function () { tS[1](t); }}>${TABS[t]}</button>`; })}</div>` : null}
      <${Body} key=${tab} />
    </${R.Fragment}>`;
  };
})(window);
