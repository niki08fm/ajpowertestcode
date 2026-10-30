/* AJ Power ERP prototype — desks, approvals, issues, Report center, projects, logins. */
(function (G) {
  var R = G.React, ERP = G.ERP, UI = G.UI, html = UI.html;
  var SCR = G.SCR = G.SCR || {};
  var useState = R.useState;

  /* ---------------------------------------------------------------- helpers */
  SCR.gof = function (ctx, ro) { return function (s, p) { return ro ? null : function () { ctx.nav(s, p || {}); }; }; };
  SCR.issueRows = function (ctx, list) {
    return list.map(function (i) { return { kind: [i.kind, i.tone], title: i.title, detail: i.detail, where: ERP.pname(ctx.S, i.project || 'STORE'), owner: ERP.OWNER[i.owner], age: ERP.dW(i.days), _go: i.go, _key: i.key }; });
  };
  SCR.ISSUE_COLS = [{ k: 'kind', label: 'Kind', kind: 'tag' }, { k: 'title', label: 'What', sub: 'detail' }, { k: 'where', label: 'Where' }, { k: 'owner', label: 'Who acts' }, { k: 'age', label: 'Age', al: 'r' }];
  SCR.IssueCard = function (p) {
    var ctx = UI.use(), all = p.list, list = p.limit ? all.slice(0, p.limit) : all;
    return html`<${UI.Card} title=${p.title || 'Needs attention'} sub=${all.length + (all.length === 1 ? ' open issue' : ' open issues') + ' · worked out live from the documents'} flush=${true}
      act=${p.limit && all.length > p.limit && !p.ro ? html`<${UI.Btn} kind="sm" onClick=${function () { ctx.nav('issues'); }}>All issues</${UI.Btn}>` : null}>
      <${UI.Table} cols=${SCR.ISSUE_COLS} rows=${SCR.issueRows(ctx, list)} nav=${p.ro ? null : ctx.nav} empty="No open issues." minw=${620} />
    </${UI.Card}>`;
  };
  /* A PRN row answers two questions in two columns, as in the real list: where is the approval, and where is
     the material. A third says how it stands against the BOQ estimate. */
  SCR.prnApproval = function (S, r) {
    if (r.status === 'draft') return ['Draft · not sent', 'neutral', ''];
    if (r.status === 'returned') { var ev = (r.chain && r.chain.events || []).filter(function (e) { return e.act === 'Sent back'; }).pop(); return ['Sent back', 'stopped', (ev ? 'by ' + ERP.uname(S, ev.by) + ': ' : '') + '“' + (r.returnNote || 'no reason given') + '”']; }
    if (r.status === 'pending') { var d = ERP.desk(S, 'PRN', r), n = ERP.days(r.chain.since, ERP.TODAY); return ['Waiting for approval', 'info', d.who.map(function (u) { return ERP.uname(S, u); }).join(' or ') + (r.chain.levels === 1 ? ' · project manager' : ' · level ' + r.chain.level + ' of 2') + (n > 0 ? ' · ' + ERP.dW(n) : '')]; }
    return ['Approved', 'done', ''];
  };
  SCR.prnAgainst = function (S, r) {
    if (r.replace) return ['Replacement · not on the BOQ', 'neutral'];
    var over = ERP.prnAskRows(S, r).filter(function (x) { return x.over > 0.0005; });
    if (!over.length) return ['Within estimate', 'neutral'];
    return [over.length + (over.length === 1 ? ' line' : ' lines') + ' past estimate', over.some(function (x) { return x.bad; }) ? 'stopped' : 'attention'];
  };
  SCR.prnRows = function (ctx, prns) {
    var S = ctx.S;
    return prns.map(function (r) {
      var st = ERP.prnState(S, r), ap = SCR.prnApproval(S, r), ok = r.status === 'approved', tot = 0, at = 0, road = 0;
      r.lines.forEach(function (l) { tot += l.qty; at += l.dlv; road += ERP.ls(l).onWay; });
      var lateBy = ERP.days(r.need, ERP.TODAY);
      return { id: r.id, by: 'by ' + ERP.uname(S, r.by), proj: ERP.pname(S, r.project), raised: ERP.d(r.raised), need: ERP.d(r.need), needSub: st.late ? ERP.dW(lateBy) + ' late' : '', needTone: st.late ? 'bad' : '', lines: r.lines.length,
        ap: [ap[0], ap[1]], apSub: ap[2], mat: ok ? [st.label, st.late ? 'attention' : st.tone] : ['Waits for approval', 'neutral'], matSub: ok ? ERP.num(at) + ' of ' + ERP.num(tot) + ' at site' + (road ? ' · ' + ERP.num(road) + ' on the road' : '') : '',
        ag: SCR.prnAgainst(S, r), pct: [st.pct, st.pct + '% at site'], st: [st.label, st.late ? 'attention' : st.tone], _go: ['prn', { id: r.id }], _key: r.id };
    });
  };
  SCR.PRN_COLS = [{ k: 'id', label: 'PRN', kind: 'code', sub: 'by' }, { k: 'proj', label: 'Project' }, { k: 'raised', label: 'Raised' }, { k: 'need', label: 'Needed by', sub: 'needSub' }, { k: 'lines', label: 'Lines', al: 'r' }, { k: 'ap', label: 'Approval', kind: 'tag', sub: 'apSub' }, { k: 'mat', label: 'Material', kind: 'tag', sub: 'matSub' }, { k: 'ag', label: 'Against estimate', kind: 'tag' }];
  SCR.PRN_COLS_SHORT = [{ k: 'id', label: 'PRN', kind: 'code', sub: 'by' }, { k: 'proj', label: 'Project' }, { k: 'need', label: 'Needed by', sub: 'needSub' }, { k: 'st', label: 'Where it is', kind: 'tag' }, { k: 'pct', label: 'At site', kind: 'bar' }];
  SCR.apRows = function (ctx, list, money) {
    var S = ctx.S;
    return list.map(function (a) { var d = ERP.desk(S, a.type, a.doc); return { id: a.id, type: ERP.TYPE[a.type], proj: ERP.pname(S, a.project), by: ERP.uname(S, a.by) + ' · ' + ERP.d(a.on), what: a.summary, amt: money(a) && a.amount != null ? ERP.money(a.amount) : '—', stage: [a.chain.levels > 1 ? 'Level ' + a.chain.level + ' of 2' : 'One signature', 'info'], with: 'with ' + d.who.map(function (u) { return ERP.uname(S, u); }).join(' or '), age: ERP.dW(a.days), ageTone: a.days > 2 ? 'bad' : '', _key: a.key, _a: a }; });
  };
  SCR.AP_COLS = [{ k: 'id', label: 'Document', kind: 'code', sub: 'type' }, { k: 'proj', label: 'Project', sub: 'by' }, { k: 'what', label: 'What' }, { k: 'amt', label: 'Amount', al: 'r' }, { k: 'stage', label: 'Stage', render: function (r) { return html`<span><${UI.Tag} tone="info">${r.stage[0]}</${UI.Tag}><small>${r.with}</small></span>`; } }, { k: 'age', label: 'Waiting', al: 'r' }];
  SCR.apMoney = function (ctx) { return function (a) { var r = ctx.role; return r === 'MGMT' || r === 'GM' || (a.type === 'EXPENSE' && (r === 'PM' || r === 'SITE')) || (a.type === 'BILL' && r === 'BILL') || ((a.type === 'PO' || a.type === 'COMPARISON') && r === 'PROC'); }; };

  /* ---------------------------------------------------------------- desks */
  var deskKpiOver = function (ctx, o) {
    var S = ctx.S, g = SCR.gof(ctx, o.ro), ps = o.sc.map(function (p) { return ERP.proj(S, p); }), live = ps.filter(function (p) { return p.live; });
    var b = ERP.sum(live, function (p) { return p.billed; }), c = ERP.sum(live, function (p) { return p.cost; }), lc = ERP.sum(live, function (p) { return p.contract; });
    var mine = ERP.mine(S, ctx.uid).length, iss = o.iss, stop = iss.filter(function (i) { return i.tone === 'stopped'; }).length;
    return html`<${UI.Tiles} items=${[
      { label: o.rk === 'GM' ? 'My projects' : 'Projects', value: ps.length, sub: live.length + ' moving · ' + (ps.length - live.length) + ' setting up', go: g('projects') },
      { label: 'Contract value', value: ERP.money(ERP.sum(ps, function (p) { return p.contract; })), sub: 'work orders received', go: g('report', { id: 'portfolio' }) },
      { label: 'Billed to clients', value: ERP.money(b), sub: ERP.pct(b, lc) + '% of moving contracts', go: g('report', { id: 'billable' }) },
      { label: 'Cost to date', value: ERP.money(c), sub: 'material, labour, other', go: g('report', { id: 'pl' }) },
      { label: 'Margin so far', value: ERP.money(b - c), sub: ERP.pct(b - c, b) + '% of billed', tone: b - c < 0 ? 'stopped' : 'done', go: g('report', { id: 'pl' }) },
    ]} />`;
  };
  SCR.ProjTable = function (p) {
    var ctx = UI.use(), S = ctx.S, money = ctx.money('cost'), iss = p.iss || ERP.issues(S);
    var rows = p.sc.map(function (id) { var x = ERP.proj(S, id), h = ERP.health(S, id, iss), n = iss.filter(function (i) { return i.project === id; }).length;
      return { name: x.name, client: x.client + ' · GM ' + ERP.uname(S, S.projects[id].gm), h: [h.label, h.tone], stage: ERP.STAGE[x.stage], ind: x.live ? [x.indPct, x.indPct + '% of BOQ indented · ' + x.sitePct + '% at site'] : [0, 'BOQ not approved yet'], bill: x.live ? [ERP.pct(x.billed, x.contract), ERP.money(x.billed) + ' of ' + ERP.money(x.contract)] : [0, ERP.money(x.contract) + ' · nothing billed'], margin: x.live ? ERP.money(x.margin) : '—', mp: x.live ? ERP.pct(x.margin, x.billed) + '% of billed' : '', marginTone: x.margin < 0 ? 'bad' : 'good', n: n || '—', nTone: n ? 'warn' : '', _go: ['project', { id: id }], _key: id }; });
    var cols = [{ k: 'name', label: 'Project', sub: 'client' }, { k: 'h', label: 'Health', render: function (r) { return html`<span><${UI.Tag} tone=${r.h[1]}>${r.h[0]}</${UI.Tag}><small>${r.stage}</small></span>`; } }, { k: 'ind', label: 'Material', kind: 'bar' }];
    if (money) cols.push({ k: 'bill', label: 'Billed', kind: 'bar' }, { k: 'margin', label: 'Margin', al: 'r', sub: 'mp' });
    cols.push({ k: 'n', label: 'Issues', al: 'r' });
    return html`<${UI.Card} title=${p.title} sub=${p.sub} flush=${true}><${UI.Table} cols=${cols} rows=${rows} nav=${p.ro ? null : ctx.nav} minw=${820} /></${UI.Card}>`;
  };
  SCR.DeptCards = function (p) {
    var ctx = UI.use(), S = ctx.S, sc = p.sc, iss = p.iss, g = SCR.gof(ctx, p.ro), inSc = function (x) { return sc.indexOf(x) >= 0; };
    var tone = function (owner) { var is = iss.filter(function (i) { return i.owner === owner; }); return is.some(function (i) { return i.tone === 'stopped'; }) ? ['Needs action', 'stopped'] : is.length ? ['Watch', 'attention'] : ['On track', 'done']; };
    var stage = function (st) { return sc.filter(function (x) { return ERP.proj(S, x).stage === st; }).length; };
    var prnW = S.prns.filter(function (r) { return r.status === 'pending' && inSc(r.project); }).length, back = S.prns.filter(function (r) { return r.status === 'returned' && inSc(r.project); }).length;
    var toSign = S.challans.filter(function (d) { return d.status !== 'done' && inSc(d.to); }).length, disp = ERP.dispatchable(S).filter(function (x) { return inSc(x.prn.project); }).length;
    var due = S.pos.filter(function (po) { return po.status === 'approved' && !ERP.poRecv(po).full; }), short = ERP.storeRows(S).filter(function (r) { return r.st.k === 'short'; }).length;
    var td = ERP.approvedLines(S).filter(function (x) { return inSc(x.prn.project) && x.s.toDecide > 0; }).length;
    var pj = sc.map(function (x) { return ERP.proj(S, x); });
    var card = function (k, t, owner, sub, lines) { var tn = tone(owner); return { k: k, t: t, tn: tn, sub: sub, lines: lines }; };
    var cards = [
      card('PLAN', 'Planning', 'PLAN', 'Work orders and BOQs', [['BOQ to prepare', stage('noWo') + stage('noBoq') + stage('boqDraft') + stage('returned')], ['BOQ with approval', stage('boqAppr')], ['Amendment due', stage('amend'), stage('amend') ? 'bad-t' : '']]),
      card('SITE', 'Site', 'SITE', 'PRNs, deliveries, expenses', [['PRNs waiting approval', prnW], ['PRNs sent back', back, back ? 'warn-t' : ''], ['Deliveries to receive', toSign, toSign ? 'warn-t' : '']]),
      card('STORE', 'Store', 'STORE', 'Dispatch, GRN, stock', [['Lines ready to dispatch', disp, disp ? 'warn-t' : ''], ['Supplier deliveries due', due.length + (due.filter(function (x) { return x.expected < ERP.TODAY; }).length ? ' · ' + due.filter(function (x) { return x.expected < ERP.TODAY; }).length + ' late' : '')], ['Short deliveries', S.challans.filter(function (d) { return d.status === 'short' && inSc(d.to); }).length]]),
      card('PROC', 'Procurement', 'PROC', 'Buying and stock', [['PRN lines to decide', td], ['Items short in store', short, short ? 'bad-t' : ''], ['Orders waiting approval', S.pos.filter(function (x) { return x.status === 'pending'; }).length]]),
      card('BILL', 'Billing', 'BILL', 'RA bills', ctx.money('billing') ? [['Left to bill', ERP.money(ERP.sum(pj, function (x) { return x.billable; })), 'warn-t'], ['In a bill, not raised', ERP.money(ERP.sum(pj, function (x) { return x.inBill; }))], ['Raised to date', ERP.money(ERP.sum(pj, function (x) { return x.billed; }))]] : [['Bills waiting', S.bills.filter(function (b) { return b.status === 'pending'; }).length]])
    ];
    return html`<${UI.Card} title="Departments" sub="Each opens that department’s own desk, read-only. The tag comes from the issues the department owns.">
      <div className="cards">${cards.map(function (c) { var inner = [html`<span key="h" className="h"><b>${c.t}</b><${UI.Tag} tone=${c.tn[1]}>${c.tn[0]}</${UI.Tag}></span>`, html`<small key="s" className="muted">${c.sub}</small>`].concat(c.lines.map(function (l, i) { return html`<span key=${i} className="l"><span>${l[0]}</span><span className=${l[2] || ''}>${l[1]}</span></span>`; }));
        var go = g('dept', { dept: c.k }); return go ? html`<button key=${c.k} type="button" className="dcard" onClick=${go}>${inner}</button>` : html`<div key=${c.k} className="dcard">${inner}</div>`; })}</div>
    </${UI.Card}>`;
  };
  var deskBars = function (ctx, o) {
    var S = ctx.S, aps = ERP.everyWaiting(S, ctx.uid), by = {};
    aps.forEach(function (a) { var d = ERP.desk(S, a.type, a.doc), k = d.who.join('|'); var x = by[k] || (by[k] = { who: d.who.map(function (u) { return ERP.uname(S, u); }).join(' or '), role: d.role, n: 0, old: 0 }); x.n++; x.old = Math.max(x.old, a.days); });
    var list = Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return b.old - a.old; }), max = Math.max.apply(null, list.map(function (x) { return x.n; }).concat([1]));
    return html`<${UI.Card} title="Where approvals are waiting" sub=${aps.length + ' documents · whose desk each one is on'} flush=${true}>
      <${UI.Bars} legend=${[['s1', 'All within 2 days'], ['s2', 'Something older than 2 days']]} rows=${list.map(function (x) { return { label: x.who, sub: x.role, segs: [{ cls: x.old > 2 ? 's2' : 's1', w: x.n / max * 100, tip: x.n + ' waiting' }], value: x.n + ' waiting', vsub: 'oldest ' + ERP.dW(x.old), vcls: x.old > 2 ? 'bad' : '', go: o.ro ? null : function () { ctx.nav('approvals', { tab: 'all' }); } }; })} />
    </${UI.Card}>`;
  };
  var mineCard = function (ctx, o) {
    var list = ERP.mine(ctx.S, ctx.uid);
    if (o.rk !== ctx.role) list = [];
    return html`<${UI.Card} title="Waiting on you" sub=${list.length ? 'Oldest first. Click to read and sign.' : 'Nothing needs your signature.'} flush=${true}
      act=${list.length ? html`<${UI.Btn} kind="sm" onClick=${function () { ctx.nav('approvals'); }}>Open approvals</${UI.Btn}>` : null}>
      <${UI.Table} cols=${SCR.AP_COLS.filter(function (c) { return c.k !== 'amt' || ctx.role === 'MGMT' || ctx.role === 'GM'; })} rows=${SCR.apRows(ctx, list.slice(0, 5), SCR.apMoney(ctx))} onRow=${function (r) { ctx.openAp(r._key); }} empty="Nothing is waiting on you." minw=${720} />
    </${UI.Card}>`;
  };
  var moneyCard = function (ctx, o) {
    var rep = ERP.runReport(ctx.S, ctx.uid, 'pl', {});
    return html`<${UI.Card} title="Billed and cost by month" sub="Lakh rupees, May to October 2026 · billing arrives in RA bills, cost every month"><${UI.Chart} groups=${rep.chart.groups} series=${rep.chart.series} title=${rep.chart.title} /></${UI.Card}>`;
  };
  var pmKpi = function (ctx, o) {
    var S = ctx.S, g = SCR.gof(ctx, o.ro), sc = o.sc, inSc = function (x) { return sc.indexOf(x) >= 0; };
    var late = S.prns.filter(function (r) { return inSc(r.project) && ERP.prnState(S, r).late; }).length, toSign = S.challans.filter(function (d) { return d.status !== 'done' && inSc(d.to); });
    var back = S.prns.filter(function (r) { return inSc(r.project) && r.status === 'returned'; }).length, ex = S.expenses.filter(function (e) { return inSc(e.project) && e.status === 'pending'; });
    var mine = o.rk === ctx.role ? ERP.mine(S, ctx.uid).length : 0, direct = S.pos.filter(function (po) { return po.status === 'approved' && po.locs.some(function (l) { return inSc(l.place) && Object.keys(l.items).some(function (it) { return (l.rcv[it] || 0) < l.items[it]; }); }); }).length;
    var items = [];
    if (o.rk === 'PM') items.push({ label: 'PRNs to approve', value: mine, sub: 'raised by your site teams', tone: mine ? 'attention' : '', go: g('approvals') });
    if (o.rk === 'SITE') { var w = S.prns.filter(function (r) { return inSc(r.project) && r.status === 'pending'; }); items.push({ label: 'PRNs waiting approval', value: w.length, sub: w.map(function (r) { return r.id; }).join(', ') || 'none', go: g('prns') }); }
    items.push({ label: 'Deliveries to receive', value: toSign.length + direct, sub: toSign.map(function (d) { return d.id; }).concat(direct ? [direct + ' from suppliers'] : []).join(', ') || 'none', tone: toSign.length + direct ? 'attention' : '', go: g('receive') });
    items.push({ label: 'PRNs past needed-by', value: late, sub: 'material not all at site', tone: late ? 'stopped' : '', go: g('prns') });
    items.push({ label: 'PRNs sent back', value: back, sub: 'fix and send again', tone: back ? 'attention' : '', go: g('prns') });
    if (o.rk === 'SITE') { var rq = o.rk === ctx.role ? ERP.mine(S, ctx.uid).filter(function (a) { return a.type === 'TRANSFER'; }).length : S.transfers.filter(function (t) { return t.status === 'pending' && inSc(t.from); }).length; items.push({ label: 'Requests to answer', value: rq, sub: 'material asked of your site', tone: rq ? 'attention' : '', go: g('requests') }); }
    items.push({ label: 'Expenses waiting', value: ERP.money(ERP.sum(ex, function (e) { return e.amt; })), sub: ex.length + ' with the GM', go: g('expenses') });
    return html`<${UI.Tiles} items=${items} />`;
  };
  var projCards = function (ctx, o) {
    var S = ctx.S, g = SCR.gof(ctx, o.ro), iss = o.iss;
    return html`<${UI.Card} title=${o.rk === 'SITE' ? 'Your site' : 'Your projects'} sub="Quantities only">
      <div className="cards">${o.sc.map(function (p) { var x = ERP.proj(S, p), h = ERP.health(S, p, iss), open = S.prns.filter(function (r) { return r.project === p && ['pending', 'approved'].indexOf(r.status) >= 0 && ERP.prnState(S, r).key !== 'site'; }).length, n = iss.filter(function (i) { return i.project === p; }).length;
        var inner = [html`<span key="h" className="h"><b>${x.name}</b><${UI.Tag} tone=${h.tone}>${h.label}</${UI.Tag}></span>`, html`<small key="s" className="muted">${x.client} · GM ${ERP.uname(S, S.projects[p].gm)}</small>`, html`<span key="a" className="l"><span>Material indented</span><span>${x.indPct}% of BOQ</span></span>`, html`<span key="b" className="l"><span>Open PRNs</span><span>${open}</span></span>`, html`<span key="c" className="l"><span>Issues</span><span className=${n ? 'warn-t' : ''}>${n}</span></span>`, html`<${UI.Bar} key="d" pct=${x.sitePct} cls="ok" label=${x.sitePct + '% of the BOQ is at site'} />`];
        var go = o.rk === 'PM' ? g('progress', { project: p }) : null; return go ? html`<button key=${p} type="button" className="dcard" onClick=${go}>${inner}</button>` : html`<div key=${p} className="dcard">${inner}</div>`; })}</div>
    </${UI.Card}>`;
  };
  var prnCard = function (ctx, o) {
    var prns = ctx.S.prns.filter(function (r) { return o.sc.indexOf(r.project) >= 0 && (r.status !== 'draft' || r.by === ctx.uid); });
    return html`<${UI.Card} title="Where every PRN is" sub="Draft → approval → procurement → store → on the way → at site" flush=${true}
      act=${o.ro ? null : html`<${UI.Btn} kind="sm" onClick=${function () { ctx.nav('prns'); }}>All PRNs</${UI.Btn}>`}>
      <${UI.Table} cols=${SCR.PRN_COLS_SHORT} rows=${SCR.prnRows(ctx, prns.slice(0, 8))} nav=${o.ro ? null : ctx.nav} minw=${640} /></${UI.Card}>`;
  };
  var siteStockCard = function (ctx, o) {
    var S = ctx.S, rows = [];
    o.sc.forEach(function (p) { Object.keys(S.siteStock[p]).forEach(function (it) { var x = S.siteStock[p][it]; if (!x.rx) return; var h = x.rx - x.iss; rows.push({ item: ERP.iname(it), proj: ERP.pname(S, p), hand: ERP.q(h, it), handTone: h ? '' : 'bad', use: [ERP.pct(x.iss, x.rx), ERP.pct(x.iss, x.rx) + '% used'], _h: h / (x.rx || 1) }); }); });
    rows.sort(function (a, b) { return a._h - b._h; });
    return html`<${UI.Card} title="Running low at site" sub="Least left first · quantities only" flush=${true} act=${o.ro ? null : html`<${UI.Btn} kind="sm" onClick=${function () { ctx.nav('sstock'); }}>Site stock</${UI.Btn}>`}>
      <${UI.Table} cols=${[{ k: 'item', label: 'Item', sub: 'proj' }, { k: 'hand', label: 'In hand', al: 'r' }, { k: 'use', label: 'Used', kind: 'bar' }]} rows=${rows.slice(0, 6)} minw=${420} /></${UI.Card}>`;
  };
  var planPipe = function (ctx, o) {
    var S = ctx.S, by = function (st) { return o.sc.filter(function (p) { return ERP.proj(S, p).stage === st; }); }, nm = function (a) { return a.map(function (p) { return S.projects[p].name; }).join(', ') || '—'; };
    var steps = [['No work order yet', 'noWo', 'attention'], ['Work order in', 'noBoq', 'attention'], ['BOQ being prepared', 'boqDraft', 'attention'], ['BOQ sent back', 'returned', 'stopped'], ['BOQ with approval', 'boqAppr', 'info'], ['Material moving', 'live', 'done'], ['Amendment due', 'amend', 'stopped']];
    return html`<${UI.Card} title="Where every project stands" sub="A BOQ has to be approved before a site can raise a PRN against it."><div className="pipe">${steps.map(function (x) { var a = by(x[1]), inner = [html`<span key="a" className="muted" style=${{ fontSize: '12.5px' }}>${x[0]}</span>`, html`<span key="b" className="n">${a.length}</span>`, html`<small key="c">${nm(a)}</small>`];
      var go = o.ro || !a.length ? null : x[1] === 'noWo' ? function () { ctx.nav(a.length === 1 ? 'site' : 'sites', a.length === 1 ? { id: a[0] } : {}); } : a.length === 1 ? function () { ctx.nav('boq', { project: a[0] }); } : function () { ctx.nav('boqs'); };
      return go ? html`<button key=${x[1]} type="button" className=${'pstep ' + x[2]} onClick=${go}>${inner}</button>` : html`<div key=${x[1]} className="pstep">${inner}</div>`; })}</div></${UI.Card}>`;
  };
  var planKpi = function (ctx, o) {
    var S = ctx.S, g = SCR.gof(ctx, o.ro), ps = o.sc.map(function (p) { return ERP.proj(S, p); }), c = function (st) { return ps.filter(function (p) { return p.stage === st; }).length; };
    return html`<${UI.Tiles} items=${[{ label: 'Projects', value: ps.length, sub: 'Hyderabad branch', go: g('sites') }, { label: 'BOQ to prepare', value: c('noBoq') + c('boqDraft'), tone: c('noBoq') + c('boqDraft') ? 'attention' : '', go: g('boqs') }, { label: 'BOQ with approval', value: c('boqAppr'), go: g('boqs') }, { label: 'Amendment due', value: c('amend'), tone: c('amend') ? 'stopped' : '', go: g('boqs') }, { label: 'Contract value', value: ERP.money(ERP.sum(ps, function (p) { return p.contract; })), sub: 'all work orders', go: g('sites') }]} />`;
  };
  var planTodo = function (ctx, o) {
    var S = ctx.S, rows = [];
    o.sc.forEach(function (p) { var x = ERP.proj(S, p), b = S.boqs[p];
      if (x.stage === 'amend') rows.push({ what: ['Amend the BOQ', 'stopped'], proj: x.name, doc: b.no, why: x.overLines + ' lines indented past the estimate', _go: ['boq', { project: p }], o: 0 });
      if (x.stage === 'noBoq' || x.stage === 'boqDraft') rows.push({ what: [b.status === 'returned' ? 'Fix and resend the BOQ' : 'Prepare the BOQ', 'attention'], proj: x.name, doc: S.projects[p].wo, why: S.wo[p].length + ' work order lines' + (b.returnNote ? ' · sent back: ' + b.returnNote : ''), _go: ['boq', { project: p }], o: 1 });
      if (x.stage === 'boqAppr') { var d = ERP.desk(S, 'BOQ', Object.assign(b, { _p: p })); rows.push({ what: ['With approval', 'info'], proj: x.name, doc: b.no, why: 'With ' + d.who.map(function (u) { return ERP.uname(S, u); }).join(' or ') + ' for ' + ERP.dW(ERP.days(b.chain.since, ERP.TODAY)) + ' — nothing for you to do', _go: ['boq', { project: p }], o: 2 }); }
    });
    rows.sort(function (a, b) { return a.o - b.o; });
    return html`<${UI.Card} title="Your to-do" sub="Most urgent first" flush=${true}><${UI.Table} cols=${[{ k: 'what', label: 'What', kind: 'tag' }, { k: 'proj', label: 'Project', sub: 'doc' }, { k: 'why', label: 'Why' }]} rows=${rows} nav=${o.ro ? null : ctx.nav} empty="Nothing to do." minw=${560} /></${UI.Card}>`;
  };
  var storeKpi = function (ctx, o) {
    var S = ctx.S, g = SCR.gof(ctx, o.ro), disp = ERP.dispatchable(S), due = S.pos.filter(function (po) { return po.status === 'approved' && po.locs.some(function (l) { return l.place === 'STORE' && Object.keys(l.items).some(function (it) { return (l.rcv[it] || 0) < l.items[it]; }); }); });
    var fol = S.challans.filter(function (d) { return (d.status === 'transit' && ERP.days(d.date, ERP.TODAY) >= 1) || d.status === 'part'; }), rows = ERP.storeRows(S);
    var sites = {}; disp.forEach(function (x) { sites[x.prn.project] = 1; });
    return html`<${UI.Tiles} items=${[{ label: 'Lines to dispatch', value: disp.length, sub: 'for ' + Object.keys(sites).length + (Object.keys(sites).length === 1 ? ' site' : ' sites'), tone: disp.length ? 'attention' : '', go: g('dispatch') }, { label: 'Supplier deliveries due', value: due.length, sub: due.filter(function (p) { return p.expected < ERP.TODAY; }).length + ' late', go: g('grn') }, { label: 'Challans to follow up', value: fol.length, sub: 'not received, or part received', tone: fol.length ? 'stopped' : '', go: g('challans') }, { label: 'Items out of stock', value: rows.filter(function (r) { return r.on <= 0; }).length, sub: 'none on the shelf', go: g('stock') }, ctx.money('stock') ? { label: 'Stock value', value: ERP.money(ERP.sum(rows, function (r) { return r.value; })), sub: 'at store rates', go: g('stock') } : null].filter(Boolean)} />`;
  };
  SCR.dispatchRows = function (ctx) {
    var S = ctx.S, by = {};
    ERP.dispatchable(S).forEach(function (x) { var k = x.prn.id; var r = by[k] || (by[k] = { prn: x.prn, items: [] }); r.items.push(ERP.q(x.s.aside, x.l.item) + ' ' + ERP.iname(x.l.item)); });
    return Object.keys(by).map(function (k) { var r = by[k], late = ERP.days(r.prn.need, ERP.TODAY); return { id: r.prn.id, proj: ERP.pname(S, r.prn.project), what: r.items.join(', '), need: ERP.d(r.prn.need), late: late > 0 ? late + ' days late' : '', needTone: late > 0 ? 'bad' : '', _p: r.prn.project, _n: r.prn.need, _key: k }; }).sort(function (a, b) { return a._n < b._n ? -1 : 1; });
  };
  var storeDispatch = function (ctx, o) {
    return html`<${UI.Card} title="Dispatch next" sub="Soonest needed first. Material set aside for a PRN goes before anything else." flush=${true}>
      <${UI.Table} cols=${[{ k: 'id', label: 'PRN', kind: 'code' }, { k: 'proj', label: 'Site' }, { k: 'what', label: 'Ready to send' }, { k: 'need', label: 'Needed by', sub: 'late' }]} rows=${SCR.dispatchRows(ctx)} onRow=${o.ro ? null : function (r) { ctx.nav('dispatchTo', { project: r._p }); }} empty="Nothing waiting to go out." minw=${600} /></${UI.Card}>`;
  };
  SCR.poRows = function (ctx, list) {
    var S = ctx.S, money = ctx.money('purchase');
    return list.map(function (po) { var st = ERP.poState(S, po), r = ERP.poRecv(po); return { id: po.id, sup: ERP.SUPPLIERS[po.sup].name, to: po.locs.map(function (l) { return l.place === 'STORE' ? 'Central store' : S.projects[l.place].name; }).join(' + '), val: money ? ERP.money(ERP.poValue(po)) : '', due: ERP.d(po.expected), st: [st.label, st.tone], rcv: [r.pct, r.pct + '% received'], _go: ['po', { id: po.id }], _key: po.id }; });
  };
  var poCard = function (ctx, o, list, title, sub) {
    return html`<${UI.Card} title=${title} sub=${sub} flush=${true}><${UI.Table} cols=${[{ k: 'id', label: 'Order', kind: 'code', sub: 'sup' }, { k: 'to', label: 'Delivers to', sub: 'val' }, { k: 'due', label: 'Due' }, { k: 'rcv', label: 'Received', kind: 'bar' }, { k: 'st', label: 'State', kind: 'tag' }]} rows=${SCR.poRows(ctx, list)} nav=${o.ro ? null : ctx.nav} empty="No orders." minw=${680} /></${UI.Card}>`;
  };
  SCR.DcTable = function (p) {
    var ctx = UI.use(), S = ctx.S;
    var rows = p.list.map(function (d) { var n = ERP.days(d.date, ERP.TODAY); return { id: d.id, from: ERP.pname(S, d.from), to: ERP.pname(S, d.to), date: ERP.d(d.date), lines: d.lines.length + (d.lines.length === 1 ? ' line' : ' lines'), st: [ERP.dcState(d).label, ERP.dcState(d).tone], sign: d.signedBy ? ERP.uname(S, d.signedBy) + ' · ' + ERP.d(d.signedAt) : '—', _go: ['challan', { id: d.id }], _key: d.id }; });
    var cols = [{ k: 'id', label: 'Challan', kind: 'code', sub: 'lines' }, { k: 'from', label: 'From' }, { k: 'to', label: 'To' }, { k: 'date', label: 'Sent' }, { k: 'st', label: 'State', kind: 'tag' }, { k: 'sign', label: 'Last received by' }];
    if (p.papers) cols.push({ k: 'x', label: '', render: function (r) { return html`<${SCR.DcPapers} id=${r.id} />`; } });
    return html`<${UI.Table} cols=${cols} rows=${rows} nav=${p.ro ? null : ctx.nav} filters=${p.filters} empty=${p.empty || 'No challans.'} minw=${700} />`;
  };
  var procKpi = function (ctx, o) {
    var S = ctx.S, g = SCR.gof(ctx, o.ro), td = ERP.approvedLines(S).filter(function (x) { return x.s.toDecide > 0; }), prns = {}; td.forEach(function (x) { prns[x.prn.id] = 1; });
    var short = ERP.storeRows(S).filter(function (r) { return r.st.k === 'short'; }).length, wait = S.pos.filter(function (p) { return p.status === 'pending'; }).length + S.cmps.filter(function (c) { return c.status === 'pending'; }).length;
    var late = S.pos.filter(function (p) { return p.status === 'approved' && p.expected < ERP.TODAY && !ERP.poRecv(p).full; }).length, month = ERP.sum(S.pos.filter(function (p) { return p.status === 'approved' && p.date.slice(0, 7) === ERP.TODAY.slice(0, 7); }), ERP.poValue);
    return html`<${UI.Tiles} items=${[{ label: 'PRN lines to decide', value: td.length, sub: 'on ' + Object.keys(prns).length + ' PRNs · store or buy', tone: td.length ? 'attention' : '', go: g('decide') }, { label: 'In the cart', value: ERP.cart(S).length, sub: 'items to order', go: g('cart') }, { label: 'Items short', value: short, sub: 'not covered by stock or orders', tone: short ? 'stopped' : '', go: g('stock', { flt: 'short' }) }, { label: 'Waiting approval', value: wait, sub: 'comparisons and orders', go: g('pos') }, { label: 'Orders late', value: late, sub: 'chase the supplier', tone: late ? 'attention' : '', go: g('pos') }, { label: 'Ordered this month', value: ERP.money(month), sub: 'approved orders, incl. GST', go: g('report', { id: 'purchase' }) }]} />`;
  };
  SCR.StockCheck = function (p) {
    var ctx = UI.use(), S = ctx.S, g = SCR.gof(ctx, p.ro);
    var rows = ERP.storeRows(S).filter(function (r) { return r.need > 0; }).map(function (r) {
      var need = r.need, fr = Math.max(0, Math.min(r.free, need)), od = Math.min(r.order, need - fr), sh = need - fr - od;
      return { label: ERP.iname(r.item), sub: ERP.q(need, r.item) + ' needed by open PRNs', segs: [{ cls: 's3', w: fr / need * 100, tip: ERP.q(fr, r.item) + ' free in store' }, { cls: 's1', w: od / need * 100, tip: ERP.q(od, r.item) + ' coming on orders' }, { cls: 's2', w: sh / need * 100, tip: ERP.q(sh, r.item) + ' short' }], value: r.st.label, vsub: sh ? ERP.q(sh, r.item) + ' short' : 'nothing short', vcls: r.st.k === 'short' ? 'bad' : r.st.k === 'enough' ? 'good' : '', go: g('stockItem', { item: r.item }) };
    });
    return html`<${UI.Card} title="Stock check for open PRNs" sub="For every item an open PRN still needs: what the store can give now, what is coming on orders, what is still short." flush=${true} foot="Click an item for where it is, what is coming and which PRNs want it.">
      <${UI.Bars} legend=${[['s3', 'Free in the store'], ['s1', 'Coming on orders'], ['s2', 'Still short']]} rows=${rows} /></${UI.Card}>`;
  };
  var billKpi = function (ctx, o) {
    var S = ctx.S, g = SCR.gof(ctx, o.ro), ps = o.sc.map(function (p) { return ERP.proj(S, p); }).filter(function (p) { return p.live; });
    var month = ERP.sum(S.bills.filter(function (b) { return b.status === 'raised' && b.date && b.date.slice(0, 7) === ERP.TODAY.slice(0, 7); }), function (b) { return ERP.billValue(S, b); });
    var pend = S.bills.filter(function (b) { return b.status === 'pending'; }), dr = S.bills.filter(function (b) { return b.status === 'draft'; });
    return html`<${UI.Tiles} items=${[{ label: 'Left to bill', value: ERP.money(ERP.sum(ps, function (p) { return p.billable; })), sub: 'indented, not yet in any bill', tone: 'attention', go: g('billing') }, { label: 'With approval', value: ERP.money(ERP.sum(pend, function (b) { return ERP.billValue(S, b); })), sub: pend.map(function (b) { return b.id; }).join(', ') || 'none', go: g('bills') }, { label: 'Draft bills', value: ERP.money(ERP.sum(dr, function (b) { return ERP.billValue(S, b); })), sub: dr.map(function (b) { return b.id; }).join(', ') || 'none', go: g('bills') }, { label: 'Raised this month', value: ERP.money(month), sub: 'October 2026', go: g('bills') }]} />`;
  };
  SCR.BillableBars = function (p) {
    var ctx = UI.use(), S = ctx.S, g = SCR.gof(ctx, p.ro), ps = p.sc.map(function (x) { return ERP.proj(S, x); }).filter(function (x) { return x.live; });
    return html`<${UI.Card} title="What can be billed, by project" sub="Each bar is the whole contract: what is billed, what is in a bill, and what is indented but not billed yet." flush=${true}>
      <${UI.Bars} legend=${[['s1', 'Billed'], ['s4', 'In a bill, not raised'], ['s3', 'Left to bill']]} rows=${ps.map(function (x) { var w = function (v) { return v / x.contract * 100; }; return { label: x.name, sub: x.client + ' · contract ' + ERP.money(x.contract), segs: [{ cls: 's1', w: w(x.billed), tip: 'Billed ' + ERP.money(x.billed) }, { cls: 's4', w: w(x.inBill), tip: 'In a bill ' + ERP.money(x.inBill) }, { cls: 's3', w: w(x.billable), tip: 'Billable ' + ERP.money(x.billable) }], value: ERP.money(x.billable), vsub: 'billable now', vcls: 'warn', go: g('billsheet', { project: x.id }) }; })} /></${UI.Card}>`;
  };
  SCR.BillTable = function (p) {
    var ctx = UI.use(), S = ctx.S;
    var rows = p.list.map(function (b) { var st = { draft: ['Draft · not sent', 'neutral'], pending: b.status === 'pending' ? ['Waiting · ' + ERP.desk(S, 'BILL', b).who.map(function (u) { return ERP.uname(S, u); }).join(' or '), 'info'] : null, raised: ['Raised to the client', 'done'], returned: ['Sent back', 'stopped'] }[b.status]; return { id: b.id, proj: ERP.pname(S, b.project), date: ERP.d(b.date), val: ERP.money(ERP.billValue(S, b)), st: st, _go: ['bill', { id: b.id }], _key: b.id }; });
    return html`<${UI.Table} cols=${[{ k: 'id', label: 'Bill', kind: 'code' }, { k: 'proj', label: 'Project' }, { k: 'date', label: 'Date' }, { k: 'val', label: 'Value', al: 'r' }, { k: 'st', label: 'State', kind: 'tag' }]} rows=${rows} nav=${p.ro ? null : ctx.nav} empty="No bills." minw=${560} />`;
  };

  /* ---------------------------------------------------------------- compact desk parts
     A desk is a home screen, not a report: up to 4 action tiles, then two short lists
     (5 rows at most, one line each) that open the full page. Analysis lives on its own pages. */
  SCR.MiniList = function (p) {
    var ctx = UI.use(), rows = p.rows.slice(0, p.max || 5), total = p.total != null ? p.total : p.rows.length;
    var act = p.all && !p.ro ? html`<${UI.Btn} kind="sm" onClick=${p.all}>${total > rows.length ? 'See all ' + total : 'See all'}</${UI.Btn}>` : null;
    return html`<${UI.Card} title=${p.title} sub=${p.sub} flush=${true} act=${act}>
      ${rows.length ? html`<div className="mini">${rows.map(function (r, i) {
        var inner = [html`<span key="m" className="m"><b>${r.t}</b>${r.s ? html`<small>${r.s}</small>` : null}</span>`, r.r != null ? html`<span key="r" className="r">${Array.isArray(r.r) ? html`<${UI.Tag} tone=${r.r[1]}>${r.r[0]}</${UI.Tag}>` : html`<span className=${r.tone ? r.tone + '-t' : 'muted'}>${r.r}</span>`}</span>` : null];
        return r.go && !p.ro ? html`<button key=${r.k || i} type="button" className="mi" onClick=${r.go}>${inner}</button>` : html`<div key=${r.k || i} className="mi">${inner}</div>`;
      })}</div>` : html`<${UI.Empty} title=${p.empty || 'Nothing here'} />`}
    </${UI.Card}>`;
  };
  var sevOrder = { stopped: 0, attention: 1, info: 2, neutral: 3, done: 4 };
  var mgmtCues = function (ctx, o) {
    var S = ctx.S, g = SCR.gof(ctx, o.ro), ps = o.sc.map(function (p) { return ERP.proj(S, p); }), live = ps.filter(function (p) { return p.live; });
    var mine = o.rk === ctx.role ? ERP.mine(S, ctx.uid) : [], old = Math.max.apply(null, [0].concat(mine.map(function (a) { return a.days; })));
    var bad = o.sc.filter(function (p) { var t = ERP.health(S, p, o.allIss).tone; return t === 'stopped' || t === 'attention'; });
    var b = ERP.sum(live, function (p) { return p.billed; }), c = ERP.sum(live, function (p) { return p.cost; });
    return html`<${UI.Tiles} items=${[
      { label: 'To sign', value: mine.length, sub: mine.length ? 'oldest waiting ' + ERP.dW(old) : 'nothing waiting on you', tone: old > 2 ? 'stopped' : mine.length ? 'attention' : '', go: g('approvals') },
      { label: 'Projects needing attention', value: bad.length + ' of ' + ps.length, sub: bad.map(function (p) { return S.projects[p].name; }).join(', ') || 'all on track', tone: bad.length ? 'attention' : 'done', go: g('projects') },
      { label: 'Left to bill', value: ERP.money(ERP.sum(live, function (p) { return p.billable; })), sub: 'indented, not billed or in a bill', go: g('report', { id: 'billable' }) },
      (function () { var t = ERP.MG ? ERP.MG.money(S, o.sc, '2026-04', ERP.TODAY.slice(0, 7)).total : { margin: b - c, billed: b }; return { label: 'Margin this year, before labour', value: ERP.money(t.margin), sub: ERP.pct(t.margin, t.billed) + '% of billed since April', tone: t.margin < 0 ? 'stopped' : 'done', go: g('fin') }; })()
    ]} />`;
  };
  var mineMini = function (ctx, o) {
    var S = ctx.S, list = o.rk === ctx.role ? ERP.mine(S, ctx.uid) : [], money = SCR.apMoney(ctx);
    return html`<${SCR.MiniList} title="Waiting on you" sub="Oldest first · opens to read and sign" ro=${o.ro} all=${function () { ctx.nav('approvals'); }} empty="Nothing needs your signature"
      rows=${list.map(function (a) { return { k: a.key, t: a.id + ' · ' + ERP.pname(S, a.project), s: (money(a) && a.amount != null ? ERP.money(a.amount) + ' · ' : '') + a.summary, r: ERP.dW(a.days), tone: a.days > 2 ? 'bad' : '', go: function () { ctx.openAp(a.key); } }; })} />`;
  };
  var projMini = function (ctx, o) {
    var S = ctx.S, rows = o.sc.map(function (p) { var x = ERP.proj(S, p), h = ERP.health(S, p, o.allIss); return { k: p, h: h, t: x.name, s: ERP.STAGE[x.stage] + (x.live ? ' · ' + x.indPct + '% of BOQ indented' : '') + ' · GM ' + ERP.uname(S, S.projects[p].gm), r: [h.label, h.tone], go: function () { ctx.nav('project', { id: p }); } }; });
    rows.sort(function (a, b) { return sevOrder[a.h.tone] - sevOrder[b.h.tone]; });
    return html`<${SCR.MiniList} title=${o.rk === 'GM' ? 'My projects' : 'Projects'} sub="Worst first · opens the project" ro=${o.ro} all=${function () { ctx.nav('projects'); }} rows=${rows} />`;
  };
  var issueMini = function (title, skip) {
    return function (ctx, o) {
      var list = skip ? o.iss.filter(function (i) { return skip.indexOf(i.kind) < 0; }) : o.iss;
      return html`<${SCR.MiniList} title=${title} sub=${list.length ? 'Worked out live from the documents' : ''} ro=${o.ro} all=${function () { ctx.nav('issues'); }} total=${o.iss.length} empty="No open issues"
        rows=${list.map(function (i) { return { k: i.key, t: i.title, s: i.kind + ' · ' + ERP.pname(ctx.S, i.project || 'STORE'), r: ERP.dW(i.days), tone: i.tone === 'stopped' ? 'bad' : '', go: i.go ? function () { ctx.nav(i.go[0], i.go[1]); } : null }; })} />`;
    };
  };
  var siteCues = function (ctx, o) {
    var S = ctx.S, g = SCR.gof(ctx, o.ro), inSc = function (x) { return o.sc.indexOf(x) >= 0; };
    var late = S.prns.filter(function (r) { return inSc(r.project) && ERP.prnState(S, r).late; }).length;
    var toSign = S.challans.filter(function (d) { return d.status !== 'done' && inSc(d.to); }).length + S.pos.filter(function (po) { return po.status === 'approved'; }).reduce(function (n, po) { return n + po.locs.filter(function (l) { return inSc(l.place) && Object.keys(l.items).some(function (it) { return (l.rcv[it] || 0) < l.items[it]; }); }).length; }, 0);
    var fix = S.prns.filter(function (r) { return inSc(r.project) && (r.status === 'returned' || (r.status === 'draft' && r.by === ctx.uid)); }).length;
    var mine = o.rk === ctx.role ? ERP.mine(S, ctx.uid) : [];
    var items = [];
    if (o.rk === 'PM') items.push({ label: 'PRNs to approve', value: mine.filter(function (a) { return a.type === 'PRN'; }).length, sub: 'raised by your site teams', tone: mine.length ? 'attention' : '', go: g('approvals') });
    items.push({ label: 'Deliveries to receive', value: toSign, sub: 'challans and supplier deliveries', tone: toSign ? 'attention' : '', go: g('receive') });
    items.push({ label: 'PRNs past needed-by', value: late, sub: 'material not all at site', tone: late ? 'stopped' : '', go: g('prns') });
    items.push({ label: 'Drafts and sent back', value: fix, sub: 'finish and send', tone: fix ? 'attention' : '', go: g('prns') });
    if (o.rk === 'KEEPER') { items = items.filter(function (t) { return t.label === 'Deliveries to receive'; }); var held = 0; o.sc.forEach(function (p) { held += ERP.people(S, p).filter(function (r) { return r.items > 0; }).length; }); var wk = (S.issues || []).filter(function (d) { return inSc(d.project) && ERP.days(d.date, ERP.TODAY) <= 7; }); items.push({ label: 'Issued this week', value: wk.filter(function (d) { return d.kind === 'issue'; }).length, sub: 'issue slips', go: g('issue') }); items.push({ label: 'People holding material', value: held, sub: 'take back when work is done', go: g('people') }); }
    if (o.rk === 'SITE' || o.rk === 'KEEPER') { var rq = mine.filter(function (a) { return a.type === 'TRANSFER'; }).length, ds = S.transfers.filter(function (t) { return inSc(t.from) && t.status === 'accepted'; }).length; items.push({ label: 'Send to another site', value: rq + ds, sub: rq + ' to answer · ' + ds + ' to dispatch', tone: rq + ds ? 'attention' : '', go: g('requests') }); }
    return html`<${UI.Tiles} items=${items} />`;
  };
  var prnMini = function (ctx, o) {
    var S = ctx.S, rank = function (r, st) { return r.status === 'returned' ? 0 : r.status === 'draft' ? 1 : st.late ? 2 : 3; };
    var rows = S.prns.filter(function (r) { return o.sc.indexOf(r.project) >= 0 && (r.status !== 'draft' || r.by === ctx.uid) && ERP.prnState(S, r).key !== 'site'; })
      .map(function (r) { var st = ERP.prnState(S, r); return { k: r.id, _o: rank(r, st), _n: r.need, t: r.id + ' · needed ' + ERP.d(r.need), s: r.lines.length + (r.lines.length === 1 ? ' line' : ' lines') + ' · ' + ERP.pname(S, r.project), r: [st.label.split(' · ')[0], st.late ? 'stopped' : st.tone], go: function () { ctx.nav('prn', { id: r.id }); } }; })
      .sort(function (a, b) { return a._o - b._o || (a._n < b._n ? -1 : 1); });
    return html`<${SCR.MiniList} title="My open PRNs" sub="Needs you first, then soonest needed" ro=${o.ro} all=${function () { ctx.nav('prns'); }} rows=${rows} empty="No open PRNs" />`;
  };
  var storeCues = function (ctx, o) {
    var S = ctx.S, g = SCR.gof(ctx, o.ro), disp = ERP.dispatchable(S), sites = {}; disp.forEach(function (x) { sites[x.prn.project] = 1; });
    var due = S.pos.filter(function (po) { return po.status === 'approved' && po.locs.some(function (l) { return l.place === 'STORE' && Object.keys(l.items).some(function (it) { return (l.rcv[it] || 0) < l.items[it]; }); }); });
    var fol = S.challans.filter(function (d) { return (d.status === 'transit' && ERP.days(d.date, ERP.TODAY) >= 1) || d.status === 'part'; }), out = ERP.storeRows(S).filter(function (r) { return r.on <= 0; }).length;
    return html`<${UI.Tiles} items=${[{ label: 'Lines to dispatch', value: disp.length, sub: 'for ' + Object.keys(sites).length + (Object.keys(sites).length === 1 ? ' site' : ' sites'), tone: disp.length ? 'attention' : '', go: g('dispatch') }, { label: 'Supplier deliveries due', value: due.length, sub: due.filter(function (p) { return p.expected < ERP.TODAY; }).length + ' late', go: g('grn') }, { label: 'Challans to follow up', value: fol.length, sub: 'not received after a day, or part received', tone: fol.length ? 'stopped' : '', go: g('challans') }, { label: 'Items out of stock', value: out, sub: 'nothing on the shelf', tone: out ? 'attention' : '', go: g('stock') }]} />`;
  };
  var dispatchMini = function (ctx, o) {
    return html`<${SCR.MiniList} title="Dispatch next" sub="Soonest needed first" ro=${o.ro} all=${function () { ctx.nav('dispatch'); }} empty="Nothing waiting to go out"
      rows=${SCR.dispatchRows(ctx).map(function (r) { return { k: r.id, t: r.id + ' · ' + r.proj, s: r.what, r: r.late || 'needed ' + r.need, tone: r.late ? 'bad' : '', go: function () { ctx.nav('dispatchTo', { project: r._p }); } }; })} />`;
  };
  var incomingMini = function (ctx, o) {
    var S = ctx.S, rows = [];
    S.pos.forEach(function (po) { if (po.status !== 'approved') return; po.locs.forEach(function (l) { if (l.place !== 'STORE') return; var left = Object.keys(l.items).filter(function (it) { return (l.rcv[it] || 0) < l.items[it]; }); if (!left.length) return; var late = ERP.days(po.expected, ERP.TODAY); rows.push({ k: po.id, _d: po.expected, t: po.id + ' · ' + ERP.SUPPLIERS[po.sup].name, s: left.map(function (it) { return ERP.q(l.items[it] - (l.rcv[it] || 0), it) + ' ' + ERP.iname(it); }).join(', '), r: late > 0 ? late + ' days late' : 'due ' + ERP.d(po.expected), tone: late > 0 ? 'bad' : '', go: function () { ctx.nav('po', { id: po.id }); } }); }); });
    rows.sort(function (a, b) { return a._d < b._d ? -1 : 1; });
    return html`<${SCR.MiniList} title="Coming from suppliers" sub="To the central store · earliest due first" ro=${o.ro} all=${function () { ctx.nav('grn'); }} rows=${rows} empty="Nothing due at the store" />`;
  };
  var procCues = function (ctx, o) {
    var S = ctx.S, g = SCR.gof(ctx, o.ro), td = ERP.approvedLines(S).filter(function (x) { return x.s.toDecide > 0; }), prns = {}; td.forEach(function (x) { prns[x.prn.id] = 1; });
    var short = ERP.storeRows(S).filter(function (r) { return r.st.k === 'short'; }).length, late = S.pos.filter(function (p) { return p.status === 'approved' && p.expected < ERP.TODAY && !ERP.poRecv(p).full; }).length;
    return html`<${UI.Tiles} items=${[{ label: 'PRN lines to decide', value: td.length, sub: 'on ' + Object.keys(prns).length + ' PRNs · store or buy', tone: td.length ? 'attention' : '', go: g('decide') }, { label: 'In the cart', value: ERP.cart(S).length, sub: 'items to compare or order', go: g('cart') }, { label: 'Items short', value: short, sub: 'not covered by stock or orders', tone: short ? 'stopped' : '', go: g('stock', { flt: 'short' }) }, { label: 'Orders late', value: late, sub: 'chase the supplier', tone: late ? 'attention' : '', go: g('pos') }]} />`;
  };
  var shortMini = function (ctx, o) {
    var S = ctx.S, rows = ERP.storeRows(S).filter(function (r) { return r.st.k === 'short'; }).sort(function (a, b) { return a.after - b.after; });
    return html`<${SCR.MiniList} title="Short in the store" sub="Not covered by the shelf or by orders" ro=${o.ro} all=${function () { ctx.nav('stock', { flt: 'short' }); }} empty="Nothing is short"
      rows=${rows.map(function (r) { return { k: r.item, t: ERP.iname(r.item), s: ERP.q(r.need, r.item) + ' needed · ' + ERP.q(Math.max(0, r.free), r.item) + ' free · ' + ERP.q(r.order, r.item) + ' on order', r: ERP.q(-r.after, r.item) + ' short', tone: 'bad', go: function () { ctx.nav('stockItem', { item: r.item }); } }; })} />`;
  };
  var todoMini = function (ctx, o) {
    var S = ctx.S, rows = [];
    o.sc.forEach(function (p) { var x = ERP.proj(S, p), b = S.boqs[p], go = function () { ctx.nav('boq', { project: p }); };
      var amP = ERP.amendPending(S, p), amR = (S.amendReqs || []).filter(function (a) { return a.project === p && a.status === 'returned'; })[0];
      if (amP) rows.push({ k: p + 'am', o: 2, t: amP.id + ' with the GM · ' + x.name, s: 'With ' + ERP.desk(S, 'AMEND', amP).who.map(function (u) { return ERP.uname(S, u); }).join(' or ') + ' · nothing for you to do', r: ERP.dW(ERP.days(amP.chain.since, ERP.TODAY)), go: function () { ctx.openAp('AMEND:' + amP.id); } });
      else if (amR && x.stage === 'amend') rows.push({ k: p + 'ar', o: 0, t: amR.id + ' sent back · ' + x.name, s: amR.returnNote || '', r: ['Sent back', 'stopped'], go: function () { ctx.nav('amend', { project: p }); } });
      else if (x.stage === 'amend') rows.push({ k: p, o: 0, t: 'Amend the BOQ · ' + x.name, s: x.overLines + ' lines indented past the estimate', r: ['Amend', 'stopped'], go: go });
      if (x.stage === 'noWo') rows.push({ k: p, o: 1, t: ((S.woDrafts || {})[p] ? 'Finish the work order (draft) · ' : 'Enter the work order · ') + x.name, s: S.clients[S.projects[p].client].name + ' · their WO ' + (S.projects[p].clientWo || '—'), r: ['To do', 'attention'], go: function () { ctx.nav('woForm', { project: p }); } });
      if (x.stage === 'noBoq' || x.stage === 'boqDraft' || x.stage === 'returned') rows.push({ k: p, o: x.stage === 'returned' ? 0 : 1, t: (b.status === 'returned' ? 'Fix and resend the BOQ · ' : 'Prepare the BOQ · ') + x.name, s: S.wo[p].length + ' work order lines' + (b.returnNote ? ' · sent back: ' + b.returnNote : ''), r: ['To do', 'attention'], go: go });
      if (x.stage === 'boqAppr') { var d = ERP.desk(S, 'BOQ', Object.assign(b, { _p: p })); rows.push({ k: p, o: 2, t: 'BOQ with approval · ' + x.name, s: 'With ' + d.who.map(function (u) { return ERP.uname(S, u); }).join(' or ') + ' · nothing for you to do', r: ERP.dW(ERP.days(b.chain.since, ERP.TODAY)), go: go }); }
    });
    rows.sort(function (a, b) { return a.o - b.o; });
    return html`<${SCR.MiniList} title="Your to-do" sub="Most urgent first" ro=${o.ro} all=${function () { ctx.nav('boqs'); }} rows=${rows} empty="Nothing to do" />`;
  };
  var billsMini = function (ctx, o) {
    var S = ctx.S, st = { draft: ['Draft', 'neutral'], pending: ['With approval', 'info'], raised: ['Raised', 'done'], returned: ['Sent back', 'stopped'] };
    var rows = S.bills.filter(function (b) { return o.sc.indexOf(b.project) >= 0 && b.status !== 'raised'; }).slice().sort(function (a, b) { return (b.date || '9') > (a.date || '9') ? 1 : -1; })
      .map(function (b) { return { k: b.id, t: b.id + ' · ' + ERP.pname(S, b.project), s: ERP.money(ERP.billValue(S, b)) + (b.date ? ' · ' + ERP.d(b.date) : ''), r: st[b.status], go: function () { ctx.nav('bill', { id: b.id }); } }; });
    return html`<${SCR.MiniList} title="Open RA bills" sub="Drafts, sent back and with approval · raised bills are under RA bills" ro=${o.ro} all=${function () { ctx.nav('bills'); }} rows=${rows} empty="No bill is open — every bill is raised." />`;
  };
  var billMini = function (ctx, o) {
    var S = ctx.S, ps = o.sc.map(function (x) { return ERP.proj(S, x); }).filter(function (x) { return x.live; }).sort(function (a, b) { return b.billable - a.billable; });
    return html`<${SCR.MiniList} title="Left to bill, by project" sub="Indented, not billed and not in a bill" ro=${o.ro} all=${function () { ctx.nav('billing'); }}
      rows=${ps.map(function (x) { return { k: x.id, t: x.name, s: 'Billed ' + ERP.money(x.billed) + ' of ' + ERP.money(x.contract) + (x.inBill ? ' · ' + ERP.money(x.inBill) + ' in a bill' : ''), r: ERP.money(x.billable), tone: x.billable > 0 ? 'warn' : '', go: function () { ctx.nav('billproj', { project: x.id }); } }; })} />`;
  };
  SCR.PortfolioTiles = function (p) {
    var ctx = UI.use(); return deskKpiOver(ctx, { sc: p.sc, rk: ctx.role, ro: false, iss: ERP.myIssues(ctx.S, ctx.uid), noAct: true });
  };

  /* Each widget: [id, name in Customize, render, 'half' or full width, true when it is optional (off unless switched on)] */
  /* ---- Planning's desk, as the live Planning desk draws it: every site on its road from work order to a
     BOQ the site can order against; then what needs Planning's hands; then the amendments due. */
  var PSTEPS = ['Work order', 'BOQ', 'GM approval', 'Management', 'Ready'];
  var planState = function (S, p) {
    var b = S.boqs[p], x = ERP.proj(S, p), wo = S.wo[p], n = wo.length;
    var ready = n ? wo.filter(function (w) { return (b.off || []).indexOf(w.ln) >= 0 || (ERP.recipe(S, p, w.ln).some(function (c) { return c.item; }) && (!w.qty || Number((b.estLine || {})[w.ln]) > 0)); }).length : 0;
    if (!n) return { k: 'NOWO', idx: 0, text: (S.woDrafts || {})[p] ? 'draft kept' : 'not loaded', kind: 'cur', act: (S.woDrafts || {})[p] ? 'Finish WO' : 'Load work order' };
    if (b.status === 'none') return { k: 'NOBOQ', idx: 1, text: 'not started', kind: 'cur', prog: 0, act: 'Prepare' };
    if (b.status === 'draft') return { k: 'DRAFT', idx: 1, text: ready + ' of ' + n + ' lines', kind: 'cur', prog: ready / n, act: 'Continue' };
    if (b.status === 'returned') { var lv = b.chain ? b.chain.level : 1; return { k: 'RETURNED', idx: lv === 2 ? 3 : 2, text: 'sent back', kind: 'bad', act: 'Fix and resend' }; }
    if (b.status === 'pending') return b.chain.level === 2 ? { k: 'SUBMITTED', idx: 3, text: 'with Management', kind: 'cur', act: 'View' } : { k: 'SUBMITTED', idx: 2, text: ERP.uname(S, S.projects[p].gm).split(' ')[0], kind: 'cur', act: 'View' };
    if (x.overLines) return { k: 'AMEND', idx: 4, text: 'amendment due', kind: 'bad', act: ERP.amendPending(S, p) ? 'View' : 'Amend' };
    return { k: 'LOCKED', idx: 4, text: 'ready', kind: 'done', act: 'Open' };
  };
  var planGo = function (ctx, p, st) { return function () { if (st.k === 'NOWO') ctx.nav('woForm', { project: p }); else if (st.k === 'AMEND') ctx.nav(ERP.amendPending(ctx.S, p) ? 'site' : 'amend', ERP.amendPending(ctx.S, p) ? { id: p, tab: 'amend' } : { project: p }); else if (st.k === 'LOCKED') ctx.nav('site', { id: p }); else ctx.nav('boq', { project: p }); }; };
  var planTrack = function (ctx, o) {
    var S = ctx.S, rows = o.sc.map(function (p) { return { p: p, st: planState(S, p) }; });
    var ORD = { DRAFT: 0, NOBOQ: 0, SUBMITTED: 1, RETURNED: 1, NOWO: 2 };
    var shown = rows.filter(function (r) { return r.st.k !== 'LOCKED' && r.st.k !== 'AMEND'; }).sort(function (a, b) { return ORD[a.st.k] - ORD[b.st.k] || b.st.idx - a.st.idx; });
    var ready = rows.filter(function (r) { return r.st.idx === 4; }).length;
    var at = function (n) { return rows.filter(function (r) { return n === 4 ? r.st.idx === 4 : r.st.idx === n; }).length; };
    return html`<section className="card track-card">
      <div className="track-head"><div><h2>Where every site stands</h2><p>Each site’s road from the client’s work order to a BOQ the site can order against.</p></div><div className="ready"><b>${ready}</b><span>${'of ' + rows.length + ' ready for PRNs'}</span></div></div>
      <div className="track-scroll"><div className="track">
        <div className="track-row head"><span></span>${PSTEPS.map(function (l, n) { var c = at(n); return html`<div key=${l} className="stage"><span className="lbl">${l}</span><span className=${'n ' + (c ? (n === 4 ? 'done' : 'on') : '')}>${c}</span></div>`; })}<span></span></div>
        ${shown.map(function (r) { var st = r.st, x = S.projects[r.p]; return html`<div key=${r.p} className="track-row">
          <span className="who"><button type="button" className="btn link" style=${{ padding: 0, fontWeight: 600, fontSize: '14px' }} onClick=${o.ro ? null : function () { ctx.nav('site', { id: r.p }); }}>${x.name}</button><small>${(x.wo || 'no WO') + ' · ' + S.clients[x.client].name}</small></span>
          ${PSTEPS.map(function (l, n) { var cur = n === st.idx && st.kind !== 'done', done = n < st.idx || (n === st.idx && st.kind === 'done'); return html`<div key=${l} className=${'cell' + (n === 0 ? ' first' : '') + (n === 4 ? ' last' : '') + (n <= st.idx && n > 0 ? ' dl' : '') + (n < st.idx ? ' dr' : '')}>${cur ? html`<span className=${'pill' + (st.kind === 'bad' ? ' r' : '')}>${st.text}${st.prog != null ? html`<span className="pbar"><i style=${{ width: Math.round(st.prog * 100) + '%' }}></i></span>` : null}</span>` : html`<span className=${'dot' + (done ? ' done' : '')}></span>`}</div>`; })}
          ${o.ro ? html`<span></span>` : html`<button type="button" className=${'go' + (st.kind === 'bad' ? ' r' : '')} onClick=${planGo(ctx, r.p, st)}>${st.act + ' →'}</button>`}
        </div>`; })}
        ${!shown.length ? html`<div className="empty" style=${{ textAlign: 'left', padding: '18px 0' }}>${rows.length ? 'Every site is ready for PRNs.' : 'No sites yet.'}</div>` : null}
      </div></div>
      <div className="legend" style=${{ padding: '10px 20px 14px' }}><span><i style=${{ background: 'var(--g)' }}></i>Done</span><span><i style=${{ background: 'var(--brand)' }}></i>Where it is</span><span><i style=${{ background: 'var(--red)' }}></i>Needs Planning</span><span><i style=${{ background: 'var(--line)' }}></i>Still to come</span></div>
    </section>`;
  };
  var planNeeds = function (ctx, o) {
    var S = ctx.S, out = [];
    o.sc.forEach(function (p) {
      var st = planState(S, p), x = S.projects[p], b = S.boqs[p];
      if (st.k === 'RETURNED') { var ev = (b.chain.events || []).filter(function (e) { return e.act === 'Sent back'; }).pop(); out.push({ o: 0, tone: 'r', p: p, st: st, t: 'Sent back: ' + x.name + ' BOQ', s: (ev ? ERP.uname(S, ev.by) : 'The approver') + ': “' + (b.returnNote || 'no reason given') + '” Change it and send it again.', age: 'sent back' }); }
      if (st.k === 'NOWO') { var d = ERP.days(ERP.TODAY, x.start); out.push({ o: 1, tone: d <= 0 ? 'r' : 'y', p: p, st: st, t: x.name + ' has no work order', s: S.clients[x.client].name + ' · starts ' + ERP.d(x.start) + '. Nothing downstream can start without it.', age: d > 0 ? 'starts in ' + d + ' days' : d === 0 ? 'starts today' : 'started ' + (-d) + ' days ago' }); }
      if (st.k === 'NOBOQ') out.push({ o: 2, tone: 'y', p: p, st: st, t: 'Prepare the BOQ for ' + x.name, s: (x.clientWo || x.wo) + ' · ' + S.wo[p].length + ' lines. The site cannot raise a PRN yet.', age: 'no BOQ' });
      if (st.k === 'DRAFT' && st.prog < 1) out.push({ o: 3, tone: 'y', p: p, st: st, t: 'Finish the BOQ for ' + x.name, s: st.text + ' prepared. Send it for approval when every line is ready.', age: 'draft' });
    });
    out.sort(function (a, b) { return a.o - b.o; });
    return html`<div className="card needs"><header className="card-h"><h3>Needs you</h3><span className="sp"></span><p>Only what is sent back, overdue or waiting on Planning</p></header>
      ${out.length ? html`<div className="need-list">${out.map(function (n) { return html`<div key=${n.p + n.o} className="need"><i className=${n.tone}></i><span className="t"><b>${n.t}</b><span>${n.s}</span></span><span className="a"><span className=${'age ' + (n.tone === 'r' ? 'r' : '')}>${n.age}</span>${o.ro ? null : html`<${UI.Btn} kind="sm" onClick=${planGo(ctx, n.p, n.st)}>${n.st.act}</${UI.Btn}>`}</span></div>`; })}</div>` : html`<div className="empty" style=${{ textAlign: 'left', borderTop: '1px solid var(--line-2)' }}>Nothing is waiting on Planning.</div>`}
    </div>`;
  };
  var planAmendDue = function (ctx, o) {
    var S = ctx.S, rows = o.sc.filter(function (p) { return planState(S, p).k === 'AMEND'; });
    return html`<div className="card needs"><header className="card-h"><h3>Amendments due</h3><span className="sp"></span><p>PRNs went past the estimate; the site cannot ask for more on those lines until the BOQ is amended</p></header>
      ${rows.length ? html`<div className="need-list">${rows.map(function (p) { var x = ERP.proj(S, p), pend = ERP.amendPending(S, p), worst = Math.max.apply(null, ERP.boqComps(S, p).filter(function (c) { return c.over; }).map(function (c) { return c.overPct; }).concat([0])); return html`<div key=${p} className="need"><i className=${pend ? 'y' : 'r'}></i><span className="t"><b>${'Amendment due on ' + x.name}</b><span>${x.overLines + (x.overLines === 1 ? ' item' : ' items') + ' past the estimate · ' + worst + '% at the worst' + (pend ? ' · ' + pend.id + ' is with ' + ERP.desk(S, 'AMEND', pend).who.map(function (u) { return ERP.uname(S, u); }).join(' or ') + ' to sign' : '')}</span></span><span className="a"><span className=${'age ' + (pend ? '' : 'r')}>${pend ? 'with the GM' : 'to amend'}</span>${o.ro ? null : html`<${UI.Btn} kind="sm" onClick=${planGo(ctx, p, planState(S, p))}>${pend ? 'View' : 'Record amendment'}</${UI.Btn}>`}</span></div>`; })}</div>` : html`<div className="empty" style=${{ textAlign: 'left', borderTop: '1px solid var(--line-2)' }}>No BOQ is past its estimate.</div>`}
    </div>`;
  };
  SCR.DESKS = {
    MGMT: [
      ['cues', 'To do at a glance', mgmtCues], ['mine', 'Waiting on you', mineMini, 'half'], ['projects', 'Projects, worst first', projMini, 'half'],
      ['month', 'Money this month', function (ctx, o) { return html`<${SCR.MonthCard} sc=${o.sc} ro=${o.ro} />`; }, 'half'], ['pending', 'Pending across the company', function (ctx, o) { return html`<${SCR.PendingCard} sc=${o.sc} ro=${o.ro} />`; }, 'half'],
      ['numbers', 'Portfolio numbers', deskKpiOver, null, true], ['depts', 'Departments', function (ctx, o) { return html`<${SCR.DeptCards} sc=${o.sc} iss=${o.iss} ro=${o.ro} />`; }, null, true],
      ['attention', 'Needs attention', issueMini('Needs attention'), 'half', true], ['desks', 'Where approvals are waiting', deskBars, 'half', true], ['money', 'Billed and cost by month', moneyCard, null, true]
    ],
    PM: [['cues', 'To do at a glance', siteCues], ['mine', 'Waiting on you', mineMini, 'half'], ['issues', 'Issues on your projects', issueMini('Issues on your projects'), 'half'],
      ['prnsmini', 'My open PRNs', prnMini, 'half', true], ['projects', 'Your projects', projCards, null, true], ['prns', 'Where every PRN is', prnCard, null, true]],
    SITE: [['cues', 'To do at a glance', siteCues], ['prns', 'My open PRNs', prnMini, 'half'], ['issues', 'Issues at your site', issueMini('Issues at your site'), 'half'],
      ['stock', 'Running low at site', siteStockCard, 'half', true], ['deliveries', 'Deliveries to your site', function (ctx, o) { return html`<${UI.Card} title="Deliveries to your site" flush=${true}><${SCR.DcTable} list=${ctx.S.challans.filter(function (d) { return o.sc.indexOf(d.to) >= 0; }).slice(0, 5)} ro=${o.ro} /></${UI.Card}>`; }, 'half', true]],
    PLAN: [['track', 'Where every site stands', planTrack], ['needs', 'Needs you', planNeeds], ['amendDue', 'Amendments due', planAmendDue],
      ['kpi', 'Planning numbers', planKpi, null, true], ['issues', 'Issues for Planning', issueMini('Issues for Planning'), 'half', true]],
    STORE: [['cues', 'To do at a glance', storeCues], ['dispatch', 'Dispatch next', dispatchMini, 'half'], ['incoming', 'Coming from suppliers', incomingMini, 'half'],
      ['followup', 'Challans to follow up', function (ctx, o) { return html`<${UI.Card} title="Challans to follow up" sub="Not received after a day, or part received" flush=${true}><${SCR.DcTable} list=${ctx.S.challans.filter(function (d) { return (d.status === 'transit' && ERP.days(d.date, ERP.TODAY) >= 1) || d.status === 'part'; })} ro=${o.ro} empty="Every challan is signed in full." /></${UI.Card}>`; }, null, true],
      ['numbers', 'Store numbers', storeKpi, null, true]],
    PROC: [['cues', 'To do at a glance', procCues], ['short', 'Short in the store', shortMini, 'half'], ['needs', 'Needs you', issueMini('Needs you', ['Short in store']), 'half'],
      ['stockcheck', 'Stock check for every open PRN', function (ctx, o) { return html`<${SCR.StockCheck} ro=${o.ro} />`; }, null, true], ['orders', 'Orders in flight', function (ctx, o) { return poCard(ctx, o, ctx.S.pos.slice(0, 5), 'Orders in flight', 'Newest first'); }, null, true], ['numbers', 'Buying numbers', procKpi, null, true]],
    BILL: [['cues', 'To do at a glance', billKpi], ['billable', 'Left to bill, by project', billMini, 'half'], ['bills', 'Open RA bills', billsMini, 'half'],
      ['bars', 'What can be billed (chart)', function (ctx, o) { return html`<${SCR.BillableBars} sc=${o.sc} ro=${o.ro} />`; }, null, true], ['issues', 'Needs you', issueMini('Needs you'), 'half', true]]
  };
  SCR.DESKS.KEEPER = [['cues', 'To do at a glance', siteCues], ['deliveries', 'Deliveries to your site', function (ctx, o) { return html`<${UI.Card} title="Deliveries to your site" flush=${true}><${SCR.DcTable} list=${ctx.S.challans.filter(function (d) { return o.sc.indexOf(d.to) >= 0; }).slice(0, 5)} ro=${o.ro} /></${UI.Card}>`; }, 'half'],
    ['holders', 'Who holds the most', function (ctx, o) { var S = ctx.S, rows = []; o.sc.forEach(function (p) { ERP.people(S, p).filter(function (r) { return r.items > 0; }).forEach(function (r) { rows.push({ w: r.person, s: ERP.pname(S, p), h: r.items + (r.items === 1 ? ' item' : ' items'), l: ERP.d(r.last), _go: ['people', { project: p, person: r.person }], _key: p + r.person }); }); }); return html`<${UI.Card} title="Who holds material" sub="Issued and not yet brought back" flush=${true}><${UI.Table} tools=${false} cols=${[{ k: 'w', label: 'Person' }].concat(o.sc.length > 1 ? [{ k: 's', label: 'Site' }] : []).concat([{ k: 'h', label: 'Holds', al: 'r' }, { k: 'l', label: 'Last movement' }])} rows=${rows.slice(0, 8)} nav=${o.ro ? null : ctx.nav} empty="Nobody holds material from your store." /></${UI.Card}>`; }, 'half'],
    ['stock', 'Running low at site', siteStockCard, 'half', true], ['issues', 'Issues at your site', issueMini('Issues at your site'), 'half', true]];
  SCR.DESKS.GM = SCR.DESKS.MGMT;
  var VKEY = 'ajp.desk.v4.';
  var loadShown = function (uid) { try { var v = JSON.parse(localStorage.getItem(VKEY + uid) || 'null'); return Array.isArray(v) ? v : null; } catch (e) { return null; } };
  var saveShown = function (uid, v) { try { if (v) localStorage.setItem(VKEY + uid, JSON.stringify(v)); else localStorage.removeItem(VKEY + uid); } catch (e) { /* storage blocked: keep it for this visit */ } };
  SCR.Desk = function (p) {
    var ctx = UI.use(), S = ctx.S, rk = p.rk || ctx.role, sc = p.sc || ctx.sc, ro = !!p.ro, defs = SCR.DESKS[rk];
    var defaults = defs.filter(function (w) { return !w[4]; }).map(function (w) { return w[0]; });
    var shownS = useState(function () { return ro ? null : loadShown(ctx.uid); }), shown = shownS[0] || defaults;
    var allIss = ERP.issues(S), iss = ERP.myIssues(S, ctx.uid, allIss);
    if (ro) { iss = allIss.filter(function (i) { return i.who.indexOf(rk) >= 0 && (!i.project || sc.indexOf(i.project) >= 0); }); }
    var o = { rk: rk, sc: sc, ro: ro, iss: iss, allIss: allIss };
    var ws = defs.filter(function (w) { return ro ? w[0] !== 'mine' : shown.indexOf(w[0]) >= 0; });
    var custom = p.customize, setCustom = p.setCustomize;
    var set = function (n) { shownS[1](n); saveShown(ctx.uid, n); };
    var pick = function (w, on) { return html`<label key=${w[0]} className=${'check ' + (on ? 'on' : '')}><input type="checkbox" checked=${on} onChange=${function () { set(on ? shown.filter(function (x) { return x !== w[0]; }) : defs.map(function (d) { return d[0]; }).filter(function (x) { return x === w[0] || shown.indexOf(x) >= 0; })); }} /><span>${w[1]}</span></label>`; };
    return html`<${R.Fragment}>
      <div className="row" style=${{ gap: '20px' }}>${ws.map(function (w) { return html`<div key=${w[0]} style=${{ flex: w[3] === 'half' ? '1 1 420px' : '1 1 100%', minWidth: 0 }}>${w[2](ctx, o)}</div>`; })}</div>
      ${custom ? html`<${UI.Modal} title="Customize My desk" sub="Your desk starts short on purpose. Add a part when you want it every day; everything here also has its own page." onClose=${function () { setCustom(false); }}
          foot=${html`<${UI.Btn} onClick=${function () { shownS[1](null); saveShown(ctx.uid, null); }}>Back to the standard desk</${UI.Btn}><span className="sp"></span><${UI.Btn} kind="pri" onClick=${function () { setCustom(false); }}>Done</${UI.Btn}>`}>
          <span className="lbl">On the standard desk</span>
          <div style=${{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '16px' }}>${defs.filter(function (w) { return !w[4]; }).map(function (w) { return pick(w, shown.indexOf(w[0]) >= 0); })}</div>
          <span className="lbl">Can be added</span>
          <div style=${{ display: 'flex', flexDirection: 'column', gap: '8px' }}>${defs.filter(function (w) { return w[4]; }).map(function (w) { return pick(w, shown.indexOf(w[0]) >= 0); })}</div>
        </${UI.Modal}>` : null}
    </${R.Fragment}>`;
  };

  /* ---------------------------------------------------------------- approvals */
  SCR.Approvals = function (p) {
    var ctx = UI.use(), S = ctx.S, over = ctx.role === 'MGMT' || ctx.role === 'GM';
    var tabS = useState(p.tab || 'mine'), typeS = useState('ALL'), tab = tabS[0];
    var only = p.only;
    var mine = ERP.mine(S, ctx.uid).filter(function (a) { return !only || a.type === only; });
    var all = over ? ERP.everyWaiting(S, ctx.uid) : [];
    var dec = S.decisions.filter(function (d) { return d.by === ctx.uid && (!only || d.type === only) && ERP.days(d.at, ERP.TODAY) <= 60; });
    var tabs = [{ label: 'Waiting on me', n: mine.length, on: tab === 'mine', go: function () { tabS[1]('mine'); typeS[1]('ALL'); } }];
    if (over) tabs.push({ label: ctx.role === 'GM' ? 'Everything waiting on my projects' : 'Everything waiting', n: all.length, on: tab === 'all', go: function () { tabS[1]('all'); typeS[1]('ALL'); } });
    tabs.push({ label: 'Decided by me', n: dec.length, on: tab === 'decided', go: function () { tabS[1]('decided'); } });
    var list = tab === 'all' ? all : mine, types = {}; list.forEach(function (a) { types[a.type] = (types[a.type] || 0) + 1; });
    var shown = list.filter(function (a) { return typeS[0] === 'ALL' || a.type === typeS[0]; });
    return html`<${R.Fragment}>
      <${UI.Chips} items=${tabs} />
      ${tab !== 'decided' && Object.keys(types).length > 1 ? html`<${UI.Chips} label="Type" items=${[{ label: 'All', n: list.length, on: typeS[0] === 'ALL', go: function () { typeS[1]('ALL'); } }].concat(Object.keys(types).map(function (t) { return { label: ERP.TYPE[t], n: types[t], on: typeS[0] === t, go: function () { typeS[1](t); } }; }))} />` : null}
      ${tab === 'decided' ? html`<${UI.Card} flush=${true}><${UI.Table} cols=${[{ k: 'doc', label: 'Document', kind: 'code', sub: 'type' }, { k: 'proj', label: 'Project' }, { k: 'what', label: 'What you did' }, { k: 'at', label: 'When' }]} rows=${dec.map(function (d, i) { return { doc: d.doc, type: ERP.TYPE[d.type], proj: ERP.pname(S, d.project), what: d.what, at: ERP.d(d.at), _key: i }; })} empty="Nothing decided in the last 60 days." minw=${520} /></${UI.Card}>`
        : html`<${UI.Card} flush=${true} foot="Oldest on the desk first. Click a row to read it, then sign or send it back."><${UI.Table} filters=${['proj']} cols=${SCR.AP_COLS} rows=${SCR.apRows(ctx, shown, SCR.apMoney(ctx))} onRow=${function (r) { ctx.openAp(r._key); }} empty=${tab === 'mine' ? 'Nothing is waiting on you.' : 'Nothing is waiting.'} minw=${860} /></${UI.Card}>`}
    </${R.Fragment}>`;
  };

  SCR.ApprovalSheet = function (p) {
    var ctx = UI.use(), S = ctx.S, parts = p.k.split(':'), type = parts[0], id = parts.slice(1).join(':');
    var doc = ERP.docFor(S, type, id), noteS = useState(''), modeS = useState(''), amtS = useState('');
    if (!doc) return null;
    var c = ERP.chainOf(type, doc), can = ERP.canSign(S, ctx.uid, type, doc), pend = c && c.status === 'pending', proj = ERP.projectOf(S, type, doc), d = pend ? ERP.desk(S, type, doc) : null;
    var money = SCR.apMoney(ctx)({ type: type }), body = null;
    if (type === 'PRN') {
      var ar = doc.replace ? [] : ERP.prnAskRows(S, doc), ov = ar.filter(function (x) { return x.over > 0.0005; });
      body = html`<${UI.KV} items=${[['Project', ERP.pname(S, proj)], ['Against', doc.replace ? 'Replacement for what was sent to another site' : S.boqs[proj].no], ['Raised by', ERP.uname(S, doc.by), ERP.d(doc.raised)], ['Needed by', ERP.d(doc.need)]]} />
        ${ov.length ? html`<${UI.Banner} tone=${ov.some(function (x) { return x.bad; }) ? 'bad' : 'warn'}>${ov.length + (ov.length === 1 ? ' line' : ' lines') + ' past the BOQ estimate — ' + Math.max.apply(null, ov.map(function (x) { return x.overPct; })).toFixed(1) + '% at the worst. ' + ERP.policyText(S.boqs[proj]) + '. Approve only if the extra quantity is really needed; the BOQ will need an amendment.'}</${UI.Banner}>` : null}
        ${doc.replace ? html`<${UI.Card} title="What it asks for" sub="Replaces stock this site sent to another site — it does not count against the BOQ" flush=${true}><${UI.Table} tools=${false} cols=${[{ k: 'i', label: 'Item', sub: 'c' }, { k: 'q', label: 'Asked', al: 'r' }]} rows=${doc.lines.map(function (l, i) { return { i: ERP.iname(l.item), c: l.item, q: ERP.q(l.qty, l.item), _key: i }; })} /></${UI.Card}>` :
        html`<${UI.Card} title="The PRN as raised" sub="One row per BOQ line, against its estimate" flush=${true}><${UI.Table} tools=${false} cols=${[{ k: 'sn', label: 'Sl no' }, { k: 'i', label: 'Item', sub: 'c' }, { k: 'e', label: 'Estimate', al: 'r' }, { k: 'q', label: 'This PRN', al: 'r' }, { k: 'f', label: 'Against estimate', kind: 'tag' }]} rows=${ar.map(function (x, i) { return { sn: x.sno, i: ERP.iname(x.item), c: x.item, e: x.ra ? 'RA' : ERP.num(x.est), q: ERP.q(x.qty, x.item), f: x.over > 0.0005 ? [ERP.num(x.over) + ' over · ' + x.overPct.toFixed(1) + '%', x.bad ? 'stopped' : 'attention'] : [x.ra ? 'RA · rate only' : 'Within estimate', 'neutral'], _key: i }; })} /></${UI.Card}>`}`;
    } else if (type === 'BOQ') {
      body = html`<${UI.KV} items=${[['Project', ERP.pname(S, proj)], ['Work order', S.projects[proj].wo], ['Past the estimate', ERP.policyText(doc)], money ? ['Contract value', ERP.money(ERP.proj(S, proj).contract)] : null]} />
        <${UI.Card} title="The BOQ, line by line" sub="Items making up each work-order line, with item qty and estimate" flush=${true}><${UI.Table} tools=${false} cols=${[{ k: 'd', label: 'Line', sub: 'its' }, { k: 'q', label: 'WO qty', al: 'r' }, { k: 'e', label: 'Estimate', al: 'r' }, { k: 'pc', label: 'Estimate vs WO', al: 'r' }]} rows=${S.wo[proj].map(function (l) { var e = Number((doc.estLine || {})[l.ln]) || 0, cs = ERP.recipe(S, proj, l.ln); return { d: l.ln + '. ' + l.desc, its: (doc.off || []).indexOf(l.ln) >= 0 ? 'Taken off the BOQ' : cs.map(function (c) { return ERP.iname(c.item) + ' × ' + c.iq; }).join(' + ') || 'no item', q: l.qty ? l.qty.toLocaleString('en-IN') + ' ' + l.unit : 'RA', e: l.qty ? e.toLocaleString('en-IN') : 'RA', pc: l.qty ? ERP.pct(e, l.qty) + '%' : '—', pcTone: l.qty && e < l.qty * 0.7 ? 'warn' : '', _key: l.ln }; })} minw=${560} /></${UI.Card}>`;
    } else if (type === 'AMEND') {
      var rows = ERP.amendPreview(S, proj, doc.lines.reduce(function (m, l) { m[l.ln] = l.qty; return m; }, {})).filter(function (r) { return r.by; }), bq = S.boqs[proj];
      body = html`<${UI.KV} items=${[['Project', ERP.pname(S, proj)], ['BOQ', bq.no], ['Asked by', ERP.uname(S, doc.by), ERP.d(doc.on)], ['Past the estimate', ERP.policyText(bq)]]} />
        <p style=${{ margin: 0 }}>“${doc.why}”</p>
        <${UI.Card} title="What changes" sub="Contract quantities stay as the client signed them; this raises how much the site may indent" flush=${true}><${UI.Table} tools=${false} cols=${[{ k: 'd', label: 'Line · item', sub: 'u' }, { k: 'f', label: 'Now', al: 'r' }, { k: 'c', label: 'Change', al: 'r' }, { k: 't', label: 'New', al: 'r' }, { k: 'i', label: 'Indented', al: 'r' }]}
          rows=${[].concat.apply([], rows.map(function (r) { return [{ d: r.w.ln + '. ' + r.w.desc, u: 'work-order line · ' + r.w.unit, f: ERP.num(r.from), c: (r.by > 0 ? '+' : '') + ERP.num(r.by), t: ERP.num(r.to), i: '', cTone: r.by > 0 ? 'warn' : '' }].concat(r.items.map(function (it) { return { d: '   ' + ERP.iname(it.item), u: 'item qty ' + it.iq + ' · estimate ' + ERP.num(it.est - it.iq * r.by) + ' → ' + ERP.num(it.est), f: ERP.num(it.iq * r.from), c: (r.by > 0 ? '+' : '') + ERP.num(it.iq * r.by), t: ERP.num(it.boqQty), i: ERP.q(it.ind, it.item) }; })); }))} /></${UI.Card}>`;
    } else if (type === 'COMPARISON') {
      var best = ERP.cmpBest(doc);
      body = html`<${UI.KV} items=${[['Items', doc.items.map(function (x) { return ERP.q(x.qty, x.item) + ' ' + ERP.iname(x.item); }).join(', ')], ['Chosen', ERP.SUPPLIERS[doc.chosen].name], ['Lowest landed', ERP.SUPPLIERS[best].name], ['Reason', doc.reason || (doc.chosen === best ? 'Lowest landed cost' : '—')]]} />
        <${UI.Card} title="Quotes" flush=${true}><${UI.Table} cols=${[{ k: 's', label: 'Supplier' }, { k: 'b', label: 'Quoted', al: 'r' }, { k: 'l', label: 'Landed', al: 'r' }, { k: 't', label: 'Terms' }]} rows=${doc.sups.map(function (s) { var l = ERP.cmpLanded(doc, s), t = doc.terms[s]; return { s: ERP.SUPPLIERS[s].name + (s === doc.chosen ? ' · chosen' : ''), b: ERP.money(l.basic), l: ERP.money(l.landed), lTone: s === best ? 'good' : '', t: (t.disc ? t.disc + '% off · ' : '') + '₹' + (t.freight || 0) + ' freight · ' + t.credit + ' days credit · ' + (t.days || '?') + ' days', _key: s }; })} minw=${520} /></${UI.Card}>
        ${doc.plan ? (function () { var q = {}; doc.items.forEach(function (x) { q[x.item] = x.qty; }); var sp = ERP.planSplit(S, q, doc.plan.direct), pls = Object.keys(sp).sort(function (a, b) { return a === 'STORE' ? 1 : b === 'STORE' ? -1 : 0; });
          return html`<${UI.Card} title="The order your signature places" sub=${c.level < c.levels ? 'After the second Management signature the order to ' + ERP.SUPPLIERS[doc.chosen].name + ' is placed on its own' : 'Signing places the order to ' + ERP.SUPPLIERS[doc.chosen].name + ' now'}>
            <div style=${{ display: 'flex', flexDirection: 'column', gap: '8px' }}>${pls.map(function (pl) { return html`<div key=${pl}><b>${ERP.pname(S, pl)}</b> <span className="muted">${'· ' + Object.keys(sp[pl].items).map(function (it) { return ERP.q(sp[pl].items[it], it) + ' ' + ERP.iname(it); }).join(', ')}</span></div>`; })}</div>
            <p className="muted" style=${{ margin: '10px 0 0', fontSize: '13px' }}>${'Delivers in about ' + (doc.plan.days || 7) + ' days. The order then goes to the GM of the project it serves, then Management, before the supplier can deliver.' + (doc.plan.notes ? ' Note to supplier: “' + doc.plan.notes + '”' : '')}</p>
          </${UI.Card}>`; })() : null}`;
    } else if (type === 'PO') {
      body = html`<${UI.KV} items=${[['Supplier', ERP.SUPPLIERS[doc.sup].name], money ? ['Value incl. GST', ERP.inr(ERP.poValue(doc))] : null, ['Expected', ERP.d(doc.expected)], ['From comparison', doc.cmp || 'none']]} />
        <${UI.Card} title="Lines" flush=${true}><${UI.Table} cols=${[{ k: 'i', label: 'Item' }, { k: 'q', label: 'Qty', al: 'r' }, { k: 'r', label: 'Rate', al: 'r' }, { k: 'lp', label: 'Last paid', al: 'r' }]} rows=${doc.lines.map(function (l) { return { i: ERP.iname(l.item), q: ERP.q(l.qty, l.item), r: money ? ERP.inr(l.rate) : '—', lp: money ? ERP.inr(ERP.ITEMS[l.item].last) : '—', rTone: l.rate > ERP.ITEMS[l.item].last ? 'warn' : '', _key: l.item }; })} minw=${460} /></${UI.Card}>
        <${UI.Card} title="Delivers to"><div style=${{ display: 'flex', flexDirection: 'column', gap: '6px' }}>${doc.locs.map(function (l) { return html`<div key=${l.place}><b>${ERP.pname(S, l.place)}</b> <span className="muted">· ${Object.keys(l.items).map(function (it) { return ERP.q(l.items[it], it) + ' ' + ERP.iname(it); }).join(', ')}</span></div>`; })}</div></${UI.Card}>`;
    } else if (type === 'BILL') {
      var wo = S.wo[doc.project];
      body = html`<${UI.KV} items=${[['Project', ERP.pname(S, doc.project)], ['Client', S.clients[S.projects[doc.project].client].name], ['RA number', doc.ra], ['Value', ERP.inr(ERP.billValue(S, doc))]]} />
        <${SCR.BillLines} S=${S} bill=${doc} />`;
    } else if (type === 'EXPENSE') {
      body = html`<${UI.KV} items=${[['Project', ERP.pname(S, doc.project)], ['Claimed by', ERP.uname(S, doc.by), ERP.d(doc.date)], ['Category', doc.cat], ['Amount', ERP.inr(doc.amt)]].concat(doc.paidTo ? [['Paid to', doc.paidTo]] : []).concat(doc.billNo ? [['Bill number', doc.billNo]] : [])} /><p style=${{ margin: 0 }}>${doc.desc}</p>
        <div className="ph-field"><span className="lbl">Bill · check the amount against it</span><${SCR.PhotoStrip} list=${doc.photos} title=${doc.id} empty="No photo — this claim was sent before bill photos were required." /></div>`;
    } else if (type === 'DAMAGE') {
      body = html`<${UI.KV} items=${[['Store', ERP.pname(S, doc.store)], ['Reported by', ERP.uname(S, doc.by), ERP.d(doc.date)], ['How it was found', { audit: 'Stock audit ' + doc.ref, dispatch: 'While packing ' + (doc.ref || 'a challan'), direct: 'Reported at the store' }[doc.source] || '—'], ['What happens', c.level === 1 ? 'Procurement checks it; PRN quantities go back to buy again' : 'Management approves; then the stock comes off']]} />
        <${SCR.LossLines} doc=${doc} />`;
    } else if (type === 'TRANSFER') {
      body = html`<${UI.KV} items=${[['Send', ERP.q(doc.qty, doc.item) + ' ' + ERP.iname(doc.item)], ['From', ERP.pname(S, doc.from)], ['To', ERP.pname(S, doc.to)], ['For', doc.prn], ['Your site holds', ERP.q(ERP.siteHand(S, doc.from, doc.item), doc.item)], ['Asked by', ERP.uname(S, doc.by), ERP.d(doc.date)]]} />${doc.note ? html`<p style=${{ margin: 0 }}>“${doc.note}”</p>` : null}`;
    }
    var run = function (f) { var r = ctx.act(f); if (r !== undefined) ctx.closeAp(); };
    var foot = null;
    if (can) {
      if (type === 'EXPENSE') foot = html`<${R.Fragment}>
        <${UI.Btn} kind="bad" disabled=${!noteS[0].trim()} onClick=${function () { run(function (N) { return ERP.decideExpense(N, ctx.uid, id, 'return', null, noteS[0]); }); }}>Send back</${UI.Btn}>
        <${UI.Btn} kind="bad" disabled=${!noteS[0].trim()} onClick=${function () { run(function (N) { return ERP.decideExpense(N, ctx.uid, id, 'refuse', null, noteS[0]); }); }}>Refuse</${UI.Btn}>
        <span className="sp"></span>
        <${UI.Btn} disabled=${!(Number(amtS[0]) > 0) || !noteS[0].trim()} onClick=${function () { run(function (N) { return ERP.decideExpense(N, ctx.uid, id, 'part', amtS[0], noteS[0]); }); }}>Part approve</${UI.Btn}>
        <${UI.Btn} kind="pri" onClick=${function () { run(function (N) { return ERP.decideExpense(N, ctx.uid, id, 'approve'); }); }}>Approve ${ERP.inr(doc.amt)}</${UI.Btn}></${R.Fragment}>`;
      else if (type === 'DAMAGE') foot = html`<${R.Fragment}><${UI.Btn} kind="bad" disabled=${!noteS[0].trim()} onClick=${function () { run(function (N) { return ERP.decideLoss(N, ctx.uid, id, 'refuse', noteS[0]); }); }}>Refuse</${UI.Btn}><span className="sp"></span><${UI.Btn} kind="pri" onClick=${function () { run(function (N) { return ERP.decideLoss(N, ctx.uid, id, 'approve', noteS[0]); }); }}>${c.level === 1 ? 'Checked · send to Management' : 'Approve the write-off'}</${UI.Btn}></${R.Fragment}>`;
      else if (type === 'TRANSFER') foot = html`<${R.Fragment}><${UI.Btn} kind="bad" disabled=${!noteS[0].trim()} onClick=${function () { run(function (N) { return ERP.decideTransfer(N, ctx.uid, id, false, noteS[0]); }); }}>Reject</${UI.Btn}><span className="sp"></span><${UI.Btn} kind="pri" onClick=${function () { run(function (N) { return ERP.decideTransfer(N, ctx.uid, id, true, ''); }); }}>Accept</${UI.Btn}></${R.Fragment}>`;
      else foot = html`<${R.Fragment}><${UI.Btn} kind="bad" disabled=${!noteS[0].trim()} onClick=${function () { run(function (N) { return ERP.sendBack(N, ctx.uid, type, id, noteS[0]); }); }}>Send back</${UI.Btn}><span className="sp"></span><${UI.Btn} kind="pri" onClick=${function () { run(function (N) { return ERP.approve(N, ctx.uid, type, id); }); }}>${c.level < c.levels ? 'Sign level ' + c.level + ' of ' + c.levels : 'Approve'}</${UI.Btn}></${R.Fragment}>`;
    }
    var openDoc = { PRN: ['prn', { id: id }], PO: ['po', { id: id }], BILL: ['bill', { id: id }], COMPARISON: ['cmp', { id: id }], BOQ: ['boq', { project: proj }], AMEND: ['boq', { project: proj }], DAMAGE: ['loss', { id: id }] }[type];
    var signedMe = c && c.signed && c.signed.some(function (x) { return x.by === ctx.uid; });
    return html`<${UI.Sheet} title=${id} pre=${html`<${UI.Tag} tone="info">${ERP.TYPE[type]}</${UI.Tag}>`} sub=${ERP.pname(S, proj) + (c && c.levels > 1 ? ' · level ' + c.level + ' of ' + c.levels : ' · one signature')} onClose=${ctx.closeAp} foot=${foot}>
      ${body}
      ${doc.flag ? html`<${UI.Banner} tone="warn">${doc.flag}</${UI.Banner}>` : null}
      ${type !== 'EXPENSE' && type !== 'TRANSFER' ? html`<div><span className="lbl">Signatures</span><div style=${{ marginTop: '8px' }}><${UI.ChainView} S=${S} type=${type} doc=${doc} /></div></div>` : null}
      ${can ? html`<${R.Fragment}>
          ${type === 'EXPENSE' ? html`<${UI.Field} label="Part approve: amount to allow (₹)"><${UI.Inp} num=${true} value=${amtS[0]} onChange=${amtS[1]} /></${UI.Field}>` : null}
          <${UI.Field} label=${type === 'EXPENSE' ? 'Reason · needed to cut, refuse or send back' : type === 'TRANSFER' ? 'Reason · needed to reject' : type === 'DAMAGE' ? 'Note · needed to refuse' : 'Note · needed to send back'}><${UI.Area} value=${noteS[0]} onChange=${noteS[1]} /></${UI.Field}>
        </${R.Fragment}>` : html`<${UI.Banner} tone="info">${!pend ? 'This has been decided.' : signedMe ? 'You signed level 1. The second signature has to be somebody else: ' + d.who.map(function (u) { return ERP.uname(S, u); }).join(' or ') + '.' : 'Waiting on ' + d.who.map(function (u) { return ERP.uname(S, u); }).join(' or ') + '. You can read it; only they can sign at this level.'}</${UI.Banner}>`}
      ${openDoc ? html`<div><${UI.Btn} kind="link" onClick=${function () { ctx.closeAp(); ctx.nav(openDoc[0], openDoc[1]); }}>Open the full ${ERP.TYPE[type]} →</${UI.Btn}></div>` : null}
    </${UI.Sheet}>`;
  };

  /* ---------------------------------------------------------------- issues */
  SCR.Issues = function () {
    var ctx = UI.use(), all = ERP.myIssues(ctx.S, ctx.uid), fS = useState('All'), g = {};
    all.forEach(function (i) { g[i.grp] = (g[i.grp] || 0) + 1; });
    var f = g[fS[0]] ? fS[0] : 'All', list = f === 'All' ? all : all.filter(function (i) { return i.grp === f; });
    return html`<${R.Fragment}>
      <${UI.Chips} label="Show" items=${[{ label: 'All', n: all.length, on: f === 'All', go: function () { fS[1]('All'); } }].concat(Object.keys(g).map(function (k) { return { label: k, n: g[k], on: f === k, go: function () { fS[1](k); } }; }))} />
      <${UI.Card} flush=${true} foot="Nothing here is typed in. Each issue is worked out from the documents: it appears the moment something slips and goes when it is put right.">
        <${UI.Table} cols=${SCR.ISSUE_COLS} rows=${SCR.issueRows(ctx, list)} nav=${ctx.nav} filters=${['where', 'owner']} empty="No open issues." minw=${640} />
      </${UI.Card}>
    </${R.Fragment}>`;
  };

  /* ---------------------------------------------------------------- Report center
     Like an SAP launchpad group: categories, a search, the reports you pinned, the ones
     you opened last, and your own saved versions. Kept per user in this browser. */
  var pref = {
    get: function (k, uid) { try { var v = JSON.parse(localStorage.getItem('ajp.rep.' + k + '.' + uid) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } },
    set: function (k, uid, v) { try { localStorage.setItem('ajp.rep.' + k + '.' + uid, JSON.stringify(v)); } catch (e) { /* storage blocked */ } }
  };
  SCR.repPref = pref;
  var AREA_IC = { 'Position': 'chart', 'Cost and margin': 'wallet', 'Procurement': 'cart', 'Material': 'list', 'Billing': 'receipt', 'PRNs': 'clip', 'Deliveries': 'truck', 'Challans and GRNs': 'truck', 'Stock': 'cube', 'Store': 'store' };
  /* a report as a file: the same columns and rows, as a PDF page or an Excel sheet */
  var cellText = function (c, v) { if (Array.isArray(v)) return String(c.kind === 'bar' ? v[1] : v[0]); return v == null ? '' : String(v); };
  /* the tones the screens use, as the three or four colours a printed page needs */
  var TONE = { done: 'good', good: 'good', ok: 'good', attention: 'warn', warn: 'warn', stopped: 'bad', bad: 'bad', info: 'info' };
  SCR.toneOf = function (t) { return TONE[t] || 'none'; };
  var subOk = function (s) { return s && String(s).length <= 16; };
  /* a report as a PDF: the live system's page head, the summary as coloured boxes, and the table with a
     navy heading row, status chips and progress bars. Landscape when the table is wide. */
  SCR.reportPdf = function (S, title, sub, out, filters) {
    var P = G.PDF, cols = out.cols.filter(function (c) { return !c.render; }), wide = cols.length > 6, W = wide ? 770 : 523, d = P.doc({ landscape: wide });
    var top = function () { return P.head(d, title.toUpperCase(), sub, 'Printed ' + ERP.d(ERP.TODAY, true)); };
    var y = top();
    if (filters && filters.length) { d.text(36, y - 4, 'Showing: ' + filters.join('  ·  '), { size: 8, color: '#55606b', w: W }); y += 12; }
    if (out.tiles && out.tiles.length) y = P.tiles(d, y, out.tiles.map(function (t) { return { label: t.label, value: t.value, tone: t.tone ? SCR.toneOf(t.tone) : null }; }), W);
    var weight = cols.map(function (c) { return c.al === 'r' ? 1 : c.kind === 'bar' ? 1.5 : c.kind === 'tag' ? 1.5 : /item|what|note|desc|from|line|where|still|prns/i.test(c.k + c.label) ? 2.4 : 1.25; }), tw = weight.reduce(function (a, b) { return a + b; }, 0);
    y = P.table(d, { y: y + 6, top: function () { return top() + 4; }, cols: cols.map(function (c, i) { return { label: c.label, w: W * weight[i] / tw, al: c.al === 'r' ? 'r' : '' }; }),
      rows: out.rows.map(function (r) { return cols.map(function (c) { var v = r[c.k], tone = r[c.k + 'Tone'];
        if (c.kind === 'tag' && Array.isArray(v)) return P.chip(v[0], SCR.toneOf(v[1]));
        if (c.kind === 'bar' && Array.isArray(v)) return { t: v[1], bar: Number(v[0]) || 0 };
        var t = cellText(c, v); if (c.sub && subOk(r[c.sub])) t += '  ' + r[c.sub];
        return tone ? { t: t, c: (P.TONE[SCR.toneOf(tone)] || P.TONE.none)[1], b: true } : t; }); }),
      size: wide ? 7.8 : 8.2, empty: 'Nothing to show for these filters.' });
    if (out.foot) d.para(36, y + 6, out.foot.replace(/ ?Click [^.]*\./g, ''), W, { size: 8, color: '#55606b' });
    d.footer(P.pageFoot('AJ Power Solutions · ' + title + ' · ' + out.rows.length + (out.rows.length === 1 ? ' row' : ' rows') + ' · quantities as recorded in the ERP'));
    return d.blob();
  };
  /* a report as an Excel sheet: a title block, then a frozen, filterable heading row and coloured statuses */
  SCR.reportXlsx = function (title, out, sub, filters) {
    var cols = out.cols.filter(function (c) { return !c.render; });
    var head = [[{ v: 'AJ Power Solutions — ' + title, s: 'title' }], [{ v: (sub ? sub + ' · ' : '') + 'printed ' + ERP.d(ERP.TODAY, true) + (filters && filters.length ? ' · ' + filters.join(' · ') : ''), s: 'sub' }]];
    if (out.tiles && out.tiles.length) head.push([{ v: out.tiles.map(function (t) { return t.label + ': ' + t.value; }).join('     '), s: 'bold' }]);
    head.push([]);
    var hr = head.length;
    var body = out.rows.map(function (r, ri) { var z = ri % 2 ? 'zebra' : 'data'; return cols.map(function (c) { var v = r[c.k], tone = r[c.k + 'Tone'];
      if (c.kind === 'tag' && Array.isArray(v)) { var tn = SCR.toneOf(v[1]); return { v: String(v[0]), s: tn === 'none' ? z : tn }; }
      var t = cellText(c, v); if (c.sub && r[c.sub]) t += ' (' + r[c.sub] + ')';
      var n = Number(String(t).replace(/,/g, '')), val = (c.al === 'r' || c.kind === 'bar') && t !== '' && t !== '—' && isFinite(n) ? n : t;
      if (c.kind === 'bar' && /%/.test(t)) { var p = parseFloat(t); val = isFinite(p) ? p / 100 : t; return { v: val, s: p >= 100 ? 'goodpct' : 'pct' }; }
      return { v: val, s: tone ? SCR.toneOf(tone) : z }; }); });
    var rows = head.concat([cols.map(function (c) { return { v: c.label, s: 'head' }; })]).concat(body);
    if (out.foot) rows = rows.concat([[], [{ v: out.foot.replace(/ ?Click [^.]*\./g, ''), s: 'sub' }]]);
    return G.XL.write([{ name: title.slice(0, 30).replace(/[\\/?*\[\]:]/g, ' '), headAt: hr, filter: body.length ? { from: hr, to: hr + body.length } : null, widths: cols.map(function (c) { return c.al === 'r' ? 13 : c.kind === 'tag' ? 22 : /item|what|note|from|still|prns/i.test(c.k + c.label) ? 40 : 18; }), rows: rows }]);
  };
  var PersonPick = function (p) {
    var tS = useState(p.value || ''); R.useEffect(function () { tS[1](p.value || ''); }, [p.value]);
    return html`<span className="per-f"><input className=${'inp tb-f ' + (p.value ? 'set' : '')} list="rep-people" aria-label="Person" placeholder="Person: everyone" value=${tS[0]} onChange=${function (e) { var v = e.target.value; tS[1](v); if (!v) p.set(''); else if (p.list.indexOf(v) >= 0) p.set(v); }} />
      <datalist id="rep-people">${p.list.map(function (w) { return html`<option key=${w} value=${w} />`; })}</datalist>${p.value ? html`<button type="button" className="btn link" onClick=${function () { p.set(''); }}>Everyone</button>` : null}</span>`;
  };
  /* From–to dates with quick picks; used by every report that has a period */
  var month0 = function () { return ERP.TODAY.slice(0, 8) + '01'; };
  SCR.DateRange = function (p) {
    var f = p.from || '', t = p.to || '', quick = [['', '', 'Everything'], [month0(), ERP.TODAY, 'This month'], [ERP.addDays(ERP.TODAY, -6), ERP.TODAY, 'Last 7 days'], [ERP.addDays(ERP.TODAY, -29), ERP.TODAY, 'Last 30 days']];
    var on = quick.filter(function (q) { return q[0] === f && q[1] === t; })[0];
    return html`<span className="drange">
      <select className=${'inp tb-f ' + (f || t ? 'set' : '')} aria-label="Period" value=${on ? on[2] : 'custom'} onChange=${function (e) { var q = quick.filter(function (x) { return x[2] === e.target.value; })[0]; if (q) p.set(q[0], q[1]); }}>${quick.map(function (q) { return html`<option key=${q[2]} value=${q[2]}>${'Period: ' + q[2].toLowerCase()}</option>`; })}${on ? null : html`<option value="custom">Period: dates below</option>`}</select>
      <label className="dr-d"><span>From</span><input type="date" className="inp" aria-label="From" value=${f} max=${t || ERP.TODAY} onChange=${function (e) { p.set(e.target.value, t); }} /></label>
      <label className="dr-d"><span>To</span><input type="date" className="inp" aria-label="To" value=${t} min=${f || undefined} max=${ERP.TODAY} onChange=${function (e) { p.set(f, e.target.value); }} /></label>
    </span>`;
  };
  SCR.ReportCenter = function () {
    var ctx = UI.use(), S = ctx.S, reps = ERP.reportsFor(S, ctx.uid), qS = useState(''), catS = useState('All'), pinS = useState(function () { return pref.get('pins', ctx.uid); }), mineS = useState(function () { return pref.get('mine', ctx.uid); });
    var q = qS[0].trim().toLowerCase(), cat = catS[0], pins = pinS[0], mine = mineS[0].filter(function (m) { return reps.some(function (r) { return r.id === m.rep; }); });
    var recent = pref.get('recent', ctx.uid).filter(function (id) { return reps.some(function (r) { return r.id === id; }); }).slice(0, 4);
    var counts = R.useMemo(function () { var c = {}; reps.forEach(function (r) { try { c[r.id] = ERP.runReport(S, ctx.uid, r.id, {}).rows.length; } catch (e) { c[r.id] = null; } }); return c; }, [S, ctx.uid]);
    var match = function (r) { return (cat === 'All' || r.area === cat) && (!q || (r.title + ' ' + r.desc + ' ' + r.area).toLowerCase().indexOf(q) >= 0); };
    var togglePin = function (id) { var n = pins.indexOf(id) >= 0 ? pins.filter(function (x) { return x !== id; }) : pins.concat([id]); pinS[1](n); pref.set('pins', ctx.uid, n); };
    var byId = function (id) { return reps.filter(function (r) { return r.id === id; })[0]; };
    var card = function (r) { var on = pins.indexOf(r.id) >= 0, n = counts[r.id]; return html`<div key=${r.id} className="rcard">
      <button type="button" className="rc-open" onClick=${function () { ctx.nav('report', { id: r.id }); }}><span className="rc-ic"><${UI.Icon} name=${AREA_IC[r.area] || 'chart'} size=${18} /></span><span className="rc-t"><b>${r.title}</b><small>${r.desc}</small></span>${n != null ? html`<span className="rc-n">${n + (n === 1 ? ' row' : ' rows')}</span>` : null}</button>
      <button type="button" className=${'rc-pin ' + (on ? 'on' : '')} aria-pressed=${on ? 'true' : 'false'} title=${on ? 'Unpin' : 'Pin to the top'} aria-label=${(on ? 'Unpin ' : 'Pin ') + r.title} onClick=${function () { togglePin(r.id); }}><${UI.Icon} name="star" size=${16} /></button>
    </div>`; };
    var mineCard = function (m) { var base = byId(m.rep); return html`<div key=${m.id} className="rcard">
      <button type="button" className="rc-open" onClick=${function () { ctx.nav('report', { id: m.rep, v: m.id, name: m.name }); }}><span className="rc-ic" style=${{ background: 'var(--ybg)', color: 'var(--st-attn)' }}><${UI.Icon} name="person" size=${18} /></span><span className="rc-t"><b>${m.name}</b><small>${'Your version of ' + base.title + (m.table && m.table.group ? ' · grouped' : '') + (m.table && (m.table.q || Object.keys(m.table.flt || {}).some(function (k) { return m.table.flt[k]; })) ? ' · filtered' : '')}</small></span><span className="rc-n">${'Saved ' + ERP.d(m.at)}</span></button>
      <button type="button" className="rc-pin" title="Delete this saved version" aria-label=${'Delete ' + m.name} onClick=${function () { var n = mineS[0].filter(function (x) { return x.id !== m.id; }); mineS[1](n); pref.set('mine', ctx.uid, n); }}><${UI.Icon} name="x" size=${16} /></button>
    </div>`; };
    var pill = function (r) { return html`<button key=${r.id} type="button" className="rpill" onClick=${function () { ctx.nav('report', { id: r.id }); }}>${r.title}</button>`; };
    var found = reps.filter(match), areas = ERP.REPORT_AREAS.filter(function (a) { return reps.some(function (r) { return r.area === a; }); });
    return html`<${R.Fragment}>
      <div className="gap" style=${{ alignItems: 'stretch' }}>
        <label className="tb-s" style=${{ maxWidth: '520px', minHeight: '46px', fontSize: '15px', flex: '1 1 260px' }}><${UI.Icon} name="search" /><input type="search" value=${qS[0]} placeholder=${'Find a report — ' + reps.length + ' open to you'} aria-label="Find a report" onChange=${function (e) { qS[1](e.target.value); }} /></label>
      </div>
      ${SCR.ConsolForm && ['MGMT', 'GM'].indexOf(ctx.role) >= 0 && !q && cat === 'All' ? html`<${SCR.ConsolForm} />` : null}
      ${ctx.role === 'PROC' && !q && cat === 'All' ? html`<div className="rgrid"><div className="rcard"><button type="button" className="rc-open" onClick=${function () { ctx.nav('trends'); }}><span className="rc-ic"><${UI.Icon} name="trend" size=${18} /></span><span className="rc-t"><b>Charts and trends</b><small>Buying, stock and material over the months, drawn as charts. Click any chart for the rows behind it.</small></span><${UI.Icon} name="chevr" size=${16} /></button></div></div>` : null}
      <${UI.Chips} items=${[{ label: 'All', n: reps.length, on: cat === 'All', go: function () { catS[1]('All'); } }].concat(areas.map(function (a) { return { label: a, n: reps.filter(function (r) { return r.area === a; }).length, on: cat === a, go: function () { catS[1](a); } }; }))} />
      ${!q && cat === 'All' && mine.length ? html`<section><div className="sec-h"><${UI.Icon} name="person" size=${15} /><b>My reports</b><span className="muted">${mine.length}</span></div><div className="rgrid">${mine.map(mineCard)}</div></section>` : null}
      ${!q && cat === 'All' && (pins.length || recent.length) ? html`<div className="rquick">${pins.length ? html`<div className="rq"><span className="rq-l"><${UI.Icon} name="star" size=${14} />Pinned</span>${pins.map(byId).filter(Boolean).map(pill)}</div>` : null}${recent.length ? html`<div className="rq"><span className="rq-l"><${UI.Icon} name="clock" size=${14} />Recent</span>${recent.map(byId).filter(Boolean).map(pill)}</div>` : null}</div>` : null}
      ${areas.map(function (a) { var rs = found.filter(function (r) { return r.area === a; }); if (!rs.length) return null;
        return html`<section key=${a}><div className="sec-h"><${UI.Icon} name=${AREA_IC[a]} size=${15} /><b>${a}</b><span className="muted">${rs.length}</span></div><div className="rgrid">${rs.map(card)}</div></section>`; })}
      ${(q || cat !== 'All') && !found.length ? html`<${UI.Card}><${UI.Empty} title=${q ? 'No report matches “' + qS[0] + '”' : 'No report here'}>Try a shorter word, like “stock”, “bill” or “PRN”.</${UI.Empty}></${UI.Card}>` : null}
      <p className="muted" style=${{ fontSize: '13px', margin: 0 }}>${'Every report shows only your projects, and only the money a ' + ERP.ROLES[ctx.role].label + ' login may see. In any report you can search, sort, filter, group with totals, hide columns, copy the rows — and save your own version.'}</p>
    </${R.Fragment}>`;
  };
  SCR.Report = function (p) {
    var ctx = UI.use(), S = ctx.S, rep = ERP.REPORTS.filter(function (r) { return r.id === p.id; })[0];
    var saved = p.v ? pref.get('mine', ctx.uid).filter(function (m) { return m.id === p.v; })[0] : null;
    var F0 = { project: 'ALL', period: 'all', place: 'ALL', from: '', to: '', item: 'ALL', person: '', kind: 'ALL' };
    var fS = useState(function () { var d = Object.assign({}, F0); if (rep && rep.filters.indexOf('project') >= 0 && ctx.sc.length === 1 && ERP.scope(S, ctx.uid).length > 1) d.project = ctx.sc[0]; return Object.assign(d, saved && saved.f ? saved.f : {}, p.f || {}); }), f = fS[0], set = function (k) { return function (e) { var n = Object.assign({}, f); n[k] = e.target.value; fS[1](n); }; };
    var setF = function (o) { fS[1](Object.assign({}, f, o)); };
    var dlS = useState(false);
    var pickS = useState(saved ? saved.pick || null : null), tblRef = R.useRef(saved ? saved.table || {} : {}), saveS = useState(null);
    R.useEffect(function () { if (!rep) return; var r = pref.get('recent', ctx.uid).filter(function (x) { return x !== rep.id; }); pref.set('recent', ctx.uid, [rep.id].concat(r).slice(0, 8)); }, [p.id]);
    if (!rep) return html`<${UI.Empty} title="No such report" />`;
    var out;
    try { out = ERP.runReport(S, ctx.uid, rep.id, f); } catch (e) { return html`<${UI.Banner} tone="bad">${e.message}</${UI.Banner}>`; }
    var places = [['ALL', 'Where: everywhere you can see']].concat(['MGMT', 'GM', 'STORE', 'PROC'].indexOf(ctx.role) >= 0 ? [['STORE', 'Central store']] : []).concat(ctx.sc.map(function (x) { return [x, S.projects[x].name]; }));
    var sel = function (k, opts, on) { return html`<select className=${'inp tb-f ' + (on ? 'set' : '')} value=${f[k]} onChange=${set(k)} aria-label=${k}>${opts.map(function (o) { return html`<option key=${o[0]} value=${o[0]}>${o[1]}</option>`; })}</select>`; };
    var nf = (f.project !== 'ALL' ? 1 : 0) + (f.place !== 'ALL' ? 1 : 0) + (f.period !== 'all' ? 1 : 0) + (f.from || f.to ? 1 : 0) + (f.item !== 'ALL' ? 1 : 0) + (f.person ? 1 : 0) + (f.kind !== 'ALL' ? 1 : 0);
    var has = function (k) { return rep.filters.indexOf(k) >= 0; }, opt = function (k) { return rep.options && rep.options[k] ? rep.options[k](S, ctx.uid) : []; };
    var fileName = rep.title + (f.project !== 'ALL' && S.projects[f.project] ? ' - ' + S.projects[f.project].name : '') + (f.person ? ' - ' + f.person : '') + (f.from || f.to ? ' - ' + (f.from || 'start') + ' to ' + (f.to || ERP.TODAY) : '');
    var download = async function (kind) { dlS[1](false); try { var where = f.project !== 'ALL' && S.projects[f.project] ? S.projects[f.project].name : 'All your sites', fl = [f.person ? 'Person: ' + f.person : '', f.item !== 'ALL' ? 'Item: ' + ERP.iname(f.item) : '', f.kind !== 'ALL' && rep.kinds ? (rep.kinds.filter(function (k) { return k[0] === f.kind; })[0] || ['', ''])[1] : (rep.kinds ? rep.kinds[0][1] : ''), f.from || f.to ? 'Period: ' + (f.from ? ERP.d(f.from, true) : 'start') + ' to ' + (f.to ? ERP.d(f.to, true) : 'today') : 'Period: everything'].filter(Boolean); var b = kind === 'pdf' ? SCR.reportPdf(S, rep.title, where, out, fl) : SCR.reportXlsx(rep.title, out, where, fl); var r = await G.XL.save(fileName.replace(/[\\/:*?"<>|]/g, '-') + (kind === 'pdf' ? '.pdf' : '.xlsx'), b); if (r === 'saved') ctx.toast(rep.title + ' downloaded.'); } catch (e) { ctx.toast(e.message || 'The download did not go through', 'bad'); } };
    var snapshot = function (name, id) { return { id: id || 'v' + Date.now().toString(36), rep: rep.id, name: name, f: f, pick: pickS[0], table: tblRef.current, at: ERP.TODAY }; };
    var store = function (v, replace) { var list = pref.get('mine', ctx.uid).filter(function (m) { return m.id !== v.id; }); pref.set('mine', ctx.uid, list.concat([v])); ctx.toast(replace ? '“' + v.name + '” updated.' : '“' + v.name + '” saved to My reports in the Report center.'); };
    return html`<${R.Fragment}>
      ${saved ? html`<${UI.Banner} tone="info" act=${html`<div className="gap"><${UI.Btn} kind="sm" onClick=${function () { store(snapshot(saved.name, saved.id), true); }}>Update with what I see now</${UI.Btn}><${UI.Btn} kind="sm" onClick=${function () { ctx.nav('report', { id: rep.id }); }}>Open the standard report</${UI.Btn}></div>`}><b>${saved.name}</b> — your saved version of ${rep.title}. Change anything below and update it, or save it again under a new name.</${UI.Banner}>` : null}
      <div className="gap fbar">
        ${rep.filters.length ? html`<span className="lbl">Show</span>` : html`<span className="muted" style=${{ fontSize: '13px' }}>Search, filter, sort or group the rows, then save it as your own report.</span>`}
        ${rep.filters.indexOf('project') >= 0 ? sel('project', [['ALL', 'Project: all yours']].concat(ctx.sc.map(function (x) { return [x, S.projects[x].name]; })), f.project !== 'ALL') : null}
        ${rep.filters.indexOf('place') >= 0 ? sel('place', places, f.place !== 'ALL') : null}
        ${has('kind') && rep.kinds ? sel('kind', rep.kinds, f.kind !== 'ALL') : null}
        ${has('person') ? html`<${PersonPick} value=${f.person} list=${opt('person')} set=${function (v) { setF({ person: v, item: v ? f.item : 'ALL' }); }} />` : null}
        ${has('item') ? sel('item', [['ALL', 'Item: all']].concat(opt('item')), f.item !== 'ALL') : null}
        ${has('period') || has('dates') ? html`<${SCR.DateRange} from=${f.from} to=${f.to} set=${function (a, b) { setF({ from: a, to: b, period: 'all' }); }} />` : null}
        ${nf ? html`<button type="button" className="btn link" onClick=${function () { fS[1](Object.assign({}, F0)); }}>Reset</button>` : null}
        <span className="sp" style=${{ flex: 1 }}></span>
        <span className="dl-wrap"><${UI.Btn} kind="sm" icon="down" onClick=${function () { dlS[1](!dlS[0]); }}>Download</${UI.Btn}>${dlS[0] ? html`<div className="dl-menu" role="menu"><button type="button" role="menuitem" onClick=${function () { download('pdf'); }}>PDF</button><button type="button" role="menuitem" onClick=${function () { download('xlsx'); }}>Excel</button></div>` : null}</span>
        <${UI.Btn} kind="sm" icon="person" onClick=${function () { saveS[1]({ name: saved ? saved.name + ' (copy)' : rep.title + ' — mine' }); }}>${saved ? 'Save as new' : 'Save my version'}</${UI.Btn}>
      </div>
      ${out.tiles && out.tiles.length ? html`<${UI.Tiles} items=${out.tiles} />` : null}
      ${out.share && SCR.ShareCard ? html`<${SCR.ShareCard} share=${out.share} picked=${pickS[0]} onPick=${pickS[1]} />` : null}
      ${out.chart ? (function () {
        var hayAll = out.rows.map(function (r) { return out.cols.map(function (c) { var v = r[c.k]; return Array.isArray(v) ? v.join(' ') : v == null ? '' : String(v); }).join(' ').toLowerCase(); });
        var pickable = out.chart.horizontal && out.chart.groups.some(function (g) { return hayAll.some(function (h) { return h.indexOf(String(g.label).toLowerCase()) >= 0; }); });
        return html`<${UI.Card} title=${out.chart.title} sub=${(out.chart.unit ? out.chart.unit + ' · ' : '') + (pickable ? 'click a bar to show only those rows below' : '')}><${UI.Chart} groups=${out.chart.groups} series=${out.chart.series} horizontal=${out.chart.horizontal} max=${out.chart.max} unit=${out.chart.horizontal ? null : out.chart.unit} title=${out.chart.title} picked=${pickable ? pickS[0] : null} onPick=${pickable ? pickS[1] : null} /></${UI.Card}>`;
      })() : null}
      <${UI.Card} flush=${true} foot=${out.foot}>
        <${UI.Table} key=${p.v || 'std'} cols=${out.cols} rows=${out.rows} nav=${ctx.nav} tools=${out.rows.length > 1} visual=${!out.plain && out.rows.length > 3} pick=${pickS[0]} onPick=${pickS[1]} init=${saved ? saved.table : null} onState=${function (st) { tblRef.current = st; }} minw=${Math.max(560, out.cols.length * 110)} empty="Nothing to show for these filters." />
      </${UI.Card}>
      ${out.hidden && out.hidden.length ? html`<${UI.Banner} tone="info">${'Columns with ' + out.hidden.map(function (k) { return { contract: 'contract value', billing: 'billing', cost: 'cost and margin', purchase: 'purchase values', stock: 'stock value', expense: 'expense amounts' }[k]; }).join(', ') + ' are not shown to a ' + ERP.ROLES[ctx.role].label + ' login.'}</${UI.Banner}>` : null}
      ${saveS[0] ? html`<${UI.Modal} title="Save my version" sub="Keeps the filters, search, sorting, grouping and columns you have now. It appears under My reports." onClose=${function () { saveS[1](null); }}
          foot=${html`<span className="sp"></span><${UI.Btn} onClick=${function () { saveS[1](null); }}>Cancel</${UI.Btn}><${UI.Btn} kind="pri" disabled=${!saveS[0].name.trim()} onClick=${function () { var v = snapshot(saveS[0].name.trim()); store(v); saveS[1](null); ctx.nav('report', { id: rep.id, v: v.id, name: v.name }); }}>Save</${UI.Btn}>`}>
          <${UI.Field} label="Name"><${UI.Inp} value=${saveS[0].name} onChange=${function (v) { saveS[1]({ name: v }); }} /></${UI.Field}>
          <p className="muted" style=${{ fontSize: '13px', margin: '10px 0 0' }}>${'Saved for ' + ERP.uname(S, ctx.uid) + ' in this browser. The numbers stay live: opening it later shows today’s data with your settings.'}</p>
        </${UI.Modal}>` : null}
    </${R.Fragment}>`;
  };

  /* ---------------------------------------------------------------- projects */
  SCR.Projects = function () { var ctx = UI.use(); return html`<${R.Fragment}>${ctx.money('cost') ? html`<${SCR.PortfolioTiles} sc=${ctx.sc} />` : null}<${SCR.ProjTable} sc=${ctx.sc} title=${ctx.sc.length + ' projects'} sub="Click a project for its detail." /></${R.Fragment}>`; };
  /* ---------------------------------------------------------------- one project, for the GM and Management
     A short head (where it stands, the work order and the BOQ), four numbers, then tabs. Each tab opens on what is
     still moving; what is finished sits one chip away. */
  var itemsTxt = function (lines) { var t = lines.slice(0, 2).map(function (l) { return ERP.q(l.qty, l.item) + ' ' + ERP.iname(l.item); }).join(', '); return t + (lines.length > 2 ? ' + ' + (lines.length - 2) + ' more' : ''); };
  SCR.Project = function (p) {
    var ctx = UI.use(), S = ctx.S, id = p.id, pr = S.projects[id];
    var tabS = useState(p.tab || 'overview'), docS = useState(null), prS = useState('open'), dcS = useState('coming'), blS = useState('open');
    if (!pr) return html`<${UI.Card}><${UI.Empty} title="No such project" /></${UI.Card}>`;
    var x = ERP.proj(S, id), allIss = ERP.issues(S), h = ERP.health(S, id, allIss), iss = ERP.myIssues(S, ctx.uid, allIss).filter(function (i) { return i.project === id; });
    var cost = ctx.money('cost'), bm = ctx.money('billing'), cm = ctx.money('contract'), b = S.boqs[id], wo = S.wo[id] || [], sign = ['MGMT', 'GM'].indexOf(ctx.role) >= 0;
    var go = function (k) { tabS[1](k); };
    /* PRNs: still to reach the site first, the soonest needed on top */
    var prnAll = S.prns.filter(function (r) { return r.project === id && r.status !== 'draft'; });
    var pDone = function (r) { return r.status === 'approved' && ERP.prnState(S, r).key === 'site'; };
    var pOpen = prnAll.filter(function (r) { return !pDone(r); }).sort(function (a, c) { return a.need < c.need ? -1 : 1; });
    var pFin = prnAll.filter(pDone).sort(function (a, c) { return a.raised < c.raised ? 1 : -1; });
    var pLate = pOpen.filter(function (r) { return r.status === 'approved' && r.need < ERP.TODAY; });
    var left = function (r) { return r.lines.map(function (l) { return { item: l.item, qty: Math.max(0, l.qty - (l.dlv || 0)) }; }).filter(function (l) { return l.qty > 0.0005; }); };
    /* deliveries: challans from the store and supplier orders straight to site */
    var dcs = S.challans.filter(function (d) { return d.to === id; });
    var coming = dcs.filter(function (d) { return d.status !== 'done'; }).map(function (d) { var st = ERP.dcState(d); return { id: d.id, kind: 'Challan from ' + ERP.pname(S, d.from), from: ERP.pname(S, d.from), when: 'sent ' + ERP.d(d.date), _s: d.date, what: itemsTxt(d.lines.map(function (l) { return { item: l.item, qty: l.qty - (l.rcv || 0) }; }).filter(function (l) { return l.qty > 0.0005; })), st: [st.label, st.tone], _go: ['challan', { id: d.id }], _key: d.id }; })
      .concat(S.pos.filter(function (po) { return po.status === 'approved'; }).map(function (po) { var l = po.locs.filter(function (z) { return z.place === id; })[0]; if (!l) return null;
        var rest = Object.keys(l.items).filter(function (it) { return (l.rcv[it] || 0) < l.items[it] - 0.0005; }); if (!rest.length) return null; var late = po.expected < ERP.TODAY;
        return { id: po.id, kind: 'Order · straight from the supplier', from: ERP.SUPPLIERS[po.sup].name, when: 'due ' + ERP.d(po.expected), _s: po.expected, what: itemsTxt(rest.map(function (it) { return { item: it, qty: l.items[it] - (l.rcv[it] || 0) }; })), st: late ? [ERP.dW(ERP.days(po.expected, ERP.TODAY)) + ' late', 'stopped'] : ['Due from the supplier', 'info'], _go: ['po', { id: po.id }], _key: po.id }; }).filter(Boolean))
      .sort(function (a, c) { return a._s < c._s ? -1 : 1; });
    var got = dcs.filter(function (d) { return d.status === 'done'; }).map(function (d) { return { id: d.id, kind: 'Challan', from: ERP.pname(S, d.from), when: d.signedAt ? 'received ' + ERP.d(d.signedAt) : 'sent ' + ERP.d(d.date), _s: d.signedAt || d.date, what: itemsTxt(d.lines), st: ['Received in full', 'done'], _go: ['challan', { id: d.id }], _key: d.id }; })
      .concat(S.pos.reduce(function (acc, po) { (po.rcpts || []).forEach(function (g, i) { if (g.place === id) acc.push({ id: g.doc, kind: 'GRN against ' + po.id, from: ERP.SUPPLIERS[po.sup].name, when: 'received ' + ERP.d(g.date), _s: g.date, what: itemsTxt(Object.keys(g.items).map(function (it) { return { item: it, qty: g.items[it] }; })), st: ['Received', 'done'], _go: ['po', { id: po.id }], _key: po.id + ':' + i }); }); return acc; }, []))
      .sort(function (a, c) { return a._s < c._s ? 1 : -1; });
    /* bills */
    var bills = S.bills.filter(function (z) { return z.project === id; }), bOpen = bills.filter(function (z) { return z.status !== 'raised'; }), bFin = bills.filter(function (z) { return z.status === 'raised'; }).sort(function (a, c) { return a.date < c.date ? 1 : -1; });
    var ms = ERP.MG.months(), mo = cost ? ERP.MG.money(S, [id], ms[0][0], ms[ms.length - 1][0]).total : null;
    /* the head */
    var days = pr.finish ? Math.max(1, ERP.days(pr.start, pr.finish)) : 0, gone = pr.finish ? Math.max(0, Math.min(days, ERP.days(pr.start, ERP.TODAY))) : 0, bf = SCR.boqFacts ? SCR.boqFacts(S, id) : { no: b.no, status: b.status };
    var tiles = cm || cost ? [{ label: 'Contract value', value: ERP.money(x.contract), sub: wo.length + ' work-order lines' },
      { label: 'Billed', value: ERP.money(x.billed), sub: ERP.pct(x.billed, x.contract) + '% of contract · ' + ERP.money(x.billable) + ' left to bill', go: bm ? function () { go('bills'); } : null },
      cost ? { label: 'Margin before labour', value: x.live ? ERP.money(mo.margin) : '—', tone: !x.live ? '' : mo.margin < 0 ? 'stopped' : 'done', sub: mo.billed ? ERP.pct(mo.margin, mo.billed) + '% of billed · cost ' + ERP.money(mo.cost) : 'nothing billed yet', go: sign ? function () { ctx.nav('fin', { project: id }); } : null } : { label: 'Open issues', value: iss.length, tone: iss.length ? 'attention' : '' },
      { label: 'Material at site', value: x.sitePct + '%', sub: 'of the BOQ · ' + x.indPct + '% indented', go: function () { go('boq'); } }]
      : [{ label: 'Indented', value: x.indPct + '%', sub: 'of the BOQ' }, { label: 'At site', value: x.sitePct + '%', sub: 'of the BOQ' }, { label: 'PRNs still to deliver', value: pOpen.length, sub: pLate.length ? pLate.length + ' past needed-by' : 'none late', tone: pLate.length ? 'attention' : '', go: function () { go('prns'); } }, { label: 'Open issues', value: iss.length, tone: iss.length ? 'attention' : '' }];
    var lb = ERP.lastBill(S, id);
    var steps = [{ label: 'Work order', sub: wo.length ? (pr.clientWo || pr.wo) + ' · received' : 'not entered', cls: wo.length ? 'done' : 'now' }, { label: 'BOQ', sub: (b.no || 'not started') + ' · ' + { none: 'not started', draft: 'draft', pending: 'with approval', returned: 'sent back', approved: x.overLines ? 'amendment due' : 'approved' }[b.status], cls: x.stage === 'live' ? 'done' : x.stage === 'amend' ? 'bad' : wo.length ? 'now' : '' }, { label: 'PRNs', sub: x.live ? pOpen.length + ' still to deliver' : 'not yet', cls: x.live ? 'done' : '' }, { label: 'Material at site', sub: x.live ? x.sitePct + '% of the BOQ' : 'not yet', cls: x.live ? (h.key === 'late' ? 'now' : 'done') : '' }, { label: 'Billing', sub: lb ? lb.id + ' · ' + ERP.d(lb.date) : 'not started', cls: lb ? 'done' : '' }];
    var TABS = [['overview', 'Overview'], ['prns', 'PRNs', pOpen.length], ['dlv', 'Deliveries', coming.length]].concat(bm ? [['bills', 'Bills', bOpen.length]] : []).concat([['boq', 'BOQ progress'], ['docs', 'Documents']]);
    var tab = TABS.some(function (t) { return t[0] === tabS[0]; }) ? tabS[0] : 'overview';
    var chips = function (st, items) { return html`<${UI.Chips} items=${items.map(function (c) { return { label: c[1], n: c[2], on: st[0] === c[0], go: function () { st[1](c[0]); } }; })} />`; };
    var prnTable = function (list) {
      var rows = SCR.prnRows(ctx, list).map(function (r, i) { var lf = left(list[i]); r.left = list[i].status !== 'approved' ? 'waits for approval' : lf.length ? itemsTxt(lf) : 'everything is at site'; return r; });
      return html`<${UI.Table} cols=${[{ k: 'id', label: 'PRN', kind: 'code', sub: 'raised' }, { k: 'st', label: 'Where it is', kind: 'tag' }, { k: 'pct', label: 'At site', kind: 'bar' }, { k: 'left', label: 'Still to come' }, { k: 'need', label: 'Needed by', sub: 'needSub' }]} rows=${rows} nav=${ctx.nav} empty="Nothing here." minw=${720} />`;
    };
    var dlvCols = [{ k: 'id', label: 'Document', kind: 'code', sub: 'kind' }, { k: 'what', label: 'What' }, { k: 'when', label: 'When' }, { k: 'st', label: 'State', kind: 'tag' }];
    var docCard = function (o) {
      return html`<article className="pj-doc"><div className="pj-doc-h"><span className="pj-doc-ic"><${UI.Icon} name=${o.icon} size=${20} /></span><span className="t"><b>${o.title}</b><small>${o.no}</small></span><${UI.Tag} tone=${o.tone}>${o.state}</${UI.Tag}></div>
        <dl className="pj-doc-f">${o.facts.map(function (f) { return html`<div key=${f[0]}><dt>${f[0]}</dt><dd>${f[1]}</dd></div>`; })}</dl>
        <div className="pj-doc-a">${o.open ? html`<${UI.Btn} kind="sm pri" icon="eye" onClick=${o.open}>Open</${UI.Btn}>` : null}${o.dl ? html`<${SCR.DocMenu} label="Download" items=${o.dl} />` : null}${o.empty ? html`<span className="muted" style=${{ fontSize: '13px' }}>${o.empty}</span>` : null}</div></article>`;
    };
    return html`<${R.Fragment}>
      <section className="pj-hero">
        <div className="pj-meta"><${UI.Tag} tone=${h.tone}>${h.label}</${UI.Tag}>
          <span><small>Work order</small><b>${wo.length ? (pr.clientWo || pr.wo) : 'Not entered'}</b></span>
          <span><small>BOQ</small><b>${(b.no || 'Not started') + (b.status !== 'none' && b.status !== 'approved' ? ' · ' + bf.status.toLowerCase() : '')}</b></span>
          <span><small>Branch</small><b>${S.branches[pr.branch] ? S.branches[pr.branch].name : '—'}</b></span>
          ${days ? html`<span className="pj-time"><small>${pr.start > ERP.TODAY ? 'Starts ' + ERP.d(pr.start) : 'Day ' + gone + ' of ' + days}</small><span className="bar"><i style=${{ width: ERP.pct(gone, days) + '%' }}></i></span></span>` : null}</div>
        <div className="pj-acts">${wo.length ? html`<${UI.Btn} icon="list" onClick=${function () { docS[1]('wo'); }}>Work order</${UI.Btn}>` : null}${b.status !== 'none' ? html`<${UI.Btn} icon="grid" onClick=${function () { docS[1]('boq'); }}>BOQ</${UI.Btn}>` : null}${sign && cost ? html`<${UI.Btn} icon="wallet" onClick=${function () { ctx.nav('fin', { project: id }); }}>Profit and loss</${UI.Btn}>` : null}</div>
      </section>
      <${UI.Tiles} items=${tiles} />
      <div className="tabbar pj-tabs" role="tablist" aria-label="Project">${TABS.map(function (t) { return html`<button key=${t[0]} type="button" role="tab" aria-selected=${tab === t[0] ? 'true' : 'false'} onClick=${function () { go(t[0]); }}>${t[1]}${t[2] ? html`<span className="pj-tn">${t[2]}</span>` : null}</button>`; })}</div>

      ${tab === 'overview' ? html`<${R.Fragment}>
        <${UI.Card} title="Where the project is"><${UI.Steps} steps=${steps} /></${UI.Card}>
        <div className="pj-ov">
          <${SCR.MiniList} title="Still to reach the site" sub="Open PRNs, the soonest needed first" all=${function () { go('prns'); }} total=${pOpen.length} empty="Every PRN is at site."
            rows=${pOpen.map(function (r) { var st = ERP.prnState(S, r), late = r.status === 'approved' && r.need < ERP.TODAY, lf = left(r); return { k: r.id, t: r.id + ' · needed ' + ERP.d(r.need), s: r.status !== 'approved' ? 'Waits for approval' : lf.length ? itemsTxt(lf) : 'Everything is at site', r: [late ? ERP.dW(ERP.days(r.need, ERP.TODAY)) + ' late' : st.label, late ? 'stopped' : st.tone], go: function () { ctx.nav('prn', { id: r.id }); } }; })} />
          <div className="pj-col">
          <${SCR.MiniList} title="Needs attention" sub="Worked out live from the documents" all=${function () { ctx.nav('issues'); }} total=${iss.length} empty="Nothing needs attention."
            rows=${iss.map(function (i) { return { k: i.key, t: i.title, s: i.kind + ' · ' + (ERP.OWNER[i.owner] || '') + ' acts', r: [ERP.dW(i.days), i.tone], go: i.go ? function () { ctx.nav(i.go[0], i.go[1]); } : null }; })} />
          <${SCR.MiniList} title="Coming to the site" sub="Challans on the road and supplier orders due" all=${function () { go('dlv'); }} total=${coming.length} empty="Nothing is on the way."
            rows=${coming.map(function (d) { return { k: d._key, t: d.id + ' · ' + d.from, s: d.what, r: [d.st[0], d.st[1]], go: function () { ctx.nav(d._go[0], d._go[1]); } }; })} />
          </div>
        </div>
      </${R.Fragment}>` : null}

      ${tab === 'prns' ? html`<${R.Fragment}>
        ${chips(prS, [['open', 'Still to deliver', pOpen.length], ['done', 'Delivered in full', pFin.length], ['all', 'All', prnAll.length]])}
        ${prS[0] === 'open' && pLate.length ? html`<${UI.Banner} tone="warn">${pLate.length + (pLate.length === 1 ? ' PRN is' : ' PRNs are') + ' past the needed-by date: ' + pLate.map(function (r) { return r.id; }).join(', ') + '.'}</${UI.Banner}>` : null}
        <div className="card">${prnTable(prS[0] === 'open' ? pOpen : prS[0] === 'done' ? pFin : pOpen.concat(pFin))}</div>
        <p className="muted pj-note">${prS[0] === 'open' ? 'The soonest needed first. A PRN moves to Delivered in full once the site has received everything on it.' : 'Newest first. Click a PRN for its lines, the challans and orders that carried it.'}</p>
      </${R.Fragment}>` : null}

      ${tab === 'dlv' ? html`<${R.Fragment}>
        ${chips(dcS, [['coming', 'Coming', coming.length], ['got', 'Received', got.length]])}
        <div className="card"><${UI.Table} cols=${dlvCols} rows=${dcS[0] === 'coming' ? coming : got} nav=${ctx.nav} empty=${dcS[0] === 'coming' ? 'Nothing is on the way to this site.' : 'Nothing received yet.'} minw=${680} /></div>
        <p className="muted pj-note">${dcS[0] === 'coming' ? 'Challans from the store that are not received in full, and supplier orders delivering straight to this site — the soonest first.' : 'Every challan received in full and every supplier delivery (GRN) at this site, newest first.'}</p>
      </${R.Fragment}>` : null}

      ${tab === 'bills' ? html`<${R.Fragment}>
        <div className="pj-billsum">${[['Contract', ERP.money(x.contract)], ['Billed', ERP.money(x.billed)], ['In a bill, not raised', ERP.money(x.inBill || 0)], ['Left to bill', ERP.money(x.billable)]].map(function (m) { return html`<div key=${m[0]}><small>${m[0]}</small><b>${m[1]}</b></div>`; })}<span className="pj-bbar"><i className="b" style=${{ width: ERP.pct(x.billed, x.contract) + '%' }}></i><i className="p" style=${{ width: ERP.pct(x.inBill || 0, x.contract) + '%' }}></i><i className="l" style=${{ width: ERP.pct(x.billable, x.contract) + '%' }}></i></span></div>
        ${chips(blS, [['open', 'Open', bOpen.length], ['done', 'Raised to the client', bFin.length]])}
        <div className="card"><${SCR.BillTable} list=${blS[0] === 'open' ? bOpen : bFin} /></div>
      </${R.Fragment}>` : null}

      ${tab === 'boq' ? html`<${UI.Card} title="BOQ against what moved" sub=${(b.no || 'No BOQ') + ' · allowance ' + (b.overPct || 0) + '% over the estimate'} flush=${true} act=${b.status !== 'none' ? html`<${UI.Btn} kind="sm" icon="grid" onClick=${function () { docS[1]('boq'); }}>Open the BOQ</${UI.Btn}>` : null}><${UI.Table} cols=${[{ k: 'd', label: 'Line' }, { k: 'est', label: 'Estimate', al: 'r' }, { k: 'ind', label: 'Indented', al: 'r' }, { k: 'rx', label: 'At site', al: 'r' }, { k: 'iss', label: 'Issued', al: 'r' }, { k: 'use', label: 'Indented vs estimate', kind: 'bar' }]} rows=${x.lines.map(function (l) { return { d: l.ln + '. ' + l.desc, est: ERP.q(l.est, l.item), ind: ERP.q(l.ind, l.item), indTone: l.over ? 'bad' : '', rx: ERP.q(l.rx, l.item), iss: ERP.q(l.iss, l.item), use: [ERP.pct(l.ind, l.est), ERP.pct(l.ind, l.est) + '%' + (l.over ? ' · over' : '')], _key: l.ln }; })} empty="The BOQ is not prepared yet." minw=${760} /></${UI.Card}>` : null}

      ${tab === 'docs' ? html`<${R.Fragment}>
        <div className="pj-docs">
          ${docCard({ icon: 'list', title: 'Work order', no: wo.length ? (pr.clientWo || '—') + ' · ours ' + (pr.wo || '—') : 'Not entered yet', state: !wo.length ? 'Not entered' : ERP.woEditable(S, id) ? 'Can be corrected' : 'Locked', tone: !wo.length ? 'neutral' : ERP.woEditable(S, id) ? 'attention' : 'done',
            facts: [['Client', S.clients[pr.client].name], ['Lines', String(wo.length)]].concat(cm ? [['Contract value', ERP.money(x.contract)]] : []).concat([['Amended lines', String(wo.filter(function (w) { return ERP.amendSum(S, id, w.ln); }).length)]]),
            open: wo.length ? function () { docS[1]('wo'); } : null, dl: wo.length && SCR.woDocs ? SCR.woDocs(ctx, id) : null, empty: wo.length ? '' : 'Planning enters it from the client’s work order.' })}
          ${docCard({ icon: 'grid', title: 'BOQ', no: b.no ? b.no + ' · against ' + (pr.clientWo || pr.wo) : 'Not started yet', state: bf.status, tone: { approved: 'done', pending: 'info', returned: 'stopped', draft: 'neutral', none: 'neutral' }[b.status],
            facts: [['Prepared by', bf.by || '—'], ['Level 1 · GM', bf.l1 || '—'], ['Level 2 · Management', bf.l2 || '—'], ['Allowance · amendments', (bf.allow || '—') + ' · ' + (bf.amends || 0)]],
            open: b.status !== 'none' ? function () { docS[1]('boq'); } : null, dl: b.status !== 'none' && SCR.boqDocs ? SCR.boqDocs(ctx, id) : null, empty: b.status === 'none' ? 'Planning prepares it once the work order is in.' : '' })}
        </div>
        <div className="half">
          <${UI.Card} title="Purchase orders for this project" flush=${true}><${UI.Table} cols=${[{ k: 'id', label: 'Order', kind: 'code', sub: 'sup' }, { k: 'to', label: 'Delivers to' }, { k: 'st', label: 'State', kind: 'tag' }]} rows=${SCR.poRows(ctx, S.pos.filter(function (po) { return ERP.poProjects(S, po).indexOf(id) >= 0; }))} nav=${ctx.nav} empty="No orders." minw=${420} /></${UI.Card}>
          <${UI.Card} title="Expense claims" flush=${true}><${UI.Table} cols=${[{ k: 'id', label: 'Claim', kind: 'code' }, { k: 'what', label: 'What' }].concat(ctx.money('expense') ? [{ k: 'amt', label: 'Amount', al: 'r' }] : []).concat([{ k: 'st', label: 'State', kind: 'tag' }])} rows=${S.expenses.filter(function (e) { return e.project === id && e.status !== 'draft'; }).map(function (e) { return { id: e.id, what: e.cat + ' · ' + e.desc, amt: ERP.inr(e.amt), st: ERP.expState(S, e), _key: e.id }; })} empty="No claims." minw=${420} /></${UI.Card}>
        </div>
      </${R.Fragment}>` : null}

      ${docS[0] === 'wo' && SCR.WoSheet ? html`<${SCR.WoSheet} id=${id} onClose=${function () { docS[1](null); }} />` : null}
      ${docS[0] === 'boq' && SCR.BoqPopup ? html`<${SCR.BoqPopup} project=${id} onClose=${function () { docS[1](null); }} />` : null}
    </${R.Fragment}>`;
  };
  SCR.Depts = function () { var ctx = UI.use(), iss = ERP.myIssues(ctx.S, ctx.uid); return html`<${SCR.DeptCards} sc=${ctx.sc} iss=${iss} />`; };
  SCR.Dept = function (p) {
    var ctx = UI.use(), names = { PLAN: 'Planning', SITE: 'Site', STORE: 'Store', PROC: 'Procurement', BILL: 'Billing' };
    return html`<${R.Fragment}><${UI.Banner} tone="info">${'This is the ' + names[p.dept] + ' department’s own My desk' + (ctx.role === 'GM' ? ', narrowed to your projects' : '') + '. You see the same numbers they do; the buttons that do the work are not shown to you.'}</${UI.Banner}><${SCR.Desk} rk=${p.dept} sc=${ctx.sc} ro=${true} /></${R.Fragment}>`;
  };

  /* ---------------------------------------------------------------- logins and access */
  SCR.Access = function () {
    var ctx = UI.use(), S = ctx.S, addS = useState(null), f = addS[0];
    var mg = ERP.activeMgmt(S).length;
    var rows = Object.keys(S.users).map(function (k) { var u = S.users[k], sees = u.role === 'GM' || u.role === 'PM' || u.role === 'SITE' ? Object.keys(S.projects).filter(function (p) { var x = S.projects[p]; return x.gm === k || x.pm === k || x.head === k || x.keeper === k || x.team.indexOf(k) >= 0; }).map(function (p) { return S.projects[p].name; }).join(', ') || 'no projects yet' : 'every project'; return { name: u.name, email: u.email, role: [ERP.ROLES[u.role].label, 'info'], sees: sees, st: u.active ? ['Active', 'done'] : ['Switched off', 'neutral'], _u: u, _key: k }; });
    var cols = [{ k: 'name', label: 'Name', sub: 'email' }, { k: 'role', label: 'Role', kind: 'tag' }, { k: 'sees', label: 'Sees' }, { k: 'st', label: 'Login', kind: 'tag' }, { k: 'x', label: '', render: function (r) { return r._u.id === ctx.uid ? html`<small className="muted">you</small>` : html`<${UI.Btn} kind="sm" onClick=${function () { ctx.act(function (N) { return ERP.setActive(N, ctx.uid, r._u.id, !r._u.active); }); }}>${r._u.active ? 'Switch off' : 'Switch on'}</${UI.Btn}>`; } }];
    var mx = S.access, cyc = ['', 'see', 'do', 'sign'], word = { '': '—', see: 'See', do: 'Do', sign: 'Sign' }, chg = Object.keys(mx).length;
    return html`<${R.Fragment}>
      ${mg < 2 ? html`<${UI.Banner} tone="warn">Only one Management login is active. Rate comparisons and every second signature need two different Management people, so they will wait until another is switched on.</${UI.Banner}>` : null}
      <${UI.Card} title="Logins" sub=${rows.length + ' people · the project a person sees comes from their place on the project (GM, PM, head, keeper or team)'} flush=${true} act=${html`<${UI.Btn} kind="pri" icon="plus" onClick=${function () { addS[1]({ name: '', email: '', role: 'SITE', password: '' }); }}>Add a login</${UI.Btn}>`}>
        <${UI.Table} cols=${cols} rows=${rows} minw=${760} />
      </${UI.Card}>
      <${UI.Card} title="What each role can do" sub="Click a cell to change it: — → See → Do → Sign. Changed cells are outlined." flush=${true}
        act=${html`<div className="gap"><span className="muted" style=${{ fontSize: '12.5px' }}>${chg ? chg + (chg === 1 ? ' change' : ' changes') : 'No changes'}</span><${UI.Btn} kind="sm" disabled=${!chg} onClick=${function () { ctx.act(function (N) { N.access = {}; return 'Changes undone.'; }); }}>Undo</${UI.Btn}><${UI.Btn} kind="sm pri" disabled=${!chg} onClick=${function () { ctx.toast(chg + (chg === 1 ? ' change' : ' changes') + ' saved. Every login with that role gets the new menu at its next sign-in.'); }}>Save</${UI.Btn}></div>`}
        foot="See = can open it. Do = can create or change it. Sign = approves it. In the build every cell is one rule in backend/src/lib/access.js and the menu is drawn from the same table, so the screen and the server always agree.">
        <div className="tw"><table className="t" style=${{ minWidth: '980px' }}><thead><tr><th>What</th>${ERP.ROLE_ORDER.map(function (r) { return html`<th key=${r}>${ERP.ROLES[r].short}</th>`; })}</tr></thead><tbody>
          ${ERP.ACCESS_ROWS.map(function (row, i) {
            if (!row[1]) return html`<tr key=${i}><td colSpan="9" style=${{ background: 'var(--sunk)', fontWeight: 700, fontSize: '12.5px' }}>${row[0]}</td></tr>`;
            return html`<tr key=${i}><td>${row[0]}</td>${ERP.ROLE_ORDER.map(function (r) { var k = i + '|' + r, v0 = row[1][r] || '', v = k in mx ? mx[k] : v0;
              return html`<td key=${r}><button type="button" className=${'mx-c ' + (v || 'none') + (k in mx ? ' chg' : '')} aria-label=${row[0] + ', ' + ERP.ROLES[r].label + ': ' + word[v]} onClick=${function () { ctx.act(function (N) { var cur = k in N.access ? N.access[k] : v0, nx = cyc[(cyc.indexOf(cur) + 1) % 4]; if (nx === v0) delete N.access[k]; else N.access[k] = nx; }); }}>${word[v]}</button></td>`; })}</tr>`;
          })}
        </tbody></table></div>
      </${UI.Card}>
      ${f ? html`<${UI.Modal} title="Add a login" sub="A new login always gets its own password. Nobody is given the trial password." onClose=${function () { addS[1](null); }}
          foot=${html`<span className="sp"></span><${UI.Btn} onClick=${function () { addS[1](null); }}>Cancel</${UI.Btn}><${UI.Btn} kind="pri" onClick=${function () { var r = ctx.act(function (N) { var id = ERP.addUser(N, ctx.uid, f); return S.users[id] ? '' : f.name + ' can now sign in as ' + ERP.ROLES[f.role].label + '.'; }); if (r !== undefined) addS[1](null); }}>Add login</${UI.Btn}>`}>
          <div className="form">
            <${UI.Field} label="Name"><${UI.Inp} value=${f.name} onChange=${function (v) { addS[1](Object.assign({}, f, { name: v })); }} /></${UI.Field}>
            <${UI.Field} label="Email"><${UI.Inp} type="email" value=${f.email} onChange=${function (v) { addS[1](Object.assign({}, f, { email: v })); }} /></${UI.Field}>
            <${UI.Field} label="Role"><${UI.Sel} value=${f.role} onChange=${function (v) { addS[1](Object.assign({}, f, { role: v })); }} options=${ERP.ROLE_ORDER.map(function (r) { return [r, ERP.ROLES[r].label]; })} /></${UI.Field}>
            <${UI.Field} label="Password" hint="At least 8 characters"><${UI.Inp} type="password" value=${f.password} onChange=${function (v) { addS[1](Object.assign({}, f, { password: v })); }} /></${UI.Field}>
          </div>
          <${UI.Banner} tone="info">Projects are given on the project itself: Planning names the GM, PM, head and store keeper when it sets the project up.</${UI.Banner}>
        </${UI.Modal}>` : null}
    </${R.Fragment}>`;
  };
})(window);
