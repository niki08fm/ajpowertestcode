/* AJ Power ERP prototype — Management: the money month by month, everything still open (and its history), how
   material moves through the store and is used at the sites, and consolidated reports. Each view has two faces:
   a visual one to see the shape, and a statement to read the numbers — one toggle switches between them.
   Summaries first; every row opens the detail behind it. */
(function (G) {
  var R = G.React, ERP = G.ERP, UI = G.UI, html = UI.html, SCR = G.SCR, MG = ERP.MG;
  var useState = R.useState;
  var M = function (v) { return ERP.money(v); };
  var L = function (v) { return Math.round(v / 1e3) / 100; };
  var pct = function (a, b) { return b ? Math.round(a / b * 100) : 0; };
  var signed = function (v) { return (v > 0 ? '+' : v < 0 ? '−' : '') + ERP.money(Math.abs(v)); };
  var chg = function (now, before) { if (!before) return now ? 'new this month' : 'no change'; var d = (now - before) / Math.abs(before) * 100; return (d >= 0 ? '▲ ' : '▼ ') + Math.abs(Math.round(d)) + '% vs last month'; };

  /* ---------------------------------------------------------------- shared parts */
  SCR.ViewSwitch = function (p) {
    return html`<span className="seg mg-sw" role="group" aria-label="View">${[['visual', 'Visual'], ['statement', 'Statement']].map(function (v) {
      return html`<button key=${v[0]} type="button" className=${p.value === v[0] ? 'on' : ''} aria-pressed=${p.value === v[0] ? 'true' : 'false'} onClick=${function () { p.set(v[0]); }}><${UI.Icon} name=${v[0] === 'visual' ? 'chart' : 'list'} size=${14} />${v[1]}</button>`; })}</span>`;
  };
  /* a financial statement: headings, indented lines, totals; numbers right-aligned in tabular figures */
  SCR.Statement = function (p) {
    return html`<div className="mg-st-wrap"><table className="mg-st">
      <thead><tr><th scope="col">${p.first || ''}</th>${p.cols.map(function (c, i) { return html`<th key=${i} scope="col">${c && c.go ? html`<button type="button" className="mg-thb" title=${'Open the P&L of ' + c.label} onClick=${c.go}>${c.label}</button>` : c && c.label != null ? c.label : c}</th>`; })}</tr></thead>
      <tbody>${p.rows.map(function (r, i) {
        if (r.kind === 'head') return html`<tr key=${i} className="h"><th scope="row" colSpan=${p.cols.length + 1}>${r.label}</th></tr>`;
        return html`<tr key=${i} className=${(r.kind || 'line') + (r.go ? ' go' : '')} onClick=${r.go || null} tabIndex=${r.go ? 0 : null} onKeyDown=${r.go ? function (e) { if (e.key === 'Enter') r.go(); } : null}>
          <th scope="row" style=${{ paddingLeft: 14 + (r.indent || 0) * 18 + 'px' }}>${r.label}${r.sub ? html`<small>${r.sub}</small>` : null}</th>
          ${r.vals.map(function (v, j) { var t = r.tones && r.tones[j]; return html`<td key=${j} className=${t ? t + '-t' : ''}>${v}</td>`; })}</tr>`;
      })}</tbody></table></div>`;
  };
  /* margins either side of zero: blue right for profit, red left for loss, the number at the bar's end */
  SCR.DivBars = function (p) {
    var max = Math.max.apply(null, [1].concat(p.rows.map(function (r) { return Math.abs(r.v); })));
    return html`<div className="mg-div">${p.rows.map(function (r) {
      var w = Math.abs(r.v) / max * 50, neg = r.v < 0;
      var inner = [html`<span key="l" className="mg-dl"><b>${r.label}</b>${r.sub ? html`<small>${r.sub}</small>` : null}</span>`,
        html`<span key="b" className="mg-db"><i className="mg-d0"></i>${r.v ? html`<i className=${'mg-dv ' + (neg ? 'neg' : 'pos')} style=${{ width: Math.max(0.6, w) + '%', left: neg ? 50 - w + '%' : '50%' }}></i>` : null}</span>`,
        html`<span key="v" className=${'mg-dn ' + (neg ? 'bad-t' : '')}>${r.text}</span>`];
      return r.go ? html`<button key=${r.label} type="button" className="mg-dr" onClick=${r.go}>${inner}</button>` : html`<div key=${r.label} className="mg-dr">${inner}</div>`;
    })}</div>`;
  };
  var Bars = function (p) { return p.groups.length ? html`<${UI.Chart} horizontal=${true} groups=${p.groups} title=${p.title} unit=${p.unit} picked=${p.picked} onPick=${p.onPick} />` : html`<${UI.Empty} title=${p.empty || 'Nothing in this period'} />`; };
  var dl = function (ctx, title, where, out) {
    return html`<${SCR.DocMenu} kind="" label="Download" items=${[['PDF', function () { SCR.saveFile(ctx, title, SCR.reportPdf(ctx.S, title, where, out, []), '.pdf'); }], ['Excel', function () { SCR.saveFile(ctx, title, SCR.reportXlsx(title, out, where, []), '.xlsx'); }]]} />`;
  };
  var stOut = function (first, cols, rows, foot) {
    var cs = [{ k: 'c0', label: first, al: '' }].concat(cols.map(function (c, i) { return { k: 'c' + (i + 1), label: c && c.label != null ? c.label : c, al: 'r' }; }));
    return { tiles: [], cols: cs, rows: rows.filter(function (r) { return r.kind !== 'head'; }).map(function (r, i) { var o = { c0: (r.indent ? '   ' : '') + r.label, _key: i }; r.vals.forEach(function (v, j) { o['c' + (j + 1)] = v; }); return o; }), foot: foot };
  };
  var selProject = function (ctx, v, set, all) {
    return html`<select className=${'inp tb-f ' + (v !== 'ALL' ? 'set' : '')} aria-label="Project" value=${v} onChange=${function (e) { set(e.target.value); }}><option value="ALL">${all || 'Project: all in view'}</option>${ctx.sc.map(function (p) { return html`<option key=${p} value=${p}>${ctx.S.projects[p].name}</option>`; })}</select>`;
  };
  var selMonth = function (v, set, label, withAll) {
    return html`<select className="inp tb-f set" aria-label=${label || 'Month'} value=${v} onChange=${function (e) { set(e.target.value); }}>${withAll ? html`<option value="ALL">All months</option>` : null}${MG.months().slice().reverse().map(function (m) { return html`<option key=${m[0]} value=${m[0]}>${(label ? label + ': ' : '') + MG.monthName(m[0])}</option>`; })}</select>`;
  };
  var lastMonth = function () { var ms = MG.months(); return ms[ms.length - 1][0]; };

  /* ---------------------------------------------------------------- money: a P&L statement and its pictures */
  var plRows = function (cells, labels) {
    /* cells: [{billed, material, expenses, cats, cost, margin}] one per column */
    var cats = ERP.EXPENSE_CATS.filter(function (c) { return cells.some(function (x) { return x && x.cats && x.cats[c]; }); });
    var v = function (f, tone) { return { vals: cells.map(function (x) { return x == null ? '' : f(x); }), tones: tone ? cells.map(function (x) { return x == null ? '' : tone(x); }) : null }; };
    return [{ kind: 'head', label: 'Income' }, Object.assign({ label: 'RA bills raised to clients', indent: 1 }, v(function (x) { return M(x.billed); })),
      { kind: 'head', label: 'Cost' }, Object.assign({ label: 'Material received at site', sub: 'at the store rate', indent: 1 }, v(function (x) { return M(x.material); })),
      Object.assign({ label: 'Site expenses', sub: 'approved claims', indent: 1 }, v(function (x) { return M(x.expenses); }))]
      .concat(cats.map(function (c) { return Object.assign({ label: c, indent: 2, kind: 'sub' }, v(function (x) { return M(x.cats[c] || 0); })); }))
      .concat([{ label: 'Labour', sub: 'joins in the next stage', indent: 1, kind: 'sub', vals: cells.map(function () { return '—'; }) },
        Object.assign({ label: 'Total cost', kind: 'total' }, v(function (x) { return M(x.cost); })),
        Object.assign({ label: 'Margin after material and expenses', kind: 'grand' }, v(function (x) { return M(x.margin); }, function (x) { return x.margin < 0 ? 'bad' : ''; })),
        Object.assign({ label: 'Margin as % of billed', kind: 'pct' }, v(function (x) { return x.billed ? pct(x.margin, x.billed) + '%' : '—'; }))]);
  };
  var sumCells = function (xs) { var t = { billed: 0, material: 0, expenses: 0, cats: {}, cost: 0, margin: 0 }; xs.forEach(function (x) { t.billed += x.billed; t.material += x.material; t.expenses += x.expenses; t.cost += x.cost; t.margin += x.margin; Object.keys(x.cats).forEach(function (c) { t.cats[c] = (t.cats[c] || 0) + x.cats[c]; }); }); return t; };
  var monthChart = function (months, title) {
    return html`<${UI.Chart} groups=${months.map(function (m) { return { label: m.label, values: [L(m.billed), L(m.cost)] }; })} series=${['Billed', 'Cost']} cls=${['s1', 's3']} unit="₹ lakh" title=${title} />`;
  };
  var costMix = function (x) {
    var parts = [['Material at site', x.material]].concat(Object.keys(x.cats).map(function (c) { return ['Expenses · ' + c, x.cats[c]]; })).filter(function (p) { return p[1] > 0; });
    var big = Math.max.apply(null, [0].concat(parts.map(function (p) { return p[1]; }))) >= 1e5;
    return { groups: parts.map(function (p) { return { label: p[0], values: [big ? L(p[1]) : Math.round(p[1] / 100) / 10] }; }), unit: big ? '₹ lakh' : '₹ thousand' };
  };
  var projRows = function (ctx, ps, open) {
    return ps.filter(function (x) { return x.billed || x.cost; }).sort(function (a, b) { return b.margin - a.margin; }).map(function (x) { return { label: x.name, sub: M(x.billed) + ' billed · ' + M(x.cost) + ' cost', v: x.margin, text: signed(x.margin) + (x.billed ? ' · ' + pct(x.margin, x.billed) + '%' : ''), go: function () { open ? open(x.id) : ctx.nav('fin', { project: x.id }); } }; });
  };
  var projStatement = function (ctx, ps, open) {
    var live = ps.filter(function (x) { return x.billed || x.cost; }), t = sumCells(live);
    return { cols: ['Billed', 'Material', 'Site expenses', 'Margin', 'Margin %'], rows: live.map(function (x) { return { label: x.name, vals: [M(x.billed), M(x.material), M(x.expenses), M(x.margin), x.billed ? pct(x.margin, x.billed) + '%' : '—'], tones: ['', '', '', x.margin < 0 ? 'bad' : '', ''], go: function () { open ? open(x.id) : ctx.nav('fin', { project: x.id }); } }; })
      .concat([{ label: 'All projects', kind: 'grand', vals: [M(t.billed), M(t.material), M(t.expenses), M(t.margin), t.billed ? pct(t.margin, t.billed) + '%' : '—'] }]) };
  };
  /* the value still lying at a site today, at the store rate — it is in the cost already, as it was received */
  var atSite = function (S, p) { if (!S.siteStock || !S.siteStock[p]) return 0; return ERP.sum(Object.keys(S.siteStock[p]), function (it) { return Math.max(0, ERP.siteHand(S, p, it)) * (ERP.ITEMS[it] ? ERP.ITEMS[it].rate : 0); }); };
  /* the P&L with one column per site and a total: the lines run down, the sites run across */
  var sitePL = function (ctx, mo, open, today) {
    var live = mo.projects.filter(function (x) { return x.billed || x.cost; });
    var cols = live.map(function (x) { return { label: x.name, go: open ? function () { open(x.id); } : null }; }).concat(['All sites']);
    var rows = plRows(live.concat([mo.total]));
    if (today) { var hv = live.map(function (x) { return atSite(ctx.S, x.id); }); rows = rows.concat([{ label: 'Memo · material still lying at the site today', sub: 'at the store rate · already inside the cost above', kind: 'sub', vals: hv.concat([ERP.sum(hv, function (v) { return v; })]).map(M) }]); }
    return { cols: cols, rows: rows, live: live };
  };
  var SITE_FOOT = 'A site that has received material but has no RA bill raised yet shows a loss until its next bill. That is timing, not a real loss; the memo line shows how much of the cost is still lying at the site, unused. Labour joins in the next stage, so every margin here is before labour.';
  var FOOT = 'Billed: RA bills raised to the client, by bill date. Material: what reached each site, at the store rate, on the day it arrived. Site expenses: approved amounts, by expense date. Labour joins in the next stage, so the margin here is before labour.';

  var PERIODS = function () { return [['YTD', 'Year to date'], ['ALL', 'Every month']].concat(MG.months().slice().reverse().map(function (m) { return [m[0], MG.monthName(m[0])]; })); };
  var periodOf = function (v) { var ms = MG.months(), last = lastMonth(); return v === 'YTD' ? ['2026-04', last] : v === 'ALL' ? [ms[0][0], last] : [v, v]; };
  SCR.Fin = function (p) {
    p = p || {};
    var ctx = UI.use(), S = ctx.S, mS = useState(lastMonth()), pS = useState(p.project && ctx.sc.indexOf(p.project) >= 0 ? p.project : 'ALL'), vS = useState('visual'), bS = useState(p.by === 'site' ? 'site' : 'all'), perS = useState('YTD');
    var bySite = bS[0] === 'site' && pS[0] === 'ALL', openSite = function (id) { pS[1](id); bS[1]('all'); try { G.scrollTo(0, 0); } catch (e) { /* ignore */ } };
    var bySw = pS[0] === 'ALL' && ctx.sc.length > 1 ? html`<span className="seg mg-sw" role="group" aria-label="Show">${[['all', 'All together', 'wallet'], ['site', 'Site by site', 'building']].map(function (v) { return html`<button key=${v[0]} type="button" className=${bS[0] === v[0] ? 'on' : ''} aria-pressed=${bS[0] === v[0] ? 'true' : 'false'} onClick=${function () { bS[1](v[0]); }}><${UI.Icon} name=${v[2]} size=${14} />${v[1]}</button>`; })}</span>` : null;
    if (bySite) {
      var pr = periodOf(perS[0]), per = PERIODS().filter(function (x) { return x[0] === perS[0]; })[0][1], mo = MG.money(S, ctx.sc, pr[0], pr[1]), today = pr[1] === lastMonth();
      var st = sitePL(ctx, mo, openSite, today), live = st.live.slice().sort(function (a, b) { return b.margin - a.margin; }), t = mo.total;
      var whereS = (ctx.branch && ctx.branch !== 'ALL' ? S.branches[ctx.branch].name + ' branch' : 'All sites') + ' · ' + per;
      var mrows = live.map(function (x) { return { label: x.name, sub: M(x.billed) + ' billed · ' + M(x.cost) + ' cost', v: x.margin, text: signed(x.margin) + (x.billed ? ' · ' + pct(x.margin, x.billed) + '%' : ' · not billed yet'), go: function () { openSite(x.id); } }; });
      var losing = live.filter(function (x) { return x.margin < 0; });
      return html`<${R.Fragment}>
        <div className="mg-bar"><select className="inp tb-f set" aria-label="Period" value=${perS[0]} onChange=${function (e) { perS[1](e.target.value); }}>${PERIODS().map(function (x) { return html`<option key=${x[0]} value=${x[0]}>${'Period: ' + x[1]}</option>`; })}</select>${bySw}<span className="sp"></span><${SCR.ViewSwitch} value=${vS[0]} set=${vS[1]} />${dl(ctx, 'Profit and loss site by site - ' + whereS, whereS, stOut('Line', st.cols, st.rows, SITE_FOOT))}</div>
        <${UI.Tiles} items=${[{ label: 'Sites with billing or cost', value: live.length, sub: 'of ' + ctx.sc.length + ' in view · ' + per },
          { label: 'Best margin', value: live.length ? live[0].name : '—', sub: live.length ? signed(live[0].margin) + (live[0].billed ? ' · ' + pct(live[0].margin, live[0].billed) + '% of billed' : '') : '', go: live.length ? function () { openSite(live[0].id); } : null },
          { label: 'Below zero', value: losing.length, tone: losing.length ? 'attention' : 'done', sub: losing.length ? losing.map(function (x) { return x.name; }).join(', ') : 'every site is above zero' },
          { label: 'All sites, margin', value: M(t.margin), tone: t.margin < 0 ? 'stopped' : 'done', sub: t.billed ? pct(t.margin, t.billed) + '% of billed · before labour' : 'nothing billed' }]} />
        ${vS[0] === 'visual' ? html`<div className="half">
            <${UI.Card} title=${'Margin by site · ' + per} sub="Before labour · click a site for its own P&L">${mrows.length ? html`<${SCR.DivBars} rows=${mrows} />` : html`<${UI.Empty} title="Nothing billed or spent in this period" />`}</${UI.Card}>
            <${UI.Card} title=${'Billed and cost by site · ' + per} sub="Cost is material at site plus site expenses · click a site for its own P&L">${live.length ? html`<div className="mg-pb">${(function () { var mx = Math.max.apply(null, [1].concat(live.map(function (x) { return Math.max(x.billed, x.cost); }))); return live.map(function (x) {
              return html`<button key=${x.id} type="button" className="mg-pr" onClick=${function () { openSite(x.id); }}><b>${x.name}</b><span className="mg-pbars"><span><i className="b" style=${{ width: x.billed / mx * 100 + '%' }}></i><small>${M(x.billed)}</small></span><span><i className="c" style=${{ width: x.cost / mx * 100 + '%' }}></i><small>${M(x.cost)}</small></span></span></button>`; }); })()}
              <div className="mg-pleg"><span><i className="b"></i>Billed</span><span><i className="c"></i>Cost</span></div></div>` : html`<${UI.Empty} title="Nothing in this period" />`}</${UI.Card}>
          </div>${losing.some(function (x) { return !x.billed; }) ? html`<${UI.Banner} tone="info">${losing.filter(function (x) { return !x.billed; }).map(function (x) { return x.name; }).join(', ') + ' received material in this period but has no RA bill raised yet, so it shows a loss until its next bill.'}</${UI.Banner}>` : null}`
          : html`<${UI.Card} title=${'Profit and loss, site by site · ' + per} sub="Before labour · click a site's name for its own P&L" flush=${true} foot=${SITE_FOOT}><${SCR.Statement} first="" cols=${st.cols} rows=${st.rows} /></${UI.Card}>`}
      </${R.Fragment}>`;
    }
    var m = mS[0], pm = MG.prevMonth(m), sc = pS[0] === 'ALL' ? ctx.sc : [pS[0]];
    var all = MG.money(S, sc, MG.months()[0][0], lastMonth()), cur = MG.money(S, sc, m, m), prev = pm ? MG.money(S, sc, pm, pm) : null, ytd = MG.money(S, sc, '2026-04', m);
    var c = cur.total, b = prev ? prev.total : null, name = MG.monthName(m);
    var where = (pS[0] === 'ALL' ? (ctx.branch && ctx.branch !== 'ALL' ? S.branches[ctx.branch].name + ' branch' : 'All projects') : S.projects[pS[0]].name) + ' · ' + name;
    var tiles = [{ label: 'Billed in ' + name.split(' ')[0], value: M(c.billed), sub: chg(c.billed, b && b.billed) }, { label: 'Material at site', value: M(c.material), sub: chg(c.material, b && b.material) },
      { label: 'Site expenses', value: M(c.expenses), sub: chg(c.expenses, b && b.expenses) }, { label: 'Margin before labour', value: M(c.margin), tone: c.margin < 0 ? 'stopped' : 'done', sub: c.billed ? pct(c.margin, c.billed) + '% of billed · year to date ' + M(ytd.total.margin) : 'nothing billed this month · year to date ' + M(ytd.total.margin) }];
    var cols = [name, pm ? MG.monthName(pm) : 'Previous month', 'Year to date'], rows = plRows([c, b, ytd.total]);
    var ps = projStatement(ctx, cur.projects, openSite);
    return html`<${R.Fragment}>
      <div className="mg-bar">${selMonth(m, mS[1], 'Month')}${selProject(ctx, pS[0], pS[1], 'Site: all in view')}${bySw}<span className="sp"></span><${SCR.ViewSwitch} value=${vS[0]} set=${vS[1]} />${dl(ctx, 'Profit and loss - ' + where, where, stOut('Line', cols, rows.concat([{ kind: 'head' }]).concat(ps.rows.map(function (r) { return { label: 'Margin · ' + r.label, vals: [r.vals[3], '', ''] }; })), FOOT))}</div>
      <${UI.Tiles} items=${tiles} />
      ${vS[0] === 'visual' ? html`<${R.Fragment}>
        <${UI.Card} title="Billed and cost, month by month" sub="Cost is material at site plus site expenses; labour joins in the next stage">${monthChart(all.months, 'Billed and cost, month by month')}</${UI.Card}>
        <div className="half">
          ${pS[0] === 'ALL' ? html`<${UI.Card} title=${'Margin by site · ' + name} sub="Before labour · click a site for its own P&L">${projRows(ctx, cur.projects, openSite).length ? html`<${SCR.DivBars} rows=${projRows(ctx, cur.projects, openSite)} />` : html`<${UI.Empty} title="Nothing billed or spent this month" />`}</${UI.Card}>`
            : html`<${UI.Card} title=${'This site, month by month'} sub="Margin before labour" act=${html`<${UI.Btn} kind="sm" onClick=${function () { ctx.nav('project', { id: pS[0] }); }}>Open the site</${UI.Btn}>`}>${html`<${SCR.DivBars} rows=${all.months.filter(function (x) { return x.billed || x.cost; }).map(function (x) { return { label: x.label, sub: M(x.billed) + ' billed · ' + M(x.cost) + ' cost', v: x.margin, text: signed(x.margin) }; })} />`}</${UI.Card}>`}
          <${UI.Card} title=${'Where the cost went · ' + name} sub="Material at site and each kind of site expense"><${Bars} groups=${costMix(c).groups} title="Where the cost went" unit=${costMix(c).unit} /></${UI.Card}>
        </div>
      </${R.Fragment}>` : html`<${R.Fragment}>
        <${UI.Card} title=${'Profit and loss · ' + name} sub="Before labour · this month, last month and the year to date (from April)" flush=${true} foot=${FOOT}><${SCR.Statement} first="" cols=${cols} rows=${rows} /></${UI.Card}>
        ${pS[0] === 'ALL' ? html`<${UI.Card} title=${'By site · ' + name} sub="Click a site for its own P&L · or switch to Site by site for every line" flush=${true}><${SCR.Statement} first="Site" cols=${ps.cols} rows=${ps.rows} /></${UI.Card}>` : null}
      </${R.Fragment}>`}
    </${R.Fragment}>`;
  };

  /* ---------------------------------------------------------------- everything still open, and the history */
  SCR.Tracker = function (p) {
    var ctx = UI.use(), S = ctx.S, tS = useState(p.tab || 'open'), kS = useState(p.type || 'ALL'), pS = useState('ALL');
    var sc = pS[0] === 'ALL' ? ctx.sc : [pS[0]], all = MG.tracker(S, sc, { branch: ctx.branch });
    var open = all.filter(function (r) { return r.open; }), hist = all.filter(function (r) { return !r.open; }), base = tS[0] === 'open' ? open : hist;
    var list = base.filter(function (r) { return kS[0] === 'ALL' || r.type === kS[0]; });
    list.sort(tS[0] === 'open' ? function (a, b) { return b.age - a.age; } : function (a, b) { return (a.closed || '') < (b.closed || '') ? 1 : -1; });
    var types = MG.TYPES.filter(function (t) { return base.some(function (r) { return r.type === t[0]; }); });
    var late = open.filter(function (r) { return r.late; }).length;
    var ageGroups = MG.AGE.map(function (a) { return { label: a[2], values: [open.filter(function (r) { return (kS[0] === 'ALL' || r.type === kS[0]) && r.age >= a[0] && r.age <= a[1]; }).length] }; });
    var cols = tS[0] === 'open'
      ? [{ k: 'id', label: 'Document', kind: 'code', sub: 'tn' }, { k: 'where', label: 'Where' }, { k: 'st', label: 'Where it is now', kind: 'tag' }, { k: 'who', label: 'With' }, { k: 'age', label: 'Waiting', al: 'r' }, { k: 'val', label: 'Value', al: 'r' }]
      : [{ k: 'id', label: 'Document', kind: 'code', sub: 'tn' }, { k: 'where', label: 'Where' }, { k: 'st', label: 'How it ended', kind: 'tag' }, { k: 'since', label: 'Started' }, { k: 'closed', label: 'Closed' }, { k: 'took', label: 'Took', al: 'r' }, { k: 'val', label: 'Value', al: 'r' }];
    var rows = list.map(function (r) { return { id: r.id, tn: r.typeName, where: r.where, st: [r.stage, r.tone], who: r.who || '—', age: r.age ? r.age + (r.age === 1 ? ' day' : ' days') : 'today', ageTone: r.age > 14 ? 'bad' : r.age > 7 ? 'warn' : '', _s_age: r.age, since: r.since ? ERP.d(r.since) : '—', closed: r.closed ? ERP.d(r.closed) : '—', took: r.closed && r.since ? Math.max(0, ERP.days(r.since, r.closed)) + ' days' : '—', _s_took: r.closed && r.since ? ERP.days(r.since, r.closed) : null, val: r.value ? M(r.value) : '—', _s_val: r.value, _go: r.go, _key: r.type + r.id }; });
    var chip = function (k, l, n) { return { label: l, n: n, on: kS[0] === k, go: function () { kS[1](k); } }; };
    return html`<${R.Fragment}>
      <div className="mg-bar"><span className="seg" role="group" aria-label="Open or closed"><button type="button" className=${tS[0] === 'open' ? 'on' : ''} onClick=${function () { tS[1]('open'); }}>${'Pending · ' + open.length}</button><button type="button" className=${tS[0] === 'closed' ? 'on' : ''} onClick=${function () { tS[1]('closed'); }}>${'History · ' + hist.length}</button></span>
        ${selProject(ctx, pS[0], pS[1])}<span className="sp"></span>${dl(ctx, (tS[0] === 'open' ? 'Pending documents' : 'Closed documents') + ' - ' + ERP.TODAY, tS[0] === 'open' ? 'Everything still open' : 'History', { tiles: [], cols: cols.map(function (c) { return { k: c.k, label: c.label, al: c.al || '', kind: c.kind === 'tag' ? 'tag' : '' }; }), rows: rows, foot: '' })}</div>
      ${tS[0] === 'open' ? html`<div className="mg-sum">
        <${UI.Card} title="Open, by type" sub=${open.length + ' documents · ' + late + ' late · click a type to list only those'} flush=${true}><${SCR.TypeList} rows=${open} picked=${kS[0]} onPick=${kS[1]} /></${UI.Card}>
        <${UI.Card} title="How long it has waited" sub=${kS[0] === 'ALL' ? 'Every open document' : MG.TYPES.filter(function (t) { return t[0] === kS[0]; })[0][1]}><${UI.Chart} horizontal=${true} groups=${ageGroups} title="How long it has waited" max=${Math.max(1, Math.max.apply(null, ageGroups.map(function (g) { return g.values[0]; })))} /></${UI.Card}>
      </div>` : null}
      ${tS[0] === 'closed' ? html`<${UI.Chips} items=${[chip('ALL', 'All', base.length)].concat(types.map(function (t) { return chip(t[0], t[1], base.filter(function (r) { return r.type === t[0]; }).length); }))} />` : kS[0] !== 'ALL' ? html`<div className="sw-pick"><span>${'Only ' + MG.TYPES.filter(function (t) { return t[0] === kS[0]; })[0][1].toLowerCase()}</span><button type="button" className="btn link" onClick=${function () { kS[1]('ALL'); }}>Show everything open</button></div>` : null}
      <${UI.Card} flush=${true} foot=${tS[0] === 'open' ? 'Oldest first. Click a row to open the document.' : 'Newest first: every document that has reached its end — delivered, received, raised, decided.'}>
        <${UI.Table} key=${tS[0] + kS[0]} cols=${cols} rows=${rows} nav=${ctx.nav} tools=${rows.length > 6} minw=${820} empty=${tS[0] === 'open' ? 'Nothing open here.' : 'Nothing closed yet.'} />
      </${UI.Card}>
    </${R.Fragment}>`;
  };

  /* ---------------------------------------------------------------- material: the store and the sites */
  var matStatement = function (mt) {
    var st = mt.store, rows = [];
    if (st) rows.push({ kind: 'head', label: 'Central store' }, { label: 'Opening stock', indent: 1, vals: [M(st.open)] }, { label: 'Received from suppliers', indent: 1, vals: [M(st.inV)] }, { label: 'Sent to sites', indent: 1, vals: ['− ' + M(st.outV)] }, { label: 'Written off · damage and missing', indent: 1, vals: ['− ' + M(st.lossV)] }, { label: 'Closing stock', kind: 'total', vals: [M(st.close)] });
    return rows;
  };
  var siteStatement = function (ctx, mt) {
    var ss = mt.sites.filter(function (s) { return s.recv || s.used || s.hand || s.out; });
    return { cols: ['Received', 'Used', 'Sent to other sites', 'Lying there now'], rows: ss.map(function (s) { return { label: s.name, vals: [M(s.recv), M(s.used), s.out ? M(s.out) : '—', M(s.hand)], go: function () { ctx.nav('report', { id: 'consumption', f: { project: s.id } }); } }; })
      .concat(ss.length > 1 ? [{ label: 'All sites', kind: 'grand', vals: [M(mt.recv), M(mt.used), M(ERP.sum(ss, function (s) { return s.out; })), M(mt.hand)] }] : []) };
  };
  var flow = function (mt) {
    var st = mt.store, steps = (st ? [['Received at the store', st.inV, 'from suppliers'], ['Sent to sites', st.outV, 'on challans']] : []).concat([['Received at sites', mt.recv, 'from the store, suppliers and other sites'], ['Used at sites', mt.used, 'issued to the people working, less returns']]);
    var max = Math.max.apply(null, [1].concat(steps.map(function (s) { return s[1]; })));
    return html`<div className="mg-flow">${steps.map(function (s, i) { return html`<div key=${i} className="mg-fs">${i ? html`<span className="mg-arr" aria-hidden="true">→</span>` : null}<span className="mg-fl">${s[0]}</span><b>${M(s[1])}</b><span className="mg-fb"><i style=${{ width: Math.max(1, s[1] / max * 100) + '%' }}></i></span><small>${s[2]}</small></div>`; })}</div>`;
  };
  var MAT_FOOT = 'Values at the store rate. Used is what was issued to the people working less what they returned. Lying there now is today’s site stock.';
  SCR.MgmtMaterial = function () {
    var ctx = UI.use(), S = ctx.S, mS = useState(lastMonth()), pS = useState('ALL'), vS = useState('visual');
    var m = mS[0], from = m === 'ALL' ? MG.months()[0][0] : m, to = m === 'ALL' ? lastMonth() : m, place = pS[0];
    var sc = place === 'ALL' || place === 'STORE' ? ctx.sc : [place], store = place === 'ALL' || place === 'STORE';
    var mt = MG.material(S, place === 'STORE' ? [] : sc, from, to, { store: store }), allM = MG.material(S, place === 'STORE' ? [] : sc, MG.months()[0][0], lastMonth(), { store: store });
    var period = m === 'ALL' ? 'May to October 2026' : MG.monthName(m), ss = siteStatement(ctx, mt);
    var tiles = (mt.store ? [{ label: 'Received at the store', value: M(mt.store.inV), sub: period }, { label: 'Sent to sites', value: M(mt.store.outV), sub: 'store closing ' + M(mt.store.close) }] : [])
      .concat(place === 'STORE' ? [{ label: 'Written off', value: M(mt.store.lossV), sub: 'damage and missing' }] : [{ label: 'Used at sites', value: M(mt.used), sub: 'issued to the people working, less returns' }, { label: 'Lying at sites now', value: M(mt.hand), sub: 'not issued yet' }]);
    var placeSel = html`<select className=${'inp tb-f ' + (place !== 'ALL' ? 'set' : '')} aria-label="Place" value=${place} onChange=${function (e) { pS[1](e.target.value); }}><option value="ALL">Store and every site</option><option value="STORE">Central store only</option>${ctx.sc.map(function (p) { return html`<option key=${p} value=${p}>${S.projects[p].name}</option>`; })}</select>`;
    var stRows = matStatement(mt);
    return html`<${R.Fragment}>
      <div className="mg-bar">${selMonth(m, mS[1], 'Month', true)}${placeSel}<span className="sp"></span><${SCR.ViewSwitch} value=${vS[0]} set=${vS[1]} />${dl(ctx, 'Material movement - ' + period, period, stOut('Line', ['Value'], stRows.concat(ss.rows.map(function (r) { return { label: r.label + ' · used', vals: [r.vals[1]] }; })), MAT_FOOT))}</div>
      <${UI.Tiles} items=${tiles} />
      ${vS[0] === 'visual' ? html`<${R.Fragment}>
        <${UI.Card} title=${'How material moved · ' + period} sub="From the supplier to the store, to the sites, to the people working">${flow(mt)}</${UI.Card}>
        ${place !== 'STORE' ? html`<${UI.Card} title="Received at the store and used at sites, month by month" sub="₹ lakh at the store rate"><${UI.Chart} groups=${allM.months.map(function (x) { return { label: x.label, values: [L(x.recv), L(x.used)] }; })} series=${['Received at the store', 'Used at sites']} cls=${['s1', 's3']} unit="₹ lakh" title="Received and used by month" /></${UI.Card}>
        <div className="half">
          <${UI.Card} title="Used at each site" sub=${period + ' · ₹ lakh'}><${Bars} groups=${mt.sites.filter(function (s) { return s.used > 0; }).map(function (s) { return { label: s.name, values: [L(s.used)] }; })} title="Used at each site" /></${UI.Card}>
          <${UI.Card} title="Most used items" sub=${period + ' · ₹ lakh'}><${Bars} groups=${mt.topItems.slice(0, 6).map(function (x) { return { label: ERP.iname(x.item), sub: ERP.q(x.q, x.item), values: [L(x.v)] }; })} title="Most used items" /></${UI.Card}>
        </div>` : null}
      </${R.Fragment}>` : html`<${R.Fragment}>
        ${stRows.length ? html`<${UI.Card} title=${'Central store · ' + period} flush=${true} foot="Damage and missing come off only after Management approves them."><${SCR.Statement} cols=${['Value']} rows=${stRows} /></${UI.Card}>` : null}
        ${place !== 'STORE' ? html`<${UI.Card} title=${'Sites · ' + period} sub="Click a site for its item-by-item consumption" flush=${true} foot=${MAT_FOOT}><${SCR.Statement} first="Site" cols=${ss.cols} rows=${ss.rows} /></${UI.Card}>` : null}
      </${R.Fragment}>`}
      <div className="mg-more"><span className="muted">In detail:</span>${[['storesum', 'Store stock movement'], ['consumption', 'Consumption at sites'], ['stockall', 'Stock everywhere'], ['reconcile', 'Material reconciliation']].map(function (x) { return html`<button key=${x[0]} type="button" className="btn link" onClick=${function () { ctx.nav('report', { id: x[0] }); }}>${x[1]}</button>`; })}</div>
    </${R.Fragment}>`;
  };

  /* ---------------------------------------------------------------- consolidated reports
     Pick the report and the filters in the Report center, generate it, then switch between the visual and the
     statement. Every number comes from the same calculations as the screens. */
  var KINDS = [['pl', 'Profit and loss', 'Billed against cost, project by project and month by month'], ['cost', 'Cost', 'Material and site expenses by project, category and month'], ['material', 'Material movement', 'The store and use at the sites'], ['pending', 'Pending documents', 'Everything still open, by type and by how long it has waited']];
  SCR.CONSOL = KINDS;
  SCR.ConsolForm = function () {
    var ctx = UI.use(), S = ctx.S, ms = MG.months();
    var fS = useState({ kind: 'pl', branch: ctx.branch || 'ALL', project: 'ALL', from: ms[0][0], to: ms[ms.length - 1][0] }), f = fS[0], set = function (k) { return function (e) { var n = Object.assign({}, f); n[k] = e.target.value; if (k === 'branch') n.project = 'ALL'; fS[1](n); }; };
    var projs = ERP.scope(S, ctx.uid).filter(function (p) { return f.branch === 'ALL' || S.projects[p].branch === f.branch; });
    var bad = f.from > f.to ? 'The first month is after the last' : '';
    return html`<section className="mg-cf">
      <div className="mg-cf-h"><span className="rc-ic"><${UI.Icon} name="grid" size=${18} /></span><span><b>Consolidated report</b><small>One report across branches, projects and months: pick what you need, then generate it. It opens with a visual view and a statement view.</small></span></div>
      <div className="mg-cf-k" role="radiogroup" aria-label="Report">${KINDS.map(function (k) { return html`<button key=${k[0]} type="button" role="radio" aria-checked=${f.kind === k[0] ? 'true' : 'false'} className=${'mg-kind' + (f.kind === k[0] ? ' on' : '')} onClick=${function () { fS[1](Object.assign({}, f, { kind: k[0] })); }}><b>${k[1]}</b><small>${k[2]}</small></button>`; })}</div>
      <div className="mg-cf-f">
        <label><span>Branch</span><select className="inp" value=${f.branch} onChange=${set('branch')}><option value="ALL">All branches</option>${Object.keys(S.branches).map(function (b) { return html`<option key=${b} value=${b}>${S.branches[b].name}</option>`; })}</select></label>
        <label><span>Project</span><select className="inp" value=${f.project} onChange=${set('project')}><option value="ALL">${'All ' + projs.length + ' projects'}</option>${projs.map(function (p) { return html`<option key=${p} value=${p}>${S.projects[p].name}</option>`; })}</select></label>
        <label><span>From</span><select className="inp" value=${f.from} onChange=${set('from')}>${ms.map(function (m) { return html`<option key=${m[0]} value=${m[0]}>${MG.monthName(m[0])}</option>`; })}</select></label>
        <label><span>To</span><select className="inp" value=${f.to} onChange=${set('to')}>${ms.map(function (m) { return html`<option key=${m[0]} value=${m[0]}>${MG.monthName(m[0])}</option>`; })}</select></label>
        <span className="mg-cf-go">${bad ? html`<small className="bad-t">${bad}</small>` : null}<${UI.Btn} kind="pri" icon="chart" disabled=${!!bad} onClick=${function () { ctx.nav('consol', f); }}>Generate consolidated report</${UI.Btn}></span>
      </div>
    </section>`;
  };
  SCR.Consol = function (p) {
    var ctx = UI.use(), S = ctx.S, vS = useState('visual'), kind = KINDS.filter(function (k) { return k[0] === p.kind; })[0] || KINDS[0];
    var sc = MG.scope(S, ctx.uid, { branch: p.branch, project: p.project }), from = p.from || MG.months()[0][0], to = p.to || lastMonth();
    var span = MG.monthName(from) + (to !== from ? ' to ' + MG.monthName(to) : ''), where = (p.project && p.project !== 'ALL' ? S.projects[p.project].name : p.branch && p.branch !== 'ALL' ? S.branches[p.branch].name + ' branch · ' + sc.length + ' projects' : 'All branches · ' + sc.length + ' projects');
    var title = 'Consolidated ' + kind[1].toLowerCase() + ' - ' + where + ' - ' + span;
    var headOf = function (out) { return html`<div className="mg-ch"><div className="mg-chips"><span><small>Report</small><b>${kind[1]}</b></span><span><small>Where</small><b>${where}</b></span><span><small>Period</small><b>${kind[0] === 'pending' ? 'Open today · started ' + span : span}</b></span></div><span className="sp"></span><${UI.Btn} kind="sm" icon="gear" onClick=${function () { ctx.nav('reports'); }}>Change filters</${UI.Btn}><${SCR.ViewSwitch} value=${vS[0]} set=${vS[1]} />${dl(ctx, title, where + ' · ' + span, out)}</div>`; };
    var body = null, out = null, vis = vS[0] === 'visual';
    if (kind[0] === 'pl' || kind[0] === 'cost') {
      var mo = MG.money(S, sc, from, to), t = mo.total, months = mo.months;
      if (kind[0] === 'pl') {
        var cols = months.map(function (m) { return m.label; }).concat(['Total']), rows = plRows(months.concat([t])), sst = sitePL(ctx, mo, function (id) { ctx.nav('fin', { project: id }); }, to === lastMonth());
        out = stOut('Line', cols, rows, FOOT);
        body = html`<${R.Fragment}>
          <${UI.Tiles} items=${[{ label: 'Billed', value: M(t.billed), sub: span }, { label: 'Cost before labour', value: M(t.cost), sub: 'material ' + M(t.material) + ' · expenses ' + M(t.expenses) }, { label: 'Margin before labour', value: M(t.margin), tone: t.margin < 0 ? 'stopped' : 'done', sub: t.billed ? pct(t.margin, t.billed) + '% of billed' : 'nothing billed' }, { label: 'Projects', value: mo.projects.filter(function (x) { return x.billed || x.cost; }).length, sub: 'with billing or cost in the period' }]} />
          ${vis ? html`<${UI.Card} title="Billed and cost, month by month">${monthChart(months, 'Billed and cost')}</${UI.Card}>
            <div className="half"><${UI.Card} title="Margin by project" sub="Before labour">${projRows(ctx, mo.projects).length ? html`<${SCR.DivBars} rows=${projRows(ctx, mo.projects)} />` : html`<${UI.Empty} title="Nothing in this period" />`}</${UI.Card}><${UI.Card} title="Where the cost went" sub="Material at site and each kind of site expense"><${Bars} groups=${costMix(t).groups} title="Where the cost went" unit=${costMix(t).unit} /></${UI.Card}></div>`
            : html`<${UI.Card} title=${'Profit and loss · ' + span} flush=${true} foot=${FOOT}><${SCR.Statement} cols=${cols} rows=${rows} /></${UI.Card}>${sst.live.length > 1 ? html`<${UI.Card} title=${'Site by site · ' + span} sub="Before labour · click a site's name for its own P&L" flush=${true} foot=${SITE_FOOT}><${SCR.Statement} cols=${sst.cols} rows=${sst.rows} /></${UI.Card}>` : null}`}
        </${R.Fragment}>`;
      } else {
        var cats = ERP.EXPENSE_CATS.filter(function (c) { return t.cats[c]; }), live = mo.projects.filter(function (x) { return x.cost; });
        var ccols = ['Material'].concat(cats).concat(['Total cost', 'Share']), crow = function (x) { return [M(x.material)].concat(cats.map(function (c) { return M(x.cats[c] || 0); })).concat([M(x.cost), pct(x.cost, t.cost) + '%']); };
        var crows = live.map(function (x) { return { label: x.name, vals: crow(x), go: function () { ctx.nav('project', { id: x.id }); } }; }).concat([{ label: 'All projects', kind: 'grand', vals: crow(t) }]);
        var mrows = months.map(function (m) { return { label: m.label, vals: [M(m.material), M(m.expenses), M(m.cost)] }; }).concat([{ label: 'Total', kind: 'grand', vals: [M(t.material), M(t.expenses), M(t.cost)] }]);
        out = stOut('Project', ccols, crows, FOOT);
        body = html`<${R.Fragment}>
          <${UI.Tiles} items=${[{ label: 'Cost before labour', value: M(t.cost), sub: span }, { label: 'Material at site', value: M(t.material), sub: pct(t.material, t.cost) + '% of the cost' }, { label: 'Site expenses', value: M(t.expenses), sub: cats.length + (cats.length === 1 ? ' category' : ' categories') }, { label: 'Biggest cost', value: live.length ? live.slice().sort(function (a, b) { return b.cost - a.cost; })[0].name : '—', sub: live.length ? M(Math.max.apply(null, live.map(function (x) { return x.cost; }))) : '' }]} />
          ${vis ? html`<div className="half"><${UI.Card} title="Cost by project" sub="₹ lakh"><${Bars} groups=${live.map(function (x) { return { label: x.name, values: [L(x.cost)] }; })} title="Cost by project" /></${UI.Card}><${UI.Card} title="Cost by type"><${Bars} groups=${costMix(t).groups} title="Cost by type" unit=${costMix(t).unit} /></${UI.Card}></div>
            <${UI.Card} title="Material and site expenses, month by month" sub="₹ lakh"><${UI.Chart} groups=${months.map(function (m) { return { label: m.label, values: [L(m.material), L(m.expenses)] }; })} series=${['Material at site', 'Site expenses']} cls=${['s1', 's3']} unit="₹ lakh" title="Cost by month" /></${UI.Card}>`
            : html`<${UI.Card} title=${'Cost by project · ' + span} flush=${true} foot=${FOOT}><${SCR.Statement} first="Project" cols=${ccols} rows=${crows} /></${UI.Card}><${UI.Card} title="Cost by month" flush=${true}><${SCR.Statement} first="Month" cols=${['Material', 'Site expenses', 'Total cost']} rows=${mrows} /></${UI.Card}>`}
        </${R.Fragment}>`;
      }
    } else if (kind[0] === 'material') {
      var mt = MG.material(S, sc, from, to, { store: !p.project || p.project === 'ALL' }), ss = siteStatement(ctx, mt), sr = matStatement(mt);
      out = stOut('Line', ['Value'], sr.concat(ss.rows.map(function (r) { return { label: r.label + ' · used', vals: [r.vals[1]] }; })), MAT_FOOT);
      body = html`<${R.Fragment}>
        <${UI.Tiles} items=${(mt.store ? [{ label: 'Received at the store', value: M(mt.store.inV) }, { label: 'Sent to sites', value: M(mt.store.outV) }] : []).concat([{ label: 'Used at sites', value: M(mt.used) }, { label: 'Lying at sites now', value: M(mt.hand) }])} />
        ${vis ? html`<${UI.Card} title="How material moved">${flow(mt)}</${UI.Card}><div className="half"><${UI.Card} title="Used at each site" sub="₹ lakh"><${Bars} groups=${mt.sites.filter(function (s) { return s.used > 0; }).map(function (s) { return { label: s.name, values: [L(s.used)] }; })} title="Used at each site" /></${UI.Card}><${UI.Card} title="Most used items" sub="₹ lakh"><${Bars} groups=${mt.topItems.slice(0, 6).map(function (x) { return { label: ERP.iname(x.item), sub: ERP.q(x.q, x.item), values: [L(x.v)] }; })} title="Most used items" /></${UI.Card}></div>`
          : html`${sr.length ? html`<${UI.Card} title=${'Central store · ' + span} flush=${true}><${SCR.Statement} cols=${['Value']} rows=${sr} /></${UI.Card}>` : null}<${UI.Card} title=${'Sites · ' + span} flush=${true} foot=${MAT_FOOT}><${SCR.Statement} first="Site" cols=${ss.cols} rows=${ss.rows} /></${UI.Card}>`}
      </${R.Fragment}>`;
    } else {
      var tr = MG.tracker(S, sc, { branch: p.branch }).filter(function (r) { var mm = (r.since || '').slice(0, 7); return r.open && (!mm || (mm >= from && mm <= to)); });
      var byT = MG.TYPES.map(function (ty) { var rs = tr.filter(function (r) { return r.type === ty[0]; }); return { t: ty, rs: rs }; }).filter(function (x) { return x.rs.length; });
      var prows = []; byT.forEach(function (x) { prows.push({ kind: 'head', label: x.t[1] + ' · ' + x.rs.length }); x.rs.sort(function (a, b) { return b.age - a.age; }).forEach(function (r) { prows.push({ label: r.id + ' · ' + r.where, sub: r.stage, indent: 1, vals: [r.who || '—', r.age + ' days', r.value ? M(r.value) : '—'], tones: ['', r.age > 14 ? 'bad' : r.age > 7 ? 'warn' : '', ''], go: function () { ctx.nav(r.go[0], r.go[1]); } }); }); });
      out = stOut('Document', ['With', 'Waiting', 'Value'], prows, '');
      body = html`<${R.Fragment}>
        <${UI.Tiles} items=${[{ label: 'Open documents', value: tr.length }, { label: 'Late', value: tr.filter(function (r) { return r.late; }).length, tone: tr.some(function (r) { return r.late; }) ? 'stopped' : '' }, { label: 'Waiting over 2 weeks', value: tr.filter(function (r) { return r.age > 14; }).length }, { label: 'Value open', value: M(ERP.sum(tr, function (r) { return r.value || 0; })) }]} />
        ${vis ? html`<div className="half"><${UI.Card} title="Open, by type"><${Bars} groups=${byT.map(function (x) { return { label: x.t[1], values: [x.rs.length] }; })} title="Open by type" /></${UI.Card}><${UI.Card} title="How long it has waited"><${UI.Chart} horizontal=${true} groups=${MG.AGE.map(function (a) { return { label: a[2], values: [tr.filter(function (r) { return r.age >= a[0] && r.age <= a[1]; }).length] }; })} title="How long it has waited" /></${UI.Card}></div>`
          : html`<${UI.Card} title="Everything still open" sub="Oldest first within each type · click one to open it" flush=${true}><${SCR.Statement} first="Document" cols=${['With', 'Waiting', 'Value']} rows=${prows} /></${UI.Card}>`}
      </${R.Fragment}>`;
    }
    return html`<${R.Fragment}>${headOf(out)}${body}</${R.Fragment}>`;
  };


  /* open documents by type, one row each: the count, how many are late, the oldest. Click a row to filter. */
  SCR.TypeList = function (p) {
    var open = p.rows, ts = MG.TYPES.filter(function (t) { return open.some(function (r) { return r.type === t[0]; }); });
    if (!ts.length) return html`<${UI.Empty} title="Nothing open" />`;
    return html`<div className="mg-tl">${ts.map(function (t) {
      var n = open.filter(function (r) { return r.type === t[0]; }), nl = n.filter(function (r) { return r.late; }).length, old = Math.max.apply(null, n.map(function (r) { return r.age; })), on = p.picked === t[0];
      return html`<button key=${t[0]} type="button" className=${'mg-tr' + (on ? ' on' : '')} aria-pressed=${on ? 'true' : 'false'} disabled=${p.ro} onClick=${function () { p.onPick(on ? 'ALL' : t[0]); }}>
        <span className="n">${t[1]}</span>${nl ? html`<span className="tag stopped">${nl + ' late'}</span>` : html`<span></span>`}<span className="o">${'oldest ' + ERP.dW(old)}</span><b>${n.length}</b></button>`;
    })}</div>`;
  };

  /* ---------------------------------------------------------------- desk cards for Management and the GM */
  SCR.MonthCard = function (p) {
    var ctx = UI.use(), S = ctx.S, m = lastMonth(), pm = MG.prevMonth(m), c = MG.money(S, p.sc, m, m).total, b = pm ? MG.money(S, p.sc, pm, pm).total : null, all = MG.money(S, p.sc, MG.months()[0][0], m);
    return html`<${UI.Card} title=${'Money this month · ' + MG.monthName(m)} sub="Before labour" act=${p.ro ? null : html`<${UI.Btn} kind="sm" onClick=${function () { ctx.nav('fin'); }}>Financials</${UI.Btn}>`}>
      <div className="mg-mc"><div className="mg-mc-n">${[['Billed', c.billed, b && b.billed], ['Cost', c.cost, b && b.cost], ['Margin', c.margin, b && b.margin]].map(function (x) { return html`<span key=${x[0]}><small>${x[0]}</small><b className=${x[0] === 'Margin' && x[1] < 0 ? 'bad-t' : ''}>${M(x[1])}</b><em>${chg(x[1], x[2])}</em></span>`; })}</div>
        ${monthChart(all.months, 'Billed and cost by month')}</div></${UI.Card}>`;
  };
  SCR.PendingCard = function (p) {
    var ctx = UI.use(), S = ctx.S, open = MG.tracker(S, p.sc, { branch: ctx.branch }).filter(function (r) { return r.open; });
    return html`<${UI.Card} flush=${true} title="Pending across the company" sub=${open.length + ' documents open · ' + open.filter(function (r) { return r.late; }).length + ' late'} act=${p.ro ? null : html`<${UI.Btn} kind="sm" onClick=${function () { ctx.nav('tracker'); }}>Open the tracker</${UI.Btn}>`}>
      <${SCR.TypeList} rows=${open} ro=${p.ro} onPick=${function (t) { ctx.nav('tracker', { type: t }); }} /></${UI.Card}>`;
  };
})(window);
