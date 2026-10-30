/* AJ Power ERP prototype — Site and Project Manager screens.
   Entry formats follow the live system (frontend/src/pages/Indents.jsx, SiteStore.jsx, Challans.jsx,
   Expenses.jsx, Transfers.jsx): the PRN sheet against BOQ lines, receiving in parts with "Confirm receipt",
   the expense claim form, and the two-step transfer (accept, then dispatch on a challan). */
(function (G) {
  var R = G.React, ERP = G.ERP, UI = G.UI, html = UI.html, SCR = G.SCR;
  var useState = R.useState;
  var num = function (n) { return ERP.num(n); };
  var ra = function (n, isRa) { return isRa ? 'RA' : num(n); };
  var names = function (S, ids) { return ids.map(function (u) { return ERP.uname(S, u); }).join(' or '); };
  var findBy = function (arr, id) { return arr.filter(function (x) { return x.id === id; })[0]; };
  var wrap = function (k) { return function (e) { return e.target.value.replace(/[^0-9.]/g, ''); }; };
  var whoApproves = function (S, p, uid) { var x = S.projects[p], lv = ERP.prnLevels(S, p, uid); if (!lv) return 'You are this site’s project manager, so it needs no approval: once sent it goes straight to the store and Procurement.'; return lv === 1 ? ERP.uname(S, x.pm) + ', the project manager, approves it — one signature.' : 'The site’s GM, ' + ERP.uname(S, x.gm) + ', approves it first (level 1), then Management (level 2).'; };

  /* ================================================================ PRNs */
  /* Where a PRN stands, in a word, and what is still to come on it. */
  var prnTag = function (S, r) { var st = ERP.prnState(S, r); return r.status === 'draft' ? ['Draft · not sent', 'neutral'] : r.status === 'returned' ? ['Sent back', 'stopped'] : r.status === 'pending' ? ['Waiting for approval', 'info'] : st.key === 'site' ? ['Fully received', 'done'] : [st.label, st.tone]; };
  var pendText = function (r) { var ps = ERP.prnLeft(r).filter(function (x) { return x.left > 0.0005; }); return ps.length ? ps.slice(0, 2).map(function (x) { return ERP.q(x.left, x.item) + ' ' + ERP.iname(x.item); }).join(', ') + (ps.length > 2 ? ' + ' + (ps.length - 2) + ' more' : '') : ''; };
  var prnOrder = function (S, r) { if (r.status === 'returned') return 0; if (r.status === 'draft') return 1; return ERP.prnState(S, r).key === 'site' ? 3 : 2; };
  SCR.prnTag = prnTag;
  SCR.Prns = function () {
    var ctx = UI.use(), S = ctx.S;
    var all = S.prns.filter(function (r) { return ctx.sc.indexOf(r.project) >= 0 && (r.status !== 'draft' || r.by === ctx.uid); });
    /* still to come is the working list; drafts and sent-back PRNs need the site; received in full is history */
    var keyOf = function (r) { var o = prnOrder(S, r); return o === 1 || r.status === 'returned' ? 'draft' : o === 3 ? 'done' : 'open'; };
    var n = { open: 0, draft: 0, done: 0 }; all.forEach(function (r) { n[keyOf(r)]++; });
    var fS = useState(n.draft && !n.open ? 'draft' : 'open');
    var back = all.filter(function (r) { return r.status === 'returned'; });
    var list = all.filter(function (r) { return fS[0] === 'all' || keyOf(r) === fS[0]; }).sort(function (a, b) { var x = prnOrder(S, a), y = prnOrder(S, b); if (x !== y) return x - y; return x === 3 ? (a.raised < b.raised ? 1 : -1) : (a.need < b.need ? -1 : 1); });
    var many = ctx.sc.length > 1, pdf = async function () { try { var out = ERP.runReport(S, ctx.uid, 'prnpending', { project: ctx.sc.length === 1 ? ctx.sc[0] : 'ALL' }); var r = await G.XL.save('PRN status - ' + (ctx.sc.length === 1 ? S.projects[ctx.sc[0]].name : 'my sites') + ' - ' + ERP.TODAY + '.pdf', SCR.reportPdf(S, 'PRN status · overall pending', ctx.sc.length === 1 ? S.projects[ctx.sc[0]].name : 'All your sites', out)); if (r === 'saved') ctx.toast('PRN status downloaded.'); } catch (e) { ctx.toast(e.message, 'bad'); } };
    return html`<${R.Fragment}>
      ${back.length ? html`<${UI.Banner} tone="warn"><b>${back.length + (back.length === 1 ? ' PRN' : ' PRNs')} sent back to the site.</b> Open ${back.length === 1 ? 'it' : 'each one'} to see why, change it and send it again.</${UI.Banner}>` : null}
      <div className="gap"><${UI.Chips} items=${[{ label: 'Still to come', n: n.open, on: fS[0] === 'open', go: function () { fS[1]('open'); } }, { label: 'Drafts and sent back', n: n.draft, on: fS[0] === 'draft', go: function () { fS[1]('draft'); } }, { label: 'Received in full', n: n.done, on: fS[0] === 'done', go: function () { fS[1]('done'); } }]} />
        <span style=${{ flex: 1 }}></span><${UI.Btn} kind="sm" icon="down" onClick=${pdf}>PRN status PDF</${UI.Btn}></div>
      <${UI.Card} flush=${true} foot=${fS[0] === 'done' ? 'Every PRN received in full, newest first. The PRN reports in Reports have them all, item by item.' : 'Soonest needed first. Once a PRN is received in full it moves to Received in full.'}>
        <${UI.Table} cols=${[{ k: 'id', label: 'PRN', kind: 'code', sub: 'raised' }].concat(many ? [{ k: 'proj', label: 'Site' }] : []).concat([{ k: 'need', label: 'Needed by' }, { k: 'st', label: 'Status', kind: 'tag' }, { k: 'pct', label: 'Received', kind: 'bar' }, { k: 'pend', label: 'Still to come' }, { k: 'n', label: 'Items', al: 'r' }, { k: 'by', label: 'Raised by' }])}
          rows=${list.map(function (r) { var st = ERP.prnState(S, r), late = st.late && prnOrder(S, r) === 2; return { id: r.id, raised: r.status === 'draft' ? 'not sent' : 'raised ' + ERP.d(r.raised), proj: ERP.pname(S, r.project), need: ERP.d(r.need) + (late ? ' · late' : ''), _s_need: r.need, needTone: late ? 'bad' : '', st: prnTag(S, r), pct: r.status === 'approved' ? [st.pct, st.pct + '%'] : '—', pend: r.status === 'approved' ? pendText(r) || '—' : '—', n: r.lines.length, by: ERP.uname(S, r.by), _go: ['prn', { id: r.id }], _key: r.id }; })}
          nav=${ctx.nav} filters=${['st', 'by']} maxh=${560} empty="No PRNs here." minw=${980} />
      </${UI.Card}>
    </${R.Fragment}>`;
  };

  /* The PRN sheet as an Excel file: the BOQ lines as on screen, with an empty "This PRN" column to fill. */
  var prnSheet = function (S, p, comps, lines, boq) {
    var rows = [['Sl no', 'Item code', 'Description', 'Unit', 'BOQ qty', 'Estimate', 'Already requested', 'This PRN']];
    lines.forEach(function (w) {
      rows.push([String(w.ln), '', w.desc, w.unit, w.qty ? ERP.woQty(S, p, w) : 'RA', w.qty ? (Number((boq.estLine || {})[w.ln]) || 0) + ERP.amendSum(S, p, w.ln) : 'RA', '', '']);
      comps.filter(function (c) { return c.ln === w.ln; }).forEach(function (c) { rows.push([c.ln + c.sub, c.item, ERP.iname(c.item), ERP.ITEMS[c.item].unit, c.ra ? 'RA' : Math.round(c.boqQty * 1000) / 1000, c.ra ? 'RA' : Math.round(c.est * 1000) / 1000, Math.round(c.itemInd * 1000) / 1000, '']); });
    });
    return G.XL.write([
      { name: 'PRN', header: true, widths: [8, 14, 52, 8, 11, 11, 16, 12], rows: rows, validations: [{ type: 'decimal', op: 'greaterThanOrEqual', ref: 'H2:H2000', f: '0', title: 'This PRN', prompt: 'Quantity you need now. On a work-order line it fills every item under it.', error: 'Type a quantity of 0 or more' }] },
      { name: 'How to fill', wrap: true, widths: [100], rows: [['How to fill the PRN — ' + S.projects[p].name + ' · ' + boq.no], ['Type the quantity you need in the “This PRN” column. Leave the rest blank.'], ['On a work-order line (1, 2, 3 …) the quantity fills every item under it, per unit of the line. On an item row (1a, 1b …) it is that item only, and wins over the line.'], ['Do not change the Sl no column. Save as .xlsx and upload it on the Raise a PRN screen.'], ['If quantities are already typed there, you are asked whether to replace them or add these to them.']] }
    ]);
  };
  var readPrnSheet = function (grid, comps) {
    var head = -1, ci = {};
    for (var r = 0; r < Math.min(grid.length, 10) && head < 0; r++) { var cells = grid[r].map(function (c) { return String(c || '').trim().toLowerCase(); }); var sl = cells.findIndex(function (c) { return c === 'sl no' || c === 'sl. no' || c === 'sl'; }), q = cells.findIndex(function (c) { return c === 'this prn' || c.indexOf('this prn') >= 0 || c === 'qty'; }); if (sl >= 0 && q >= 0) { head = r; ci = { sl: sl, q: q }; } }
    if (head < 0) throw new Error('This is not the PRN sheet: the “Sl no” and “This PRN” headings were not found. Download the sheet from this screen and fill that.');
    var byLn = {}, byItem = {}, skipped = 0;
    comps.forEach(function (c) { byLn[String(c.ln)] = 1; byItem[c.ln + c.sub] = c; });
    var wo = {}, item = {};
    grid.slice(head + 1).forEach(function (row) { var sl = String(row[ci.sl] == null ? '' : row[ci.sl]).trim().toLowerCase(), v = String(row[ci.q] == null ? '' : row[ci.q]).trim(); if (!sl || !v) return; var n = Number(v.replace(/,/g, '')); if (!isFinite(n) || n < 0) { skipped++; return; } if (n === 0) return;
      if (byItem[sl]) item[sl] = n; else if (byLn[sl]) wo[sl] = n; else skipped++; });
    var ask = {}; comps.forEach(function (c) { var k = c.ln + '|' + c.item; if (item[c.ln + c.sub] != null) ask[k] = item[c.ln + c.sub]; else if (wo[String(c.ln)] != null) ask[k] = Math.round(c.iq * wo[String(c.ln)] * 1000) / 1000; });
    return { ask: ask, n: Object.keys(ask).length, skipped: skipped };
  };

  /* Before a new PRN: finish a draft, or be sure another PRN is wanted while earlier ones are still open. */
  var BeforeRaise = function (p) {
    var ctx = UI.use(), S = ctx.S, drafts = p.drafts, open = p.open;
    return html`<div style=${{ maxWidth: '860px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
      ${drafts.length ? html`<${UI.Card} title=${drafts.length === 1 ? 'You have a draft PRN' : 'You have ' + drafts.length + ' draft PRNs'} sub="A draft holds nothing against the BOQ. Carry on with it, or delete it if it is not needed any more." flush=${true}>
        <${UI.Table} tools=${false} cols=${[{ k: 'id', label: 'Draft', kind: 'code', sub: 'proj' }, { k: 'need', label: 'Needed by' }, { k: 'what', label: 'What is on it' }, { k: 'x', label: '', render: function (r) { return html`<div className="gap" style=${{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}><${UI.Btn} kind="sm bad" onClick=${function (e) { e.stopPropagation(); ctx.act(function (N) { ERP.discardPrn(N, ctx.uid, r.id); return r.id + ' deleted.'; }); }}>Delete</${UI.Btn}><${UI.Btn} kind="sm pri" onClick=${function (e) { e.stopPropagation(); ctx.nav('prnForm', { id: r.id }); }}>Continue it</${UI.Btn}></div>`; } }]}
          rows=${drafts.map(function (r) { return { id: r.id, proj: ERP.pname(S, r.project), need: ERP.d(r.need), what: r.lines.slice(0, 3).map(function (l) { return ERP.q(l.qty, l.item) + ' ' + ERP.iname(l.item); }).join(', ') + (r.lines.length > 3 ? ' + ' + (r.lines.length - 3) + ' more' : '') || 'nothing typed yet', _key: r.id }; })} />
      </${UI.Card}>` : null}
      ${open.length ? html`<${UI.Card} title=${open.length === 1 ? 'One PRN is still open' : open.length + ' PRNs are still open'} sub="These have material still to come. Check the item is not already on one of them before raising another." flush=${true}>
        <${UI.Table} tools=${false} maxh=${300} cols=${[{ k: 'id', label: 'PRN', kind: 'code', sub: 'raised' }, { k: 'st', label: 'Status', kind: 'tag' }, { k: 'pend', label: 'Still to come' }, { k: 'need', label: 'Needed by' }]}
          rows=${open.map(function (r) { return { id: r.id, raised: 'raised ' + ERP.d(r.raised), st: prnTag(S, r), pend: r.status === 'approved' ? pendText(r) : r.lines.map(function (l) { return ERP.q(l.qty, l.item) + ' ' + ERP.iname(l.item); }).slice(0, 2).join(', '), need: ERP.d(r.need), _go: ['prn', { id: r.id }], _key: r.id }; })} nav=${ctx.nav} />
      </${UI.Card}>` : null}
      <div className="card pad" style=${{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
        <span style=${{ flex: 1, minWidth: '240px' }}><b>${drafts.length && open.length ? 'Still want a new PRN?' : drafts.length ? 'Start a new PRN instead?' : 'Raise another PRN anyway?'}</b><small className="muted" style=${{ display: 'block' }}>${'The new one is a separate PRN' + (drafts.length ? '; your draft stays as it is.' : '.')}</small></span>
        <${UI.Btn} onClick=${function () { ctx.back(); }}>Cancel</${UI.Btn}><${UI.Btn} kind="pri" icon="plus" onClick=${p.go}>Raise a new PRN</${UI.Btn}></div>
    </div>`;
  };

  /* The PRN sheet, as the live system draws it: the BOQ exactly as prepared, work-order line by line.
     A quantity typed on the work-order line fills every item under it (item qty × what was typed);
     any item can be typed over, and then it stops following the line. */
  SCR.PrnForm = function (p) {
    var ctx = UI.use(), S = ctx.S, ex = p.id ? findBy(S.prns, p.id) : null;
    var ok = ctx.sc.filter(function (x) { return S.boqs[x].status === 'approved'; });
    var fS = useState(function () { var a = {}; if (ex) ERP.prnAsk(S, ex).forEach(function (x) { a[x.ln + '|' + x.item] = String(x.qty); }); return { project: ex ? ex.project : ok[0] || '', need: ex ? ex.need : ERP.addDays(ERP.TODAY, 14), ask: a, wo: {}, auto: {} }; });
    var cfS = useState(false), f = fS[0], set = function (patch) { fS[1](Object.assign({}, f, patch)); };
    var goS = useState(!!ex || !!p.fresh), upS = useState(null);
    if (ex && ['draft', 'returned'].indexOf(ex.status) < 0) return html`<${UI.Banner} tone="info">${ex.id} has been sent, so it cannot be changed here.</${UI.Banner}>`;
    if (ex && ex.replace) return html`<${UI.Banner} tone="info">${ex.id} replaces stock sent to another site. Change it from Sent to other sites.</${UI.Banner}>`;
    if (!ok.length) return html`<${UI.Banner} tone="warn">No site of yours has an approved, locked BOQ yet, and a PRN is always raised against one. Planning prepares it; the GM and Management approve it.</${UI.Banner}>`;
    if (!ex && !goS[0]) {
      var drafts = S.prns.filter(function (r) { return r.status === 'draft' && r.by === ctx.uid && ok.indexOf(r.project) >= 0 && !r.replace; });
      var open = S.prns.filter(function (r) { return ok.indexOf(r.project) >= 0 && !r.replace && (r.status === 'pending' || (r.status === 'approved' && ERP.prnState(S, r).key !== 'site')); });
      if (drafts.length || open.length) return html`<${BeforeRaise} drafts=${drafts} open=${open} go=${function () { goS[1](true); }} />`;
    }
    var boq = S.boqs[f.project], pol = ERP.policy(boq), comps = ERP.boqComps(S, f.project), pj = ERP.proj(S, f.project);
    var waiting = {};
    S.prns.forEach(function (r) { if (r === ex || r.project !== f.project || r.status !== 'pending' || r.replace) return; ERP.prnAsk(S, r).forEach(function (a) { var k = a.ln + '|' + a.item; waiting[k] = (waiting[k] || 0) + a.qty; }); });
    var rows = comps.map(function (c) {
      var k = c.ln + '|' + c.item, typed = Number(f.ask[k]) || 0, used = c.ind + (waiting[k] || 0), bal = Math.max(0, c.est - used);
      var free = c.ra && pol.mode !== 'stop', over = free ? 0 : Math.max(0, typed - bal);
      return { c: c, k: k, typed: typed, over: over, bad: over > 0.0005 && (pol.mode === 'stop' || used + typed > c.lim + 0.0005), pct: c.est ? over / c.est * 100 : 0, free: free };
    });
    var asked = rows.filter(function (r) { return r.typed > 0; }), overRows = asked.filter(function (r) { return r.over > 0.0005; });
    var order = [], roll = {};
    asked.forEach(function (r) { var it = r.c.item; if (!roll[it]) { order.push(it); roll[it] = { qty: 0, from: [] }; } roll[it].qty += r.typed; roll[it].from.push(r.c.ln + r.c.sub + '-' + num(r.typed)); });
    var setWo = function (w, v) {
      var n = Number(v), a = Object.assign({}, f.ask), au = Object.assign({}, f.auto), wo = Object.assign({}, f.wo); wo[w.ln] = v;
      comps.filter(function (c) { return c.ln === w.ln; }).forEach(function (c) { var k = c.ln + '|' + c.item; if (!v || !(n > 0)) { delete a[k]; delete au[k]; } else { a[k] = String(Math.round(c.iq * n * 1000) / 1000); au[k] = 1; } });
      set({ ask: a, wo: wo, auto: au });
    };
    var setItem = function (k, v) { var a = Object.assign({}, f.ask), au = Object.assign({}, f.auto); a[k] = v; delete au[k]; set({ ask: a, auto: au }); };
    var save = function (submit) { ctx.act(function (N) { var x = ERP.savePrn(N, ctx.uid, { id: ex ? ex.id : null, project: f.project, need: f.need, ask: asked.map(function (r) { return { ln: r.c.ln, item: r.c.item, qty: r.typed }; }) }, submit); ctx.later(function () { ctx.nav('prn', { id: x.id }); }); return x.id + (!submit ? ' saved as a draft.' : x.status === 'approved' ? ' raised. You are the project manager, so it needs no approval — it goes straight to the store and Procurement.' : ' sent to ' + names(N, ERP.desk(N, 'PRN', x).who) + '.'); }); };
    var send = function () { if (overRows.length && !overRows.some(function (r) { return r.bad; })) { cfS[1](true); return; } save(true); };
    var lines = S.wo[f.project].filter(function (w) { return comps.some(function (c) { return c.ln === w.ln; }); });
    var take = function (r, how) { var a = how === 'replace' ? {} : Object.assign({}, f.ask); Object.keys(r.ask).forEach(function (k) { a[k] = String(how === 'add' ? Math.round(((Number(a[k]) || 0) + r.ask[k]) * 1000) / 1000 : r.ask[k]); }); fS[1](Object.assign({}, f, { ask: a, wo: {}, auto: {} })); upS[1](null); ctx.toast(r.n + (r.n === 1 ? ' item line' : ' item lines') + (how === 'add' ? ' added from ' : ' filled from ') + r.file + (r.skipped ? ' · ' + r.skipped + ' rows skipped (not on this BOQ, or not a number)' : '') + '.'); };
    var onFile = async function (e) { var file = e.target.files && e.target.files[0]; e.target.value = ''; if (!file) return; try { var r = readPrnSheet(await G.XL.readFile(file), comps); if (!r.n) throw new Error('No quantities found in the “This PRN” column of ' + file.name + '.'); r.file = file.name; if (Object.keys(f.ask).some(function (k) { return Number(f.ask[k]) > 0; })) upS[1](r); else take(r, 'replace'); } catch (err) { ctx.toast(err.message || 'That file could not be read', 'bad'); } };
    var getSheet = async function () { try { var r = await G.XL.save('PRN sheet - ' + S.projects[f.project].name + ' - ' + boq.no.replace(/\//g, '-') + '.xlsx', prnSheet(S, f.project, comps, lines, boq)); if (r === 'saved') ctx.toast('PRN sheet downloaded. Fill “This PRN” and upload it here.'); } catch (err) { ctx.toast(err.message, 'bad'); } };
    var polText = pol.mode === 'stop' ? html`On this BOQ the estimate is a <b>hard stop</b>: a PRN cannot ask for more than the estimate. That holds on <b>RA</b> (rate only) lines too.`
      : html`This BOQ allows asking for more than the estimate${pol.mode === 'warn' ? html` — up to <b>${pol.pct}%</b> more` : html` with <b>no ceiling</b>`}. Anything past the estimate is flagged for a BOQ amendment. Lines marked <b>RA</b> (rate only) have no quantity, so ask for what the work needs.`;
    return html`<${R.Fragment}>
      ${ex && ex.returnNote ? html`<${UI.Banner} tone="bad"><b>Sent back:</b> ${ex.returnNote}</${UI.Banner}>` : null}
      <div className="form" style=${{ maxWidth: '720px' }}>
        ${ex ? html`<${UI.Field} label="Site"><div className="inp" style=${{ display: 'flex', alignItems: 'center' }}>${ERP.pname(S, f.project)}</div></${UI.Field}>`
          : html`<${UI.Field} label="Site"><${UI.Sel} value=${f.project} onChange=${function (v) { fS[1]({ project: v, need: f.need, ask: {}, wo: {}, auto: {} }); }} options=${ok.map(function (x) { return [x, S.projects[x].name]; })} /></${UI.Field}>`}
        <${UI.Field} label="Needed at site by"><${UI.Inp} type="date" value=${f.need} min=${ERP.TODAY} onChange=${function (v) { set({ need: v }); }} /></${UI.Field}>
      </div>
      <div className="xl-bar"><${UI.Icon} name="grid" /><span><b>Fill it in Excel instead</b><small>Download this BOQ as a sheet, type what you need in “This PRN”, and upload it back here.</small></span>
        <${UI.Btn} kind="sm" icon="down" onClick=${getSheet}>Download the sheet</${UI.Btn}>
        <label className="btn sm"><${UI.Icon} name="up" />Upload the filled sheet<input type="file" accept=".xlsx,.csv" aria-label="Upload the filled PRN sheet" style=${{ display: 'none' }} onChange=${onFile} /></label></div>
      <${UI.Banner} tone=${pj.stage === 'amend' ? 'warn' : 'info'}>${pj.stage === 'amend' ? html`<b>This BOQ is already past its estimate on ${pj.overLines + (pj.overLines === 1 ? ' line' : ' lines')}</b> and is waiting for an amendment. ` : null}${polText}</${UI.Banner}>
      <${UI.Card} title="BOQ lines" sub=${boq.no + '. “Already requested” is what earlier PRNs asked for that item on this BOQ, whatever line it was on.'} flush=${true}>
        <div className="tw"><table className="bq" style=${{ minWidth: '1060px' }}><thead><tr><th style=${{ width: '58px' }}>Sl no</th><th style=${{ width: '110px' }}>Item code</th><th style=${{ minWidth: '240px' }}>Description</th><th style=${{ width: '64px' }}>Unit</th><th className="r" style=${{ width: '90px' }}>BOQ qty</th><th className="r" style=${{ width: '100px' }}>Estimate</th><th className="r" style=${{ width: '118px' }}>Already requested</th><th className="r" style=${{ width: '120px' }}>This PRN</th><th style=${{ width: '190px' }}>Against estimate</th></tr></thead>
          <tbody>${lines.map(function (w) {
            var mine = rows.filter(function (r) { return r.c.ln === w.ln; }), isRa = !w.qty, wv = f.wo[w.ln] || '';
            var out = [html`<tr key=${'w' + w.ln} className="wo-row"><td className="sn"><b>${w.ln}</b></td><td></td><td><b>${w.desc}</b><small>${'Work order line · ' + mine.length + (mine.length === 1 ? ' item' : ' items')}</small></td><td>${w.unit}</td>
              <td className="r mono"><b>${ra(ERP.woQty(S, f.project, w), isRa)}</b></td><td className="r mono">${ra((Number((boq.estLine || {})[w.ln]) || 0) + ERP.amendSum(S, f.project, w.ln), isRa)}</td><td></td>
              <td><input className="inp num" style=${{ fontWeight: 600 }} placeholder="Qty" inputMode="decimal" title="Type once here and every item under it follows" aria-label=${'Quantity for work order line ' + w.ln + '; fills every item under it'} value=${wv} onChange=${function (e) { setWo(w, wrap()(e)); }} /></td>
              <td>${Number(wv) > 0 ? html`<${UI.Tag} tone="info">${'Fills ' + mine.length + (mine.length === 1 ? ' item' : ' items') + ' below'}</${UI.Tag}>` : html`<small className="muted">Type here to fill every item, or per item below</small>`}</td></tr>`];
            mine.forEach(function (r) {
              var c = r.c, am = ERP.amendSum(S, f.project, w.ln) * c.iq, auto = f.auto[r.k];
              out.push(html`<tr key=${r.k} className="kid" style=${r.typed ? { background: 'var(--brand-soft)' } : null}><td className="sn">${c.ln + c.sub}</td><td><span className="code">${c.item}</span></td><td>${ERP.iname(c.item)}${c.make ? html`<small>${c.make}</small>` : null}</td><td>${ERP.ITEMS[c.item].unit}</td>
                <td className="r mono">${ra(c.boqQty, c.ra)}</td><td className="r mono">${ra(c.est, c.ra)}${am ? html`<small>${'incl. ' + (am > 0 ? '+' : '') + num(am) + ' amended'}</small>` : null}</td>
                <td className="r mono">${c.itemInd > 0 ? num(c.itemInd) : html`<span className="muted">None yet</span>`}</td>
                <td><input className="inp num" placeholder="0" inputMode="decimal" aria-label=${'Quantity of ' + ERP.iname(c.item) + ' on line ' + c.ln + c.sub} title=${auto ? c.iq + ' per unit of the work order line — type over it to change this one item' : null} style=${auto ? { background: 'var(--brand-soft)', borderColor: 'var(--brand)' } : null} value=${f.ask[r.k] || ''} onChange=${function (e) { setItem(r.k, wrap()(e)); }} /></td>
                <td>${auto ? html`<small className="muted" style=${{ display: 'block', marginBottom: '3px' }}>${'From the line · ' + c.iq + ' per unit'}</small>` : null}${!r.typed ? html`<span className="muted">—</span>` : r.over > 0.0005 ? html`<${UI.Tag} tone=${r.bad ? 'stopped' : 'attention'}>${c.ra ? 'RA · hard stop' : num(r.over) + ' over · ' + r.pct.toFixed(1) + '%'}</${UI.Tag}>` : html`<${UI.Tag} tone="done">${r.free ? 'RA · rate only' : 'Within estimate'}</${UI.Tag}>`}</td></tr>`);
            });
            return out;
          })}</tbody></table></div>
      </${UI.Card}>
      ${order.length ? html`<${UI.Card} title="Items on this PRN" sub="After approval the store and Procurement see one line per item, whatever BOQ line it was asked for on" flush=${true}>
        <${UI.Table} tools=${false} cols=${[{ k: 'c', label: 'Item code', kind: 'code' }, { k: 'n', label: 'Item', sub: 'mk' }, { k: 'u', label: 'Unit' }, { k: 'q', label: 'Qty', al: 'r' }, { k: 'from', label: 'From BOQ lines' }]} rows=${order.map(function (it) { return { c: it, n: ERP.iname(it), mk: ERP.ITEMS[it].make, u: ERP.ITEMS[it].unit, q: num(roll[it].qty), from: roll[it].from.join(', '), _key: it }; })} /></${UI.Card}>` : null}
      <div className="card pad" style=${{ display: 'flex', gap: '18px', alignItems: 'center', flexWrap: 'wrap' }}>
        <span><b className="mono" style=${{ fontSize: '18px' }}>${asked.length}</b> <span className="muted">${asked.length === 1 ? 'BOQ line asked for' : 'BOQ lines asked for'}</span></span>
        <span><b className="mono" style=${{ fontSize: '18px' }}>${order.length}</b> <span className="muted">${order.length === 1 ? 'item' : 'items'}</span></span>
        <span><b className=${'mono ' + (overRows.length ? (overRows.some(function (r) { return r.bad; }) ? 'bad-t' : 'warn-t') : '')} style=${{ fontSize: '18px' }}>${overRows.length}</b> <span className="muted">past the estimate</span></span>
        <span className="muted" style=${{ flex: 1, minWidth: '220px', fontSize: '12.5px' }}>${asked.length ? whoApproves(S, f.project, ctx.uid) : 'Type a quantity to continue.'}</span>
        <${UI.Btn} onClick=${function () { ctx.back(); }}>Cancel</${UI.Btn}><${UI.Btn} disabled=${!asked.length} onClick=${function () { save(false); }}>Save as draft</${UI.Btn}><${UI.Btn} kind="pri" disabled=${!asked.length} onClick=${send}>${ERP.prnLevels(S, f.project, ctx.uid) ? 'Send for approval' : 'Raise the PRN'}</${UI.Btn}></div>
      ${upS[0] ? html`<${UI.Modal} title="Quantities are already typed" sub=${upS[0].file + ' has quantities on ' + upS[0].n + (upS[0].n === 1 ? ' item line.' : ' item lines.')} onClose=${function () { upS[1](null); }}
          foot=${html`<${UI.Btn} onClick=${function () { upS[1](null); }}>Cancel</${UI.Btn}><span className="sp"></span><${UI.Btn} onClick=${function () { take(upS[0], 'add'); }}>Add to what is typed</${UI.Btn}><${UI.Btn} kind="pri" onClick=${function () { take(upS[0], 'replace'); }}>Replace what is typed</${UI.Btn}>`}>
        <p style=${{ margin: 0 }}>Replace clears this screen and takes only the sheet’s quantities. Add keeps what you typed and adds the sheet’s quantities to the same lines.</p></${UI.Modal}>` : null}
      ${cfS[0] ? html`<${UI.Modal} title=${'Send with ' + overRows.length + (overRows.length === 1 ? ' line' : ' lines') + ' past the estimate?'} onClose=${function () { cfS[1](false); }}
          foot=${html`<span className="sp"></span><${UI.Btn} onClick=${function () { cfS[1](false); }}>Go back and change it</${UI.Btn}><${UI.Btn} kind="pri" onClick=${function () { cfS[1](false); save(true); }}>Send for approval</${UI.Btn}>`}>
        <p style=${{ margin: 0 }}>The BOQ will read “Amendment due” until Planning records an amendment. Whoever approves this PRN sees the overrun.</p></${UI.Modal}>` : null}
    </${R.Fragment}>`;
  };

  /* Who has it and what happens next, in words. */
  var prnNext = function (S, r) {
    var pm = S.projects[r.project].pm, toPm = pm && pm !== r.by;
    if (r.status === 'draft') return { tone: 'info', now: 'Draft — not sent for approval', then: 'Nothing is held against the BOQ until it is sent. ' + (pm && pm === r.by ? 'Raised by the project manager, so it needs no approval.' : toPm ? ERP.uname(S, pm) + ', the project manager, approves it.' : 'The site’s GM approves it first (level 1), then Management (level 2).') };
    if (r.status === 'pending') { var d = ERP.desk(S, 'PRN', r); if (r.chain.levels === 1) return { tone: 'info', now: 'With ' + names(S, d.who) + ' for approval', then: 'Theirs is the only approval it needs. Once they approve, the store sends it from stock or Procurement orders it.' }; return r.chain.level === 2 ? { tone: 'info', now: 'With ' + names(S, d.who) + ' for approval · level 2 of 2', then: ERP.uname(S, r.chain.signed[0].by) + ' approved level 1. Once Management approves, the store sends it from stock or Procurement orders it.' } : { tone: 'info', now: 'With ' + names(S, d.who) + ' for approval · level 1 of 2', then: 'Next, Management approves (level 2). Nothing is ordered or dispatched until both have approved.' }; }
    if (r.status === 'returned') { var ev = r.chain.events.filter(function (e) { return e.act === 'Sent back'; }).pop(); return { tone: 'warn', now: 'Sent back' + (ev ? ' by ' + ERP.uname(S, ev.by) + ' on ' + ERP.d(ev.at) : ''), quote: r.returnNote, then: 'Change the PRN and send it for approval again. It starts again at level 1.' }; }
    var st = ERP.prnState(S, r); return { tone: st.key === 'site' ? 'ok' : 'info', now: (r.chain && r.chain.levels === 0 ? 'Raised by the project manager · no approval needed · ' : 'Approved · ') + st.label.toLowerCase(), then: st.key === 'site' ? 'Everything asked for has been received at site.' : 'Follow each item below, from Procurement to the site.' };
  };
  /* The PRN status sheet as a PDF: what was asked, what came, what is pending, on which documents. */
  SCR.prnPdf = function (S, r) {
    var P = G.PDF, d = P.doc(), x = S.projects[r.project], st = ERP.prnState(S, r), left = ERP.prnLeft(r);
    var top = function () { return P.head(d, 'PRN STATUS', r.id, 'Printed ' + ERP.d(ERP.TODAY, true)); }, y = top();
    var tag = SCR.prnTag(S, r), TC = function (t) { return (P.TONE[SCR.toneOf(t)] || P.TONE.none)[1]; };
    y = P.kv(d, y, [['Site', x.name], ['Against', r.replace ? 'Replacement stock' : S.boqs[r.project].no], ['Raised by', ERP.uname(S, r.by) + ', ' + ERP.d(r.raised, true)], ['Needed by', ERP.d(r.need, true) + (st.late ? ' (late)' : ''), st.late ? TC('stopped') : null], ['Status', tag[0], TC(tag[1])], ['Approved by', r.chain && r.chain.levels === 0 ? 'Raised by the project manager' : r.chain && r.chain.signed.length ? r.chain.signed.map(function (g) { return ERP.uname(S, g.by); }).join(', ') : '-']]);
    var pend = left.filter(function (z) { return z.left > 0.0005; }).length;
    y = P.tiles(d, y, [{ label: 'Items asked', value: r.lines.length }, { label: 'Received in full', value: r.lines.length - pend, tone: 'good' }, { label: 'Still pending', value: pend, tone: pend ? 'warn' : 'good' }, { label: 'Received so far', value: r.status === 'approved' ? st.pct + '%' : '-', tone: st.pct >= 100 ? 'good' : 'info' }]);
    var where = function (l) { var s = ERP.ls(l); if (r.status !== 'approved') return P.chip(tag[0], SCR.toneOf(tag[1])); if (l.dlv >= l.qty - 0.0005) return P.chip('Received', 'good'); return s.onWay > 0.0005 ? P.chip('On the road', 'info') : s.aside > 0.0005 ? P.chip('At the store', 'info') : s.ord > 0.0005 ? P.chip('Ordered', 'info') : s.cart > 0.0005 ? P.chip('Being bought', 'warn') : s.xfer > 0.0005 ? P.chip('Asked of a site', 'info') : P.chip('With Procurement', 'warn'); };
    y = P.table(d, { y: y, top: top, title: 'Items', titleNote: 'pending first', cols: [{ label: 'Sl', w: 22 }, { label: 'Item code', w: 66 }, { label: 'Item', w: 150 }, { label: 'Unit', w: 30 }, { label: 'Asked', w: 44, al: 'r' }, { label: 'Received', w: 50, al: 'r' }, { label: 'Pending', w: 48, al: 'r' }, { label: 'Received', w: 50 }, { label: 'Where it is', w: 63 }],
      rows: r.lines.map(function (l, i) { return { l: l, i: i, z: left[i] }; }).sort(function (a, b) { return (b.z.left > 0.0005) - (a.z.left > 0.0005) || a.i - b.i; }).map(function (o) { var l = o.l, z = o.z; return [String(o.i + 1), l.item, ERP.iname(l.item), ERP.ITEMS[l.item].unit, ERP.num(l.qty), z.got ? ERP.num(z.got) : '-', z.left > 0.0005 ? { t: ERP.num(z.left), c: '#8a5a00', b: true } : { t: '-', c: '#1e7b3a' }, { t: '', bar: ERP.pct(z.got, l.qty) }, where(l)]; }) });
    var got = ERP.siteReceipts(S, [r.project]).filter(function (g) { return g.prns.indexOf(r.id) >= 0; });
    var coming = ERP.siteIncoming(S, [r.project]).filter(function (g) { return g.prns.indexOf(r.id) >= 0; });
    y = P.table(d, { y: y + 8, top: top, title: 'Deliveries', accent: '#1f4e9c', cols: [{ label: 'Date', w: 58 }, { label: 'Document', w: 72 }, { label: 'From', w: 110 }, { label: 'What', w: 200 }, { label: 'Received by', w: 83 }],
      rows: got.map(function (g) { return [ERP.d(g.date, true), g.doc, g.from, g.lines.filter(function (l) { return !l.prn || l.prn === r.id; }).map(function (l) { return ERP.q(l.qty, l.item) + ' ' + ERP.iname(l.item); }).join(', '), ERP.uname(S, g.by)]; })
        .concat(coming.map(function (g) { return ['on the way', g.doc, g.from, g.lines.filter(function (l) { return !l.prn || l.prn === r.id; }).map(function (l) { return ERP.q(l.qty, l.item) + ' ' + ERP.iname(l.item); }).join(', '), 'not yet received']; })), empty: 'Nothing has been delivered against this PRN yet.' });
    var ev = (r.chain && r.chain.events) || [];
    if (ev.length) P.table(d, { y: y + 8, top: top, title: 'History', accent: '#6b7785', cols: [{ label: 'Date', w: 70 }, { label: 'What happened', w: 150 }, { label: 'By', w: 120 }, { label: 'Note', w: 183 }], rows: ev.map(function (e) { return [ERP.d(e.at, true), e.act, ERP.uname(S, e.by), e.note || '-']; }) });
    d.footer(P.pageFoot('AJ Power Solutions · ' + r.id + ' · ' + x.name + ' · quantities only'));
    return d.blob();
  };
  /* ---- the delivery papers: the challan itself, its status, and the site's acknowledgement slip for each part received */
  var dcFrom = function (S, d) { return d.from === 'STORE' ? 'Central Store — Hyderabad' : ERP.pname(S, d.from); };
  SCR.dcSlipPdf = function (S, d) {
    var P = G.PDF, doc = P.doc(), top = function () { return P.head(doc, 'DELIVERY CHALLAN', d.id, 'Dispatched ' + ERP.d(d.date, true)); }, y = top();
    y = P.kv(doc, y, [['From', dcFrom(S, d)], ['To', ERP.pname(S, d.to)], ['Dispatched by', ERP.uname(S, d.by)], ['Vehicle', d.vehicle || '-'], ['Driver', d.driver || '-'], ['Against', d.tr ? 'Transfer ' + d.tr : 'PRNs as listed']]);
    y = P.table(doc, { y: y + 4, top: top, cols: [{ label: 'Sl', w: 26 }, { label: 'Item code', w: 80 }, { label: 'Item', w: 220 }, { label: 'Unit', w: 40 }, { label: 'Against PRN', w: 80 }, { label: 'Qty', w: 77, al: 'r', bold: true }],
      rows: d.lines.map(function (l, i) { return [String(i + 1), l.item, ERP.iname(l.item), ERP.ITEMS[l.item].unit, l.prn || '-', ERP.num(l.qty)]; }) });
    doc.text(36, y + 4, 'No rates on a delivery challan. The site counts what comes off the vehicle and signs for that.', { size: 8, color: '#55606b' });
    P.signs(doc, y + 22, ['Dispatched by', 'Driver', 'Received by (site)']);
    doc.footer(P.pageFoot('AJ Power Solutions · Delivery challan ' + d.id));
    return doc.blob();
  };
  SCR.dcStatusPdf = function (S, d) {
    var P = G.PDF, doc = P.doc(), s = ERP.dcState(d), top = function () { return P.head(doc, 'DELIVERY CHALLAN STATUS', d.id, 'As on ' + ERP.d(ERP.TODAY, true)); }, y = top();
    y = P.kv(doc, y, [['From', dcFrom(S, d)], ['To', ERP.pname(S, d.to)], ['Dispatched', ERP.d(d.date, true) + ' · ' + ERP.uname(S, d.by)], ['Status', s.label, (P.TONE[SCR.toneOf(s.tone)] || P.TONE.none)[1]], ['Vehicle', (d.vehicle || '-') + (d.driver ? ' · ' + d.driver : '')], ['Against', d.tr ? 'Transfer ' + d.tr : 'PRNs as listed']]);
    var short = d.lines.filter(function (l) { return l.qty - (l.rcv || 0) > 0.0005; }).length;
    y = P.tiles(doc, y, [{ label: 'Lines on the challan', value: d.lines.length }, { label: 'Received in full', value: d.lines.length - short, tone: 'good' }, { label: 'Not yet received', value: short, tone: short ? 'warn' : 'good' }, { label: 'Acknowledgements', value: (d.acks || []).length, tone: 'info' }]);
    y = P.table(doc, { y: y, top: top, title: 'Lines', cols: [{ label: 'Item code', w: 66 }, { label: 'Item', w: 150 }, { label: 'Unit', w: 30 }, { label: 'For PRN', w: 58 }, { label: 'Dispatched', w: 52, al: 'r' }, { label: 'Received', w: 50, al: 'r' }, { label: 'Not received', w: 56, al: 'r' }, { label: 'State', w: 61 }],
      rows: d.lines.map(function (l) { var left = l.qty - (l.rcv || 0); return [l.item, ERP.iname(l.item), ERP.ITEMS[l.item].unit, l.prn || '-', ERP.num(l.qty), l.rcv ? ERP.num(l.rcv) : '-', left > 0.0005 ? { t: ERP.num(left), c: '#8a5a00', b: true } : '-', left < 0.0005 ? P.chip('Received', 'good') : l.rcv ? P.chip('Part received', 'warn') : P.chip(d.status === 'transit' ? 'On the road' : 'Not received', d.status === 'transit' ? 'info' : 'bad')]; }) });
    y = P.table(doc, { y: y + 8, top: top, title: 'Acknowledged by the site', accent: '#1f4e9c', cols: [{ label: 'Acknowledgement', w: 80 }, { label: 'Received on', w: 66 }, { label: 'Acknowledged by', w: 90 }, { label: 'What arrived', w: 207 }, { label: 'Note', w: 80 }],
      rows: (d.acks || []).map(function (a, i) { return [d.id + '-A' + (i + 1), ERP.d(a.at, true), ERP.uname(S, a.by), a.lines.map(function (x) { return ERP.q(x.qty, d.lines[x.i].item) + ' ' + ERP.iname(d.lines[x.i].item); }).join(', '), a.note || '-']; }), empty: 'Nothing has been received off this challan yet.' });
    doc.footer(P.pageFoot('AJ Power Solutions · Status of ' + d.id + ' · quantities only'));
    return doc.blob();
  };
  /* What a receipt is called. A GRN is only for a supplier's delivery against a purchase order — at the store or
     straight at a site. A challan from the store or another site is acknowledged by the site: its paper is the
     challan acknowledgement slip, numbered off the challan (DC/0141-A1, -A2 … for each part received). */
  SCR.rcptNo = function (g) { return g.kind === 'DC' ? g.doc + '-A' + (Number(g.key.split('#')[1]) + 1) : g.doc; };
  SCR.rcptName = function (g) { return g.kind === 'DC' ? 'Challan acknowledgement' : 'Goods receipt note'; };
  SCR.saveRcpt = function (ctx, g) { SCR.saveDoc(ctx, SCR.rcptName(g) + ' ' + SCR.rcptNo(g), SCR.grnPdf(ctx.S, g)); };
  /* g: one receipt from ERP.siteReceipts — a challan acknowledged (in part or in full), or a GRN against an order */
  SCR.grnPdf = function (S, g) {
    var P = G.PDF, doc = P.doc(), dc = g.kind === 'DC' ? findBy(S.challans, g.doc) : null, n = dc ? Number(g.key.split('#')[1]) + 1 : 0, no = SCR.rcptNo(g);
    var top = function () { return P.head(doc, dc ? 'CHALLAN ACKNOWLEDGEMENT' : 'GOODS RECEIPT NOTE', no, 'Received ' + ERP.d(g.date, true)); }, y = top();
    y = P.kv(doc, y, dc ? [['Received at', ERP.pname(S, g.place)], ['From', g.from], ['Delivery challan', g.doc + ' · dispatched ' + ERP.d(dc.date, true) + (dc.acks.length > 1 ? ' · part ' + n + ' of ' + dc.acks.length : '')], ['For PRN', g.prns.join(', ') || '-'], ['Acknowledged by', ERP.uname(S, g.by)], ['Vehicle', dc.vehicle || '-']]
      : [['Received at', ERP.pname(S, g.place)], ['Supplier', g.from], ['Against', 'Purchase order ' + g.ref], ['For PRN', g.prns.join(', ') || '-'], ['Received by', ERP.uname(S, g.by)], ['Supplier’s paper', g.note || '-']]);
    var po = dc ? null : S.pos.filter(function (x) { return x.id === g.ref; })[0], lc = po ? po.locs.filter(function (l) { return l.place === g.place; })[0] : null;
    var rows = g.lines.map(function (l, i) { var dl = dc ? dc.lines.filter(function (x) { return x.item === l.item && (!l.prn || x.prn === l.prn); })[0] : null, base = dl ? dl.qty : lc ? lc.items[l.item] : null; return [String(i + 1), l.item, ERP.iname(l.item), ERP.ITEMS[l.item].unit, l.prn || g.prns.join(', ') || '-', base != null ? ERP.num(base) : '-', ERP.num(l.qty)]; });
    y = P.table(doc, { y: y + 4, top: top, title: dc ? 'Received off the challan' : 'Received against the order', cols: [{ label: 'Sl', w: 24 }, { label: 'Item code', w: 74 }, { label: 'Item', w: 176 }, { label: 'Unit', w: 36 }, { label: 'For PRN', w: 66 }, { label: dc ? 'On the challan' : 'Ordered', w: 82, al: 'r' }, { label: 'Received now', w: 65, al: 'r' }], rows: rows.map(function (r0) { r0[6] = { t: r0[6], c: '#1e7b3a', b: true }; return r0; }), total: ['', '', g.lines.length + (g.lines.length === 1 ? ' item' : ' items'), '', '', '', ''] });
    if (g.note) y = doc.para(36, y + 4, 'Remark: ' + g.note, 523, { size: 8.5 });
    if (dc) { var left = ERP.dcLeft(dc); doc.rect(36, y - 4, 523, 18, left > 0.0005 ? P.TONE.warn[0] : P.TONE.good[0]); doc.text(44, y + 8, left > 0.0005 ? 'After this acknowledgement, ' + ERP.num(left) + ' of ' + g.doc + ' is still not received — it stays on the challan.' : g.doc + ' is received in full.', { size: 8.5, bold: true, color: left > 0.0005 ? P.TONE.warn[1] : P.TONE.good[1] }); y += 22; }
    P.signs(doc, y + 18, dc ? ['Received by (site)', 'Driver', 'Site engineer'] : g.place === 'STORE' ? ['Received by (store keeper)', 'Supplier’s representative', 'Store in-charge'] : ['Received by (site)', 'Supplier’s representative', 'Site engineer']);
    doc.footer(P.pageFoot('AJ Power Solutions · ' + SCR.rcptName(g) + ' ' + no + ' · quantities only'));
    return doc.blob();
  };
  SCR.saveDoc = async function (ctx, name, blob) { try { var r = await G.XL.save(name.replace(/[\\/:*?"<>|]/g, '-') + '.pdf', blob); if (r === 'saved') ctx.toast(name + ' downloaded.'); } catch (e) { ctx.toast(e.message || 'The download did not go through', 'bad'); } };
  /* the documents menu every delivery carries */
  SCR.DocMenu = function (p) {
    var oS = useState(false);
    return html`<span className="dl-wrap"><${UI.Btn} kind=${p.kind || 'sm'} icon="down" onClick=${function (e) { if (e) e.stopPropagation(); oS[1](!oS[0]); }}>${p.label || 'Documents'}</${UI.Btn}>${oS[0] ? html`<div className="dl-menu" role="menu">${p.items.map(function (it) { return html`<button key=${it[0]} type="button" role="menuitem" onClick=${function (e) { e.stopPropagation(); oS[1](false); it[1](); }}>${it[0]}</button>`; })}</div>` : null}</span>`;
  };
  SCR.dcDocs = function (ctx, d) {
    var S = ctx.S, recs = ERP.siteReceipts(S, [d.to]).filter(function (g) { return g.doc === d.id; }).slice().reverse();
    return [['Challan slip', function () { SCR.saveDoc(ctx, 'Delivery challan ' + d.id, SCR.dcSlipPdf(S, d)); }], ['DC status report', function () { SCR.saveDoc(ctx, 'DC status ' + d.id, SCR.dcStatusPdf(S, d)); }]]
      .concat(recs.map(function (g) { return ['Acknowledgement ' + SCR.rcptNo(g).split('-A')[1] + ' · ' + ERP.d(g.date), function () { SCR.saveRcpt(ctx, g); }]; }));
  };
  /* the same papers from a report row: a challan's slip, status and acknowledgement slips … */
  SCR.DcPapers = function (p) {
    var ctx = UI.use(), d = findBy(ctx.S.challans, p.id);
    return d ? html`<${SCR.DocMenu} label=${p.label || 'Papers'} items=${SCR.dcDocs(ctx, d)} />` : null;
  };
  /* … and one receipt: a GRN against an order, or a site's acknowledgement of a challan.
     p.g is a receipt from ERP.siteReceipts; or p.doc + p.place to look it up. */
  SCR.GrnPapers = function (p) {
    var ctx = UI.use(), S = ctx.S, g = p.g || ERP.siteReceipts(S, [p.place]).filter(function (x) { return x.doc === p.doc; })[0];
    if (!g) return null;
    var dc = g.kind === 'DC' ? findBy(S.challans, g.doc) : null, no = SCR.rcptNo(g), save = function () { SCR.saveRcpt(ctx, g); };
    if (!dc) return html`<${UI.Btn} kind="sm" icon="down" title=${'Download goods receipt note ' + no} onClick=${function (e) { e.stopPropagation(); save(); }}>GRN</${UI.Btn}>`;
    return html`<${SCR.DocMenu} label="Papers" items=${[['Acknowledgement slip ' + no, save]].concat(SCR.dcDocs(ctx, dc).slice(0, 2))} />`;
  };
  /* under a challan or a receipt: where each of its PRNs stands now */
  SCR.PrnStatusCards = function (p) {
    var ctx = UI.use(), S = ctx.S, rs = p.ids.map(function (id) { return findBy(S.prns, id); }).filter(Boolean);
    if (!rs.length) return null;
    return html`${rs.map(function (r) { var st = ERP.prnState(S, r), left = ERP.prnLeft(r); return html`<${UI.Card} key=${r.id} title=${'PRN status · ' + r.id} sub=${'Raised ' + ERP.d(r.raised) + ' by ' + ERP.uname(S, r.by) + ' · needed by ' + ERP.d(r.need) + (st.late ? ' · late' : '') + ' · ' + st.pct + '% received'} flush=${true}
        act=${html`<div className="gap"><${UI.Tag} tone=${prnTag(S, r)[1]}>${prnTag(S, r)[0]}</${UI.Tag}><${UI.Btn} kind="sm" icon="down" onClick=${function () { SCR.saveDoc(ctx, r.id.replace('/', '-') + ' status - ' + S.projects[r.project].name, SCR.prnPdf(S, r)); }}>PRN status PDF</${UI.Btn}><${UI.Btn} kind="sm" onClick=${function () { ctx.nav('prn', { id: r.id }); }}>Open</${UI.Btn}></div>`}>
      <${UI.Table} tools=${false} maxh=${300} cols=${[{ k: 'i', label: 'Item', sub: 'c' }, { k: 'u', label: 'Unit' }, { k: 'q', label: 'Asked', al: 'r' }, { k: 'g', label: 'Received', al: 'r' }, { k: 'l', label: 'Pending', al: 'r' }, { k: 'p', label: 'Received', kind: 'bar' }]}
        rows=${left.map(function (x, i) { return { i: ERP.iname(x.item), c: x.item, u: ERP.ITEMS[x.item].unit, q: num(x.qty), g: x.got ? num(x.got) : '—', l: x.left > 0.0005 ? num(x.left) : '—', lTone: x.left > 0.0005 ? 'warn' : '', p: [ERP.pct(x.got, x.qty), ERP.pct(x.got, x.qty) + '%'], _key: i, _s_l: x.left }; }).sort(function (a, b) { return b._s_l - a._s_l; })} />
    </${UI.Card}>`; })}`;
  };
  var FLOW = [['td', 'Waiting for Procurement'], ['bb', 'Being bought'], ['xf', 'Asked of a site'], ['as', 'At the store'], ['ow', 'On the road'], ['dl', 'Received']];
  SCR.Prn = function (p) {
    var ctx = UI.use(), S = ctx.S, r = findBy(S.prns, p.id), vS = useState('item');
    if (!r) return html`<${UI.Empty} title="No such PRN" />`;
    var st = ERP.prnState(S, r), mine = r.by === ctx.uid && (r.status === 'draft' || r.status === 'returned'), sent = r.status !== 'draft' && r.status !== 'returned', nx = prnNext(S, r);
    var ar = r.replace ? [] : ERP.prnAskRows(S, r), ov = ar.filter(function (x) { return x.over > 0.0005; }), byItem = {};
    ar.forEach(function (x) { (byItem[x.item] = byItem[x.item] || []).push(x); });
    var items = r.lines.map(function (l, i) { var s = ERP.ls(l), rs = byItem[l.item] || []; return { l: l, i: i, s: s, left: Math.max(0, l.qty - (l.dlv || 0)), boq: rs.map(function (x) { return x.sno + '-' + num(x.qty); }).join(', '), over: ERP.sum(rs, function (x) { return x.over; }), f: { td: s.toDecide, bb: l.cart + l.ord, xf: l.xfer, as: s.aside, ow: s.onWay, dl: l.dlv } }; })
      .sort(function (a, b) { return (b.left > 0.0005) - (a.left > 0.0005) || a.i - b.i; });
    var pdf = async function () { try { var x = await G.XL.save(r.id.replace('/', '-') + ' status - ' + S.projects[r.project].name + '.pdf', SCR.prnPdf(S, r)); if (x === 'saved') ctx.toast(r.id + ' status downloaded.'); } catch (e) { ctx.toast(e.message, 'bad'); } };
    var flow = FLOW.filter(function (c) { return c[0] !== 'xf' || items.some(function (x) { return x.f.xf; }); });
    var j = [{ label: 'Raised', sub: ERP.uname(S, r.by) + ' · ' + ERP.d(r.raised), cls: r.status === 'draft' ? 'now' : 'done' },
      { label: 'Approved', sub: r.status === 'pending' ? 'waiting' : r.status === 'returned' ? 'sent back' : sent ? 'yes' : '—', cls: r.status === 'returned' ? 'bad' : r.status === 'pending' ? 'now' : sent ? 'done' : '' },
      { label: 'Store or buy decided', sub: sent ? (items.every(function (x) { return !x.s.toDecide; }) ? 'all lines' : ERP.num(ERP.sum(items, function (x) { return x.s.toDecide; })) + ' still to decide') : '—', cls: sent ? (items.every(function (x) { return !x.s.toDecide; }) ? 'done' : 'now') : '' },
      { label: 'On the road', sub: items.some(function (x) { return x.s.onWay; }) ? 'material moving' : '—', cls: items.some(function (x) { return x.s.onWay; }) ? 'now' : st.key === 'site' ? 'done' : '' },
      { label: 'Received at site', sub: st.pct + '% by value', cls: st.key === 'site' ? 'done' : st.pct ? 'now' : '' }];
    var pos = S.pos.filter(function (po) { return po.locs.some(function (lc) { return lc.alloc.some(function (a) { return a.prn === r.id; }); }); });
    var dcs = S.challans.filter(function (d) { return d.lines.some(function (l) { return l.prn === r.id; }); });
    var hist = (r.chain ? r.chain.events : []).slice();
    var submit = function () { ctx.act(function (N) { var x = ERP.savePrn(N, ctx.uid, { id: r.id, project: r.project, need: r.need, ask: ERP.prnAsk(N, findBy(N.prns, r.id)) }, true); return x.id + (x.status === 'approved' ? ' raised — no approval needed.' : ' sent to ' + names(N, ERP.desk(N, 'PRN', x).who) + '.'); }); };
    var act = html`<div className="gap">
      <${UI.Btn} icon="down" onClick=${pdf}>Download PDF</${UI.Btn}>
      ${mine && r.status === 'draft' ? html`<${UI.Btn} kind="bad" onClick=${function () { ctx.act(function (N) { ERP.discardPrn(N, ctx.uid, r.id); ctx.later(function () { ctx.nav('prns'); }); return r.id + ' deleted.'; }); }}>Delete draft</${UI.Btn}>` : null}
      ${mine && !r.replace ? html`<${UI.Btn} icon="edit" onClick=${function () { ctx.nav('prnForm', { id: r.id }); }}>Change</${UI.Btn}>` : null}
      ${mine ? html`<${UI.Btn} kind="pri" onClick=${submit}>Send for approval</${UI.Btn}>` : null}
      ${ERP.canSign(S, ctx.uid, 'PRN', r) ? html`<${UI.Btn} kind="pri" onClick=${function () { ctx.openAp('PRN:' + r.id); }}>Approve or send back</${UI.Btn}>` : null}</div>`;
    return html`<${R.Fragment}>
      <div className="gap"><${UI.Tag} tone=${SCR.prnApproval(S, r)[1]}>${SCR.prnApproval(S, r)[0]}</${UI.Tag}>${st.late ? html`<${UI.Tag} tone="stopped">${'Late · needed ' + ERP.d(r.need)}</${UI.Tag}>` : null}${r.replace ? html`<${UI.Tag}>Replacement · not on the BOQ</${UI.Tag}>` : null}<span style=${{ flex: 1 }}></span>${act}</div>
      <${UI.Banner} tone=${nx.tone}><b>${nx.now}.</b> ${nx.quote ? html`“${nx.quote}” ` : null}${nx.then}</${UI.Banner}>
      <${UI.KV} items=${[['Site', ERP.pname(S, r.project)], ['Against', r.replace ? 'Replacement for stock sent to another site' : S.boqs[r.project].no], ['Raised by', ERP.uname(S, r.by), ERP.d(r.raised)], ['Needed by', ERP.d(r.need, true), st.late ? ERP.dW(ERP.days(r.need, ERP.TODAY)) + ' late' : '']]} />
      ${ov.length ? html`<${UI.Banner} tone=${ov.some(function (x) { return x.bad; }) ? 'bad' : 'warn'}><b>${ov.length + (ov.length === 1 ? ' line' : ' lines') + ' past the BOQ estimate — ' + Math.max.apply(null, ov.map(function (x) { return x.overPct; })).toFixed(1) + '% at the worst.'}</b> ${ERP.policy(S.boqs[r.project]).mode === 'warn' ? 'This BOQ allows up to ' + ERP.policy(S.boqs[r.project]).pct + '% over, so this is within what was agreed — but the BOQ still needs an amendment before its estimate is right.' : ERP.policy(S.boqs[r.project]).mode === 'none' ? 'No ceiling was agreed on this BOQ, so nothing caps how far past the estimate it can go. Approve only if the extra quantity is really needed.' : 'This BOQ is a hard stop at the estimate.'}</${UI.Banner}>` : null}
      <${UI.Card} title="Items" sub=${vS[0] === 'item' ? items.length + (items.length === 1 ? ' item' : ' items') + ' — the BOQ lines each was asked for on, and where it has got to' : ar.length + (ar.length === 1 ? ' BOQ line' : ' BOQ lines') + ' — the PRN as the site raised it, against the estimate'} flush=${true}
        act=${r.replace ? null : html`<${UI.Chips} items=${[{ label: 'By item', on: vS[0] === 'item', go: function () { vS[1]('item'); } }, { label: 'As raised', on: vS[0] === 'raised', go: function () { vS[1]('raised'); } }]} />`}>
        ${sent && vS[0] === 'item' ? html`<div className="pad"><${UI.Steps} steps=${j} /></div>` : null}
        ${vS[0] === 'item' ? html`<${UI.Table} tools=${false} cols=${[{ k: 'c', label: 'Item code', kind: 'code' }, { k: 'n', label: 'Item', sub: 'sub' }, { k: 'u', label: 'Unit' }, { k: 'q', label: 'Asked for', al: 'r' }, { k: 'b', label: 'BOQ lines' }].concat(sent ? [{ k: 'left', label: 'Pending', al: 'r' }].concat(flow.map(function (c) { return { k: c[0], label: c[1], al: 'r' }; })) : [])}
            rows=${items.map(function (x) { var o = { c: x.l.item, n: ERP.iname(x.l.item), sub: (ERP.ITEMS[x.l.item].make || '') + (x.over > 0.0005 ? (ERP.ITEMS[x.l.item].make ? ' · ' : '') + num(x.over) + ' past the estimate' : ''), u: ERP.ITEMS[x.l.item].unit, q: num(x.l.qty), b: r.replace ? '—' : x.boq, _key: x.i }; flow.forEach(function (c) { o[c[0]] = x.f[c[0]] ? num(x.f[c[0]]) : '—'; }); o.dlTone = x.l.dlv >= x.l.qty ? 'good' : ''; o.left = x.left > 0.0005 ? num(x.left) : '—'; o.leftTone = x.left > 0.0005 ? 'warn' : ''; return o; })} maxh=${440} minw=${sent ? 1100 : 600} />`
          : html`<${UI.Table} tools=${false} cols=${[{ k: 'sn', label: 'Sl no' }, { k: 'n', label: 'Item', sub: 'c' }, { k: 'u', label: 'Unit' }, { k: 'e', label: 'Estimate', al: 'r' }, { k: 'q', label: 'This PRN', al: 'r' }, { k: 'f', label: 'Against estimate', kind: 'tag' }]}
            rows=${ar.map(function (x, i) { return { sn: x.sno, n: ERP.iname(x.item), c: x.item + (ERP.ITEMS[x.item].make ? ' · ' + ERP.ITEMS[x.item].make : ''), u: ERP.ITEMS[x.item].unit, e: ra(x.est, x.ra), q: num(x.qty), f: x.over > 0.0005 ? [num(x.over) + ' over', x.bad ? 'stopped' : 'attention'] : [x.ra ? 'RA · rate only' : 'Within estimate', 'neutral'], _key: i }; })} />`}
      </${UI.Card}>
      ${r.chain ? html`<${UI.Card} title=${r.chain.levels ? 'Approval — ' + r.chain.signed.length + ' of ' + r.chain.levels + ' approved' : 'Approval'} sub=${r.chain.status === 'approved' ? 'Fully approved' : r.chain.status === 'returned' ? 'Sent back to the site — it starts again from level 1 when resent' : (r.chain.levels - r.chain.signed.length) + ' left'}><${UI.ChainView} S=${S} type="PRN" doc=${r} /></${UI.Card}>` : null}
      ${pos.length ? html`<${UI.Card} title="Purchase orders for this PRN" flush=${true}><${UI.Table} tools=${false} cols=${[{ k: 'id', label: 'PO', kind: 'code', sub: 'date' }, { k: 'sup', label: 'Supplier' }, { k: 'to', label: 'Delivered to', sub: 'how' }, { k: 'exp', label: 'Expected' }, { k: 'st', label: 'Status', kind: 'tag' }]} rows=${pos.map(function (po) { var lc = po.locs.filter(function (lc) { return lc.alloc.some(function (a) { return a.prn === r.id; }); })[0]; return { id: po.id, date: ERP.d(po.date), sup: ERP.SUPPLIERS[po.sup].name, to: ERP.pname(S, lc.place), how: lc.place === 'STORE' ? 'Central store' : 'Straight to site', exp: ERP.d(po.expected), st: [ERP.poState(S, po).label, ERP.poState(S, po).tone], _go: ['po', { id: po.id }], _key: po.id }; })} nav=${ctx.nav} /></${UI.Card}>` : null}
      ${dcs.length ? html`<${UI.Card} title="Delivery challans for this PRN" flush=${true}><${SCR.DcTable} list=${dcs} /></${UI.Card}>` : null}
      <${UI.Card} title="History" flush=${true}><${UI.Table} tools=${false} cols=${[{ k: 'a', label: 'What happened', kind: 'tag' }, { k: 'b', label: 'By' }, { k: 'w', label: 'When' }, { k: 'n', label: 'Note' }]} rows=${hist.map(function (e, i) { return { a: [e.act, /back/i.test(e.act) ? 'stopped' : /Approved|Signed/.test(e.act) ? 'done' : 'info'], b: ERP.uname(S, e.by), w: ERP.d(e.at), n: e.note || '—', _key: i }; })} empty="Not sent for approval yet." /></${UI.Card}>
    </${R.Fragment}>`;
  };

  /* ================================================================ receive deliveries */
  var paperHead = function (title, no, date) { return html`<div style=${{ display: 'flex', justifyContent: 'space-between', gap: '16px', borderBottom: '2px solid #141414', paddingBottom: '10px' }}><div><h2>AJ Power Solutions</h2><div>Electrical contracting</div></div><div style=${{ textAlign: 'right' }}><b>${title}</b><div>${no}</div><div>${date}</div></div></div>`; };

  /* Confirm receipt of a challan. Arrived-now starts empty: the site types what it counted. */
  SCR.ConfirmReceipt = function (p) {
    var ctx = UI.use(), S = ctx.S, d = findBy(S.challans, p.id), gS = useState({}), hS = useState({ at: ERP.TODAY, note: '' }), doneS = useState(null), slipS = useState(false);
    if (!d) return null;
    var done = doneS[0];
    if (done) {
      if (slipS[0]) return html`<${UI.Modal} wide=${true} title="Material receipt" sub=${d.id + ' — ' + ERP.d(done.at, true)} onClose=${p.onClose} foot=${html`<span className="sp"></span><${UI.Btn} onClick=${function () { slipS[1](false); }}>Back</${UI.Btn}><${UI.Btn} kind="pri" icon="print" onClick=${function () { try { G.print(); } catch (e) { /* printing is the browser's */ } }}>Print</${UI.Btn}>`}>
        <div className="paper">${paperHead('MATERIAL RECEIPT', d.id, ERP.d(done.at, true))}
          <div style=${{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '12px', margin: '14px 0' }}><div><b>Challan</b><div>${d.id}</div></div><div><b>Sent from</b><div>${ERP.pname(S, d.from)}</div></div><div><b>Received at</b><div>${ERP.pname(S, d.to)}</div></div><div><b>Received by</b><div>${ERP.uname(S, ctx.uid)}</div></div></div>
          ${done.note ? html`<div style=${{ marginBottom: '10px' }}><b>Remark:</b> ${done.note}</div>` : null}
          <div className="pt h" style=${{ gridTemplateColumns: '110px 1fr 60px 110px 100px' }}><span>Item code</span><span>Item</span><span>Unit</span><span style=${{ textAlign: 'right' }}>On the challan</span><span style=${{ textAlign: 'right' }}>Received</span></div>
          ${done.lines.map(function (l, i) { return html`<div key=${i} className="pt" style=${{ gridTemplateColumns: '110px 1fr 60px 110px 100px' }}><span>${l.item}</span><span>${ERP.iname(l.item)}</span><span>${ERP.ITEMS[l.item].unit}</span><span style=${{ textAlign: 'right' }}>${num(l.sent)}</span><span style=${{ textAlign: 'right' }}>${num(l.got)}</span></div>`; })}
          <p>${done.left > 0.0005 ? num(done.left) + ' of this challan is not yet received.' : 'This challan is received in full.'}</p>
          <div className="ack"><div>Driver</div><div>Received by (site)</div></div><small>The signature below confirms the quantities received only.</small></div>
      </${UI.Modal}>`;
      var recs = ERP.siteReceipts(S, [d.to]).filter(function (g) { return g.doc === d.id; }).sort(function (x, y) { return Number(x.key.split('#')[1]) - Number(y.key.split('#')[1]); }), last = recs[recs.length - 1];
      var dd = findBy(S.challans, d.id) || d;
      return html`<${UI.Modal} wide=${true} title="Challan acknowledged" sub=${d.id + ' · ' + ERP.pname(S, d.from) + ' → ' + ERP.pname(S, d.to)} onClose=${p.onClose}
          foot=${html`<${SCR.DocMenu} kind="" label="Challan papers" items=${SCR.dcDocs(ctx, dd)} /><span className="sp"></span><${UI.Btn} onClick=${p.onClose}>Done</${UI.Btn}>${last ? html`<${UI.Btn} kind="pri" icon="down" onClick=${function () { SCR.saveRcpt(ctx, last); }}>Acknowledgement slip</${UI.Btn}>` : null}`}>
        <${UI.Banner} tone=${done.left > 0.0005 ? 'warn' : 'ok'}><b>${num(done.got) + ' received at ' + ERP.pname(S, d.to) + '.'}</b> ${done.left > 0.0005 ? num(done.left) + ' of this challan is not yet received and stays on it until somebody accounts for it.' : 'This challan is received in full.'}</${UI.Banner}>
        <p className="muted" style=${{ margin: 0 }}>Download the acknowledgement slip for the site file — it is the site’s signed record of what came off this challan. The challan slip and the DC status report are under Challan papers; the PRN shows where it stands when you open it.</p>
      </${UI.Modal}>`;
    }
    var open = d.lines.map(function (l, i) { return { l: l, i: i, left: l.qty - (l.rcv || 0) }; }).filter(function (x) { return x.left > 0.0005; });
    var typed = open.filter(function (x) { return Number(gS[0][x.i]) > 0; });
    var save = function () {
      var r = ctx.act(function (N) { return ERP.confirmReceipt(N, ctx.uid, d.id, { at: hS[0].at, note: hS[0].note, got: gS[0] }); });
      if (r !== undefined) { var got = ERP.sum(typed, function (x) { return Number(gS[0][x.i]); }); doneS[1]({ at: hS[0].at, note: hS[0].note.trim(), got: got, left: ERP.sum(open, function (x) { return x.left; }) - got, lines: typed.map(function (x) { return { item: x.l.item, sent: x.l.qty, got: Number(gS[0][x.i]) }; }) }); }
    };
    return html`<${UI.Modal} wide=${true} title=${'Confirm receipt: ' + d.id} sub=${ERP.pname(S, d.from) + ' → ' + ERP.pname(S, d.to)} onClose=${p.onClose}
      foot=${html`<${UI.Btn} onClick=${p.onClose}>Cancel</${UI.Btn}><span className="sp"></span><${UI.Btn} onClick=${function () { var g = {}; open.forEach(function (x) { g[x.i] = String(x.left); }); gS[1](g); }}>Fill in: everything arrived</${UI.Btn}><${UI.Btn} kind="pri" disabled=${!typed.length} onClick=${save}>Confirm receipt</${UI.Btn}>`}>
      <${UI.Banner} tone="info">Count what came off the lorry and type that. Only what you confirm goes into this site’s stock; anything short stays on the challan as not yet received until it is accounted for.</${UI.Banner}>
      <div className="form"><${UI.Field} label="Received on"><${UI.Inp} type="date" value=${hS[0].at} min=${d.date} max=${ERP.TODAY} onChange=${function (v) { hS[1](Object.assign({}, hS[0], { at: v })); }} /></${UI.Field}>
        <${UI.Field} label="Note"><${UI.Inp} value=${hS[0].note} placeholder="e.g. two bundles short" onChange=${function (v) { hS[1](Object.assign({}, hS[0], { note: v })); }} /></${UI.Field}></div>
      <div className="tw"><table className="bq"><thead><tr><th style=${{ width: '110px' }}>Item code</th><th>Item</th><th style=${{ width: '60px' }}>Unit</th><th className="r" style=${{ width: '96px' }}>Dispatched</th><th className="r" style=${{ width: '120px' }}>Not yet received</th><th className="r" style=${{ width: '120px' }}>Arrived now</th></tr></thead>
        <tbody>${open.map(function (x) { var v = gS[0][x.i] || ''; return html`<tr key=${x.i} style=${Number(v) > 0 ? { background: 'var(--brand-soft)' } : null}><td><span className="code">${x.l.item}</span></td><td>${ERP.iname(x.l.item)}${x.l.prn ? html`<small>${'for ' + x.l.prn}</small>` : null}</td><td>${ERP.ITEMS[x.l.item].unit}</td><td className="r mono">${num(x.l.qty)}</td><td className="r mono"><b>${num(x.left)}</b></td>
          <td><input className="inp num" placeholder="0" inputMode="decimal" aria-label=${'Arrived now of ' + ERP.iname(x.l.item)} value=${v} onChange=${function (e) { var g = Object.assign({}, gS[0]); g[x.i] = wrap()(e); gS[1](g); }} /></td></tr>`; })}</tbody></table></div>
    </${UI.Modal}>`;
  };

  /* Receive deliveries: what is on its way (challans and direct POs in one list), and every receipt so far
     with a search, a type and a date range. */
  SCR.Receive = function (p) {
    var ctx = UI.use(), S = ctx.S, dS = useState(null), cS = useState(null), tabS = useState(p.tab === 'got' ? 'got' : 'to'), fS = useState({ from: '', to: '', kind: 'ALL' }), f = fS[0];
    var inc = ERP.siteIncoming(S, ctx.sc), many = ctx.sc.length > 1;
    R.useEffect(function () { if (!p.open) return; var x = inc.filter(function (i) { return i.key === p.open; })[0]; if (x && x.ok) { if (x.kind === 'DC') cS[1](x.doc); else dS[1]({ po: x.po, l: x.loc }); } }, []);
    var all = ERP.siteReceipts(S, ctx.sc), got = all.filter(function (g) { return ERP.inRange(g.date, f) && (f.kind === 'ALL' || g.kind === f.kind); });
    var late = inc.filter(function (x) { return x.late; }).length;
    var typeTag = function (k) { return k === 'DC' ? ['Delivery challan', 'info'] : ['Direct PO', 'attention']; };
    return html`<${R.Fragment}>
      <${UI.Chips} items=${[{ label: 'To receive', n: inc.length, on: tabS[0] === 'to', go: function () { tabS[1]('to'); } }, { label: 'Received', n: all.length, on: tabS[0] === 'got', go: function () { tabS[1]('got'); } }]} />
      ${tabS[0] === 'to' ? html`<${R.Fragment}>
        ${late ? html`<${UI.Banner} tone="warn"><b>${late + (late === 1 ? ' delivery is late.' : ' deliveries are late.')}</b> If it has arrived, receive it; if not, the sender needs to know.</${UI.Banner}>` : null}
        <${UI.Card} flush=${true} foot="Count what comes off the lorry and confirm only that. Anything short stays on the challan or the order as still to come.">
          <${UI.Table} cols=${[{ k: 'doc', label: 'Document', kind: 'code', sub: 'when' }, { k: 'type', label: 'Type', kind: 'tag' }, { k: 'from', label: 'From' }].concat(many ? [{ k: 'to', label: 'To' }] : []).concat([{ k: 'prn', label: 'For PRN' }, { k: 'what', label: 'Still to come' }, { k: 'so', label: 'Received so far', kind: 'bar' }, { k: 'x', label: '', render: function (r) { return html`<div className="gap" style=${{ flexWrap: 'nowrap', justifyContent: 'flex-end' }}>${r._x.kind === 'DC' ? html`<${SCR.DocMenu} label="Papers" items=${SCR.dcDocs(ctx, r._x.dc)} />` : null}${r._ok ? html`<${UI.Btn} kind="sm pri" onClick=${function (e) { e.stopPropagation(); if (r._x.kind === 'DC') cS[1](r._x.doc); else dS[1]({ po: r._x.po, l: r._x.loc }); }}>Confirm receipt</${UI.Btn}>` : html`<small className="muted">Order not approved yet</small>`}</div>`; } }])}
            filters=${['type', 'from']} rows=${inc.map(function (x) { return { doc: x.doc, when: ageOf(x), whenTone: x.late ? 'bad' : '', type: typeTag(x.kind), from: x.from, to: ERP.pname(S, x.place), prn: x.prns.join(', ') || '—', what: itemsText(x.lines), so: [ERP.pct(x.got, x.sent), ERP.pct(x.got, x.sent) + '%'], _ok: x.ok, _x: x, _go: x.go, _key: x.key }; })}
            nav=${ctx.nav} maxh=${560} empty="Nothing is on its way to your site. Everything dispatched or ordered for it has been received." minw=${980} />
        </${UI.Card}></${R.Fragment}>`
      : html`<${R.Fragment}>
        <div className="gap fbar"><span className="lbl">Show</span>
          <select className=${'inp tb-f ' + (f.kind !== 'ALL' ? 'set' : '')} aria-label="Type" value=${f.kind} onChange=${function (e) { fS[1](Object.assign({}, f, { kind: e.target.value })); }}><option value="ALL">Challans and direct POs</option><option value="DC">Delivery challans only</option><option value="PO">Direct POs only</option></select>
          <${SCR.DateRange} from=${f.from} to=${f.to} set=${function (a, b) { fS[1](Object.assign({}, f, { from: a, to: b })); }} />
          <span style=${{ flex: 1 }}></span><${UI.Btn} kind="sm" icon="chart" onClick=${function () { ctx.nav('report', { id: 'receipts', f: { kind: f.kind, from: f.from, to: f.to } }); }}>Open as a report</${UI.Btn}></div>
        <${UI.Card} flush=${true} foot="Every receipt at your site, newest first. Search by challan, PO, PRN, supplier or item.">
          <${UI.Table} cols=${[{ k: 'date', label: 'Received on' }, { k: 'doc', label: 'Document', kind: 'code', sub: 'ref' }, { k: 'type', label: 'Type', kind: 'tag' }, { k: 'from', label: 'From' }].concat(many ? [{ k: 'to', label: 'At' }] : []).concat([{ k: 'prn', label: 'For PRN' }, { k: 'what', label: 'What came' }, { k: 'by', label: 'Received by' }, { k: 'x', label: '', render: function (r) { return html`<${UI.Btn} kind="sm" icon="down" title=${SCR.rcptName(r._g) + ' ' + r._no} onClick=${function (e) { e.stopPropagation(); SCR.saveRcpt(ctx, r._g); }}>${r._g.kind === 'DC' ? 'Ack slip' : 'GRN'}</${UI.Btn}>`; } }])}
            filters=${['type', 'from', 'by']} rows=${got.map(function (g) { return { date: ERP.d(g.date, true), _s_date: g.date, doc: g.doc, ref: g.ref ? 'against ' + g.ref : g.vehicle ? 'vehicle ' + g.vehicle : '', type: typeTag(g.kind), from: g.from, to: ERP.pname(S, g.place), prn: g.prns.join(', ') || '—', what: itemsText(g.lines), by: ERP.uname(S, g.by), note: g.note || '—', _g: g, _no: SCR.rcptNo(g), _go: g.go, _key: g.key }; })}
            nav=${ctx.nav} maxh=${560} empty="Nothing received in this period." minw=${1000} />
        </${UI.Card}></${R.Fragment}>`}
      ${cS[0] ? html`<${SCR.ConfirmReceipt} id=${cS[0]} onClose=${function () { cS[1](null); }} />` : null}
      ${dS[0] ? html`<${SCR.ReceiveForm} po=${dS[0].po} place=${dS[0].l.place} onClose=${function () { dS[1](null); }} />` : null}
    </${R.Fragment}>`;
  };

  /* Receiving an order the supplier delivers straight to site (or to the central store). */
  SCR.ReceiveForm = function (p) {
    var ctx = UI.use(), S = ctx.S, lc = p.po.locs.filter(function (l) { return l.place === p.place; })[0];
    var left = Object.keys(lc.items).filter(function (it) { return (lc.rcv[it] || 0) < lc.items[it]; });
    var qS = useState({}), dcS = useState(''), atS = useState(ERP.TODAY), doneS = useState(null);
    var typed = left.filter(function (it) { return Number(qS[0][it]) > 0; });
    if (doneS[0]) { var g = ERP.siteReceipts(S, [p.place]).filter(function (x) { return x.doc === doneS[0]; })[0];
      return html`<${UI.Modal} wide=${true} title="Receipt confirmed" sub=${doneS[0] + ' against ' + p.po.id + ' · ' + ERP.SUPPLIERS[p.po.sup].name + ' → ' + ERP.pname(S, p.place)} onClose=${p.onClose}
          foot=${html`<span className="sp"></span><${UI.Btn} onClick=${p.onClose}>Done</${UI.Btn}>${g ? html`<${UI.Btn} kind="pri" icon="down" onClick=${function () { SCR.saveDoc(ctx, 'Goods receipt note ' + g.doc, SCR.grnPdf(S, g)); }}>Goods receipt note</${UI.Btn}>` : null}`}>
        <${UI.Banner} tone="ok"><b>${'Received at ' + ERP.pname(S, p.place) + ' on ' + doneS[0] + '.'}</b> ${p.place === 'STORE' ? 'It is on the shelf now; anything bought for a PRN is set aside for it and shows under Pack & dispatch.' : 'It is in the site stock now and counts against the PRNs it was bought for.'}</${UI.Banner}>
      </${UI.Modal}>`; }
    return html`<${UI.Modal} wide=${true} title=${'Confirm receipt: ' + p.po.id} sub=${ERP.SUPPLIERS[p.po.sup].name + ' → ' + ERP.pname(S, p.place)} onClose=${p.onClose}
      foot=${html`<${UI.Btn} onClick=${p.onClose}>Cancel</${UI.Btn}><span className="sp"></span><${UI.Btn} onClick=${function () { var q = {}; left.forEach(function (it) { q[it] = String(lc.items[it] - (lc.rcv[it] || 0)); }); qS[1](q); }}>Fill in: everything arrived</${UI.Btn}><${UI.Btn} kind="pri" disabled=${!typed.length} onClick=${function () { var gid = null; var r = ctx.act(function (N) { var before = N.seq.GRN; var x = ERP.receive(N, ctx.uid, p.po.id, p.place, qS[0], dcS[0], atS[0]); if (N.seq.GRN !== before) gid = 'GRN/' + String(before).padStart(4, '0'); return x; }); if (r !== undefined) { if (gid) doneS[1](gid); else p.onClose(); } }}>Confirm receipt</${UI.Btn}>`}>
      <${UI.Banner} tone="info">Type what actually came off the lorry. ${p.place === 'STORE' ? 'Anything bought for a PRN is set aside for it as soon as it is received, soonest needed first.' : 'What you receive here goes straight into your site stock and counts against the PRNs it was bought for.'}</${UI.Banner}>
      <div className="form"><${UI.Field} label="Received on"><${UI.Inp} type="date" value=${atS[0]} max=${ERP.TODAY} onChange=${atS[1]} /></${UI.Field}>
        <${UI.Field} label="Supplier’s challan or invoice number"><${UI.Inp} value=${dcS[0]} onChange=${dcS[1]} placeholder="As printed on the supplier’s own paper" /></${UI.Field}></div>
      <div className="tw"><table className="bq"><thead><tr><th style=${{ width: '110px' }}>Item code</th><th>Item</th><th style=${{ width: '60px' }}>Unit</th><th className="r" style=${{ width: '88px' }}>Ordered</th><th className="r" style=${{ width: '110px' }}>Still to receive</th><th className="r" style=${{ width: '120px' }}>Arrived now</th></tr></thead>
        <tbody>${left.map(function (it) { var v = qS[0][it] || ''; return html`<tr key=${it} style=${Number(v) > 0 ? { background: 'var(--brand-soft)' } : null}><td><span className="code">${it}</span></td><td>${ERP.iname(it)}</td><td>${ERP.ITEMS[it].unit}</td><td className="r mono">${num(lc.items[it])}</td><td className="r mono"><b>${num(lc.items[it] - (lc.rcv[it] || 0))}</b></td>
          <td><input className="inp num" placeholder="0" inputMode="decimal" aria-label=${'Arrived now of ' + ERP.iname(it)} value=${v} onChange=${function (e) { var n = Object.assign({}, qS[0]); n[it] = wrap()(e); qS[1](n); }} /></td></tr>`; })}</tbody></table></div>
    </${UI.Modal}>`;
  };

  SCR.Challan = function (p) {
    var ctx = UI.use(), S = ctx.S, d = findBy(S.challans, p.id), slipS = useState(false), cS = useState(false);
    if (!d) return html`<${UI.Empty} title="No such challan" />`;
    var s = ERP.dcState(d), can = d.status !== 'done' && ['SITE', 'PM', 'KEEPER'].indexOf(ctx.role) >= 0 && ctx.sc.indexOf(d.to) >= 0;
    return html`<${R.Fragment}>
      <div className="gap"><${UI.Tag} tone=${s.tone}>${s.label}</${UI.Tag}><span className="sp" style=${{ flex: 1 }}></span><${UI.Btn} kind="sm" icon="eye" onClick=${function () { slipS[1](true); }}>View challan</${UI.Btn}><${SCR.DocMenu} items=${SCR.dcDocs(ctx, d)} />${can ? html`<${UI.Btn} kind="pri" onClick=${function () { cS[1](true); }}>Confirm receipt</${UI.Btn}>` : null}</div>
      <${UI.KV} items=${[['From', ERP.pname(S, d.from), d.tr ? 'for transfer ' + d.tr : ''], ['To', ERP.pname(S, d.to)], ['Dispatched', ERP.d(d.date, true), 'by ' + ERP.uname(S, d.by)], ['Vehicle', d.vehicle || '—', d.driver ? 'driver ' + d.driver : ''], ['Received so far', num(s.got) + ' of ' + num(s.sent), (d.acks || []).length ? (d.acks.length === 1 ? 'one receipt' : d.acks.length + ' receipts') : 'nothing yet']]} />
      <${UI.Card} title="Lines" flush=${true}>
        <${UI.Table} tools=${false} cols=${[{ k: 'c', label: 'Item code', kind: 'code' }, { k: 'i', label: 'Item' }, { k: 'prn', label: 'For', kind: 'code' }, { k: 'q', label: 'Dispatched', al: 'r' }, { k: 'r', label: 'Received', al: 'r' }, { k: 'l', label: 'Not yet received', al: 'r' }]}
          rows=${d.lines.map(function (l, i) { var left = l.qty - (l.rcv || 0); return { c: l.item, i: ERP.iname(l.item), prn: l.prn || '—', q: ERP.q(l.qty, l.item), r: l.rcv ? ERP.q(l.rcv, l.item) : '—', l: left > 0.0005 ? ERP.q(left, l.item) : '—', lTone: left > 0.0005 && d.status !== 'transit' ? 'bad' : '', _go: l.prn ? ['prn', { id: l.prn }] : null, _key: i }; })} nav=${ctx.nav} minw=${640} />
      </${UI.Card}>
      <${UI.Card} title="Acknowledged by the site" sub="Each time the site counted what came off the vehicle and signed for it — each one has its own acknowledgement slip" flush=${true}>
        <${UI.Table} tools=${false} cols=${[{ k: 'no', label: 'Acknowledgement', kind: 'code' }, { k: 'at', label: 'Received on' }, { k: 'by', label: 'Acknowledged by' }, { k: 'what', label: 'What arrived' }, { k: 'n', label: 'Note' }, { k: 'x', label: '', render: function (r) { return r._g ? html`<${UI.Btn} kind="sm" icon="down" onClick=${function (e) { e.stopPropagation(); SCR.saveRcpt(ctx, r._g); }}>Acknowledgement slip</${UI.Btn}>` : null; } }]}
          rows=${(d.acks || []).map(function (a, i) { return { no: d.id + '-A' + (i + 1), at: ERP.d(a.at), by: ERP.uname(S, a.by), what: a.lines.map(function (x) { return ERP.q(x.qty, d.lines[x.i].item) + ' ' + ERP.iname(d.lines[x.i].item); }).join(', '), n: a.note || '—', _g: ERP.siteReceipts(S, [d.to]).filter(function (g) { return g.key === d.id + '#' + i; })[0], _key: i }; })} empty="The site has not acknowledged anything off this challan yet." />
      </${UI.Card}>
      ${cS[0] ? html`<${SCR.ConfirmReceipt} id=${d.id} onClose=${function () { cS[1](false); }} />` : null}
      ${slipS[0] ? html`<${UI.Modal} wide=${true} title=${'Delivery challan ' + d.id} sub="No rates on a challan" onClose=${function () { slipS[1](false); }}>
        <div className="paper">${paperHead('DELIVERY CHALLAN', d.id, ERP.d(d.date, true))}
          <div style=${{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '14px', margin: '14px 0' }}><div><b>From</b><div>${ERP.pname(S, d.from)}</div></div><div><b>To</b><div>${ERP.pname(S, d.to)}</div></div><div><b>Vehicle</b><div>${d.vehicle || '—'}</div></div><div><b>Driver</b><div>${d.driver || '—'}</div></div></div>
          <div className="pt h" style=${{ gridTemplateColumns: '30px 110px 1fr 120px 90px' }}><span>Sl</span><span>Item code</span><span>Item</span><span>Against</span><span style=${{ textAlign: 'right' }}>Qty</span></div>
          ${d.lines.map(function (l, i) { return html`<div key=${i} className="pt" style=${{ gridTemplateColumns: '30px 110px 1fr 120px 90px' }}><span>${i + 1}</span><span>${l.item}</span><span>${ERP.iname(l.item)}</span><span>${l.prn || '—'}</span><span style=${{ textAlign: 'right' }}>${ERP.q(l.qty, l.item)}</span></div>`; })}
          <div className="ack"><div>Dispatched by</div><div>Driver</div><div>Received by (site)</div></div></div>
      </${UI.Modal}>` : null}
    </${R.Fragment}>`;
  };

  /* ================================================================ site stock, movement */
  var WHY = { in: 'Received', out: 'Sent to another site', issue: 'Issued to a worker', return: 'Taken back from a worker' };
  /* The store: what is in stock now, what is on the road to it, and when each item last came in and went out.
     Plain, like a store register; the store keeper issues and takes back from here. */
  SCR.SiteStock = function () {
    var ctx = UI.use(), S = ctx.S, keeper = ctx.role === 'KEEPER', hideS = useState(true), openS = useState(null);
    var rows = ERP.runReport(S, ctx.uid, 'stocknow', { project: ctx.sc.length === 1 ? ctx.sc[0] : 'ALL' }).rows.filter(function (r) { return !hideS[0] || r._s_h > 0.0005 || r.road !== '—'; });
    var item = openS[0], led = item ? ERP.runReport(S, ctx.uid, 'ledger', { project: item.p, item: item.it }) : null;
    return html`<${R.Fragment}>
      ${keeper ? html`<div className="home-acts" style=${{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 300px))' }}>
        <button type="button" className="hact pri" onClick=${function () { ctx.nav('issue'); }}><span className="ic"><${UI.Icon} name="send" size=${20} /></span><span><b>Issue</b><small>Material out, against a name</small></span></button>
        <button type="button" className="hact" onClick=${function () { ctx.nav('takeback'); }}><span className="ic"><${UI.Icon} name="undo" size=${20} /></span><span><b>Take back</b><small>What a worker brings back</small></span></button></div>` : null}
      <div className="gap"><label className=${'check ' + (hideS[0] ? 'on' : '')}><input type="checkbox" checked=${hideS[0]} onChange=${function () { hideS[1](!hideS[0]); }} /><span>Hide items with nothing left</span></label>
        <span style=${{ flex: 1 }}></span><${UI.Btn} kind="sm" icon="chart" onClick=${function () { ctx.nav('report', { id: 'stocksum' }); }}>Stock summary for a period</${UI.Btn}></div>
      <${UI.Card} flush=${true} foot="Quantities only. Click an item for every movement, dated, with the running balance.">
        <${UI.Table} cols=${(ctx.sc.length > 1 ? [{ k: 'proj', label: 'Site' }] : []).concat([{ k: 'item', label: 'Item', sub: 'code' }, { k: 'u', label: 'Unit' }, { k: 'h', label: 'In stock', al: 'r' }, { k: 'road', label: 'On the road', al: 'r' }, { k: 'li', label: 'Last in' }, { k: 'lo', label: 'Last out' }])}
          rows=${rows.map(function (r) { return Object.assign({}, r, { _go: null, hTone: r._s_h > 0.0005 ? '' : 'bad' }); })} onRow=${function (r) { openS[1]({ p: r._key.slice(0, r._key.length - r.code.length), it: r.code }); }} maxh=${620} empty="The store holds nothing yet. Material arrives here when a delivery is received." minw=${720} />
      </${UI.Card}>
      ${item ? html`<${UI.Modal} wide=${true} title=${ERP.iname(item.it)} sub=${item.it + ' · ' + ERP.pname(S, item.p) + ' · every movement, oldest first'} onClose=${function () { openS[1](null); }}
          foot=${html`<span className="sp"></span><${UI.Btn} onClick=${function () { openS[1](null); }}>Close</${UI.Btn}><${UI.Btn} kind="pri" icon="chart" onClick=${function () { openS[1](null); ctx.nav('report', { id: 'ledger', f: { project: item.p, item: item.it } }); }}>Open as a report</${UI.Btn}>`}>
        <${UI.Tiles} items=${led.tiles} />
        <${UI.Table} tools=${false} maxh=${420} cols=${led.cols} rows=${led.rows} nav=${function (k, q) { openS[1](null); ctx.nav(k, q); }} empty="This item has never moved here." />
      </${UI.Modal}>` : null}
    </${R.Fragment}>`;
  };
  SCR.Moves = function () {
    var ctx = UI.use(), S = ctx.S, store = ['STORE', 'PROC', 'MGMT', 'GM'].indexOf(ctx.role) >= 0, pS = useState('ALL');
    var places = (ctx.role === 'STORE' ? ['STORE'] : store ? ['STORE'].concat(ctx.sc) : ctx.sc);
    var rows = S.moves.filter(function (m) { return places.indexOf(m.place) >= 0 && (pS[0] === 'ALL' || m.place === pS[0]); }).slice().reverse();
    var W = { in: ['In', 'done'], out: ['Out', 'info'], issue: ['Issued', 'info'], return: ['Taken back', 'neutral'] };
    return html`<${R.Fragment}>
      ${places.length > 1 ? html`<${UI.Chips} items=${[{ label: 'All', on: pS[0] === 'ALL', go: function () { pS[1]('ALL'); } }].concat(places.map(function (p) { return { label: ERP.pname(S, p), on: pS[0] === p, go: function () { pS[1](p); } }; }))} />` : null}
      <${UI.Card} flush=${true} foot="For period filters and per-item drill-down, open Stock movement in the Report center."><${UI.Table} cols=${[{ k: 'date', label: 'Date' }, { k: 'doc', label: 'Document', kind: 'code' }, { k: 'place', label: 'Where' }, { k: 'dir', label: 'In / out', kind: 'tag' }, { k: 'item', label: 'Item' }, { k: 'qty', label: 'Qty', al: 'r' }, { k: 'note', label: 'From / to' }]}
        rows=${rows.map(function (m, i) { return { date: ERP.d(m.date), doc: m.doc, place: ERP.pname(S, m.place), dir: W[m.dir], item: ERP.iname(m.item), qty: ERP.q(m.qty, m.item), note: m.note, _key: i }; })} minw=${760} /></${UI.Card}>
    </${R.Fragment}>`;
  };

  /* ================================================================ expenses */
  /* ---- bill photos: taken with the phone camera or picked from files, made smaller before they are kept.
     The live system keeps them in file storage; the prototype keeps them in this browser. */
  var shrink = function (file) { return new Promise(function (ok, bad) {
    if (/pdf$/i.test(file.type) || /\.pdf$/i.test(file.name)) { if (file.size > 1.5e6) return bad(new Error(file.name + ' is over 1.5 MB. Take a photo of the bill instead.')); var rd = new FileReader(); rd.onload = function () { ok({ name: file.name, type: 'application/pdf', src: rd.result }); }; rd.onerror = function () { bad(new Error('Could not read ' + file.name)); }; rd.readAsDataURL(file); return; }
    if (!/^image\//.test(file.type)) return bad(new Error(file.name + ' is not a photo or a PDF'));
    var url = URL.createObjectURL(file), img = new Image();
    img.onload = function () { var k = Math.min(1, 1100 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k)); var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); ok({ name: (file.name || 'photo').replace(/\.[^.]+$/, '') + '.jpg', type: 'image/jpeg', src: c.toDataURL('image/jpeg', 0.65) }); };
    img.onerror = function () { URL.revokeObjectURL(url); bad(new Error('Could not open ' + file.name + ' as a photo')); };
    img.src = url;
  }); };
  var thumb = function (x) { return x.type === 'application/pdf' ? html`<span className="ph-pdf">PDF<small>${x.name}</small></span>` : html`<img src=${x.src} alt=${x.name} />`; };
  var PhotoView = function (p) {
    var ctx = UI.use(), x = p.list[p.i];
    var save = async function () { try { var b = await (await fetch(x.src)).blob(); var ext = x.type === 'application/pdf' ? '.pdf' : x.type === 'image/svg+xml' ? '.svg' : '.jpg'; var r = await G.XL.save(x.name.replace(/\.[^.]+$/, '') + ext, b); if (r === 'saved') ctx.toast(x.name + ' downloaded.'); } catch (e) { ctx.toast(e.message || 'The download did not go through', 'bad'); } };
    return html`<${UI.Modal} wide=${true} title=${x.name} sub=${(p.title ? p.title + ' · ' : '') + 'photo ' + (p.i + 1) + ' of ' + p.list.length + (x.at ? ' · added ' + ERP.d(x.at) : '')} onClose=${function () { p.set(null); }}
        foot=${html`<${UI.Btn} disabled=${p.i === 0} onClick=${function () { p.set(p.i - 1); }}>Previous</${UI.Btn}><span className="sp"></span><${UI.Btn} icon="down" onClick=${save}>Download</${UI.Btn}><${UI.Btn} disabled=${p.i === p.list.length - 1} onClick=${function () { p.set(p.i + 1); }}>Next</${UI.Btn}>`}>
      ${x.type === 'application/pdf' ? html`<iframe title=${x.name} src=${x.src} style=${{ width: '100%', height: '68vh', border: 0 }}></iframe>` : html`<img src=${x.src} alt=${x.name} style=${{ maxWidth: '100%', maxHeight: '68vh', display: 'block', margin: '0 auto', borderRadius: '8px' }} />`}
    </${UI.Modal}>`;
  };
  SCR.PhotoPick = function (p) {
    var ctx = UI.use(), vS = useState(null), busyS = useState(false), list = p.value || [];
    var add = async function (e) {
      var fs = Array.prototype.slice.call(e.target.files || []); e.target.value = ''; if (!fs.length) return;
      var room = ERP.MAX_PHOTOS - list.length; if (fs.length > room) { ctx.toast('Up to ' + ERP.MAX_PHOTOS + ' photos on a claim.', 'bad'); fs = fs.slice(0, room); }
      busyS[1](true); var out = list.slice();
      for (var i = 0; i < fs.length; i++) { try { var x = await shrink(fs[i]); x.at = ERP.TODAY; out.push(x); } catch (err) { ctx.toast(err.message, 'bad'); } }
      busyS[1](false); p.onChange(out);
    };
    return html`<div className="ph-pick">
      <div className="ph-row">
        ${list.map(function (x, i) { return html`<div key=${i} className="ph"><button type="button" className="ph-img" onClick=${function () { vS[1](i); }} aria-label=${'View ' + x.name}>${thumb(x)}</button><button type="button" className="ph-x" aria-label=${'Remove ' + x.name} title="Remove" onClick=${function () { p.onChange(list.filter(function (_, j) { return j !== i; })); }}>×</button></div>`; })}
        ${list.length < ERP.MAX_PHOTOS ? html`<label className="ph-add pri"><${UI.Icon} name="camera" size=${22} /><span>Take a photo</span><input type="file" accept="image/*" capture="environment" aria-label="Take a photo of the bill" onChange=${add} style=${{ display: 'none' }} /></label>
          <label className="ph-add"><${UI.Icon} name="up" size=${20} /><span>Choose a photo or PDF</span><input type="file" accept="image/*,application/pdf" multiple aria-label="Choose bill photos or a PDF" onChange=${add} style=${{ display: 'none' }} /></label>` : null}
      </div>
      ${busyS[0] ? html`<small className="muted">Preparing the photo…</small>` : null}
      ${vS[0] != null && list[vS[0]] ? html`<${PhotoView} list=${list} i=${vS[0]} set=${vS[1]} />` : null}
    </div>`;
  };
  SCR.PhotoStrip = function (p) {
    var vS = useState(null), list = p.list || [];
    if (!list.length) return html`<p className="muted" style=${{ margin: 0 }}>${p.empty || 'No photo attached.'}</p>`;
    return html`<div className="ph-row">${list.map(function (x, i) { return html`<button key=${i} type="button" className="ph-img lg" aria-label=${'View ' + x.name} onClick=${function () { vS[1](i); }}>${thumb(x)}</button>`; })}
      ${vS[0] != null ? html`<${PhotoView} list=${list} i=${vS[0]} set=${vS[1]} title=${p.title} />` : null}</div>`;
  };

  var ExpenseForm = function (p) {
    var ctx = UI.use(), S = ctx.S, f = p.f, set = function (patch) { p.set(Object.assign({}, f, patch)); };
    var save = function (submit) { var r = ctx.act(function (N) { var e = ERP.saveExpense(N, ctx.uid, f, submit); return e.id + (submit ? ' sent to ' + names(N, ERP.desk(N, 'EXPENSE', e).who) + '.' : ' saved as a draft.'); }); if (r !== undefined) p.set(null); };
    return html`<${UI.Modal} wide=${true} title=${f.id ? 'Change ' + f.id : 'New expense claim'} sub=${f.status === 'returned' ? 'Sent back: ' + f.note : 'The GM of the site decides it. Only what is allowed counts as cost.'} onClose=${function () { p.set(null); }}
        foot=${html`${(f.photos || []).length ? null : html`<small className="muted">Attach the bill photo to send it</small>`}<span className="sp"></span><${UI.Btn} onClick=${function () { p.set(null); }}>Cancel</${UI.Btn}><${UI.Btn} onClick=${function () { save(false); }}>Save as draft</${UI.Btn}><${UI.Btn} kind="pri" disabled=${!(f.photos || []).length} title=${(f.photos || []).length ? null : 'A claim cannot be sent without a photo of the bill'} onClick=${function () { save(true); }}>Send for approval</${UI.Btn}>`}>
      <div className="form">
        <${UI.Field} label="Site"><${UI.Sel} value=${f.project} onChange=${function (v) { set({ project: v }); }} options=${ctx.sc.map(function (x) { return [x, S.projects[x].name]; })} /></${UI.Field}>
        <${UI.Field} label="Kind of expense"><${UI.Sel} value=${f.cat} onChange=${function (v) { set({ cat: v }); }} options=${ERP.EXPENSE_CATS.map(function (c) { return [c, c]; })} /></${UI.Field}>
        <${UI.Field} label="Spent on"><${UI.Inp} type="date" value=${f.date} max=${ERP.TODAY} onChange=${function (v) { set({ date: v }); }} /></${UI.Field}>
        <${UI.Field} label="Amount (₹)"><${UI.Inp} num=${true} value=${f.amt} onChange=${function (v) { set({ amt: v.replace(/[^0-9.]/g, '') }); }} /></${UI.Field}>
      </div>
      <div className="ph-field"><span className="lbl">Photo of the bill<b className="req">Required</b></span>
        <${SCR.PhotoPick} value=${f.photos || []} onChange=${function (v) { set({ photos: v }); }} />
        <small className="muted">Take it with the phone camera, or pick a photo or a PDF — up to ${ERP.MAX_PHOTOS}. A claim cannot be sent without one; a draft can wait for it.</small></div>
      <${UI.Field} label="What it was for"><${UI.Area} value=${f.desc} onChange=${function (v) { set({ desc: v }); }} /></${UI.Field}>
      <div className="form">
        <${UI.Field} label="Paid to · optional"><${UI.Inp} value=${f.paidTo} onChange=${function (v) { set({ paidTo: v }); }} /></${UI.Field}>
        <${UI.Field} label="Bill number · optional"><${UI.Inp} value=${f.billNo} onChange=${function (v) { set({ billNo: v }); }} /></${UI.Field}>
      </div>
      <${UI.Field} label="Note · optional"><${UI.Inp} value=${f.claimNote} onChange=${function (v) { set({ claimNote: v }); }} /></${UI.Field}>
    </${UI.Modal}>`;
  };
  var ExpenseCard = function (p) {
    var ctx = UI.use(), S = ctx.S, e = findBy(S.expenses, p.id);
    if (!e) return null;
    var mine = e.by === ctx.uid, st = ERP.expState(S, e), allowed = e.approved == null ? null : e.approved;
    return html`<${UI.Modal} wide=${true} title=${e.id} sub=${ERP.pname(S, e.project) + ' · ' + e.cat + ' · spent ' + ERP.d(e.date)} onClose=${p.onClose}
        foot=${html`<span className="sp"></span>
          ${mine && e.status === 'pending' ? html`<${UI.Btn} onClick=${function () { ctx.act(function (N) { return ERP.withdrawExpense(N, ctx.uid, e.id); }); }}>Pull back</${UI.Btn}>` : null}
          ${mine && (e.status === 'draft' || e.status === 'returned') ? html`<${UI.Btn} onClick=${function () { p.edit(e); }}>Change</${UI.Btn}>` : null}
          ${ERP.canSign(S, ctx.uid, 'EXPENSE', e) ? html`<${UI.Btn} kind="pri" onClick=${function () { p.onClose(); ctx.openAp('EXPENSE:' + e.id); }}>Decide</${UI.Btn}>` : null}
          <${UI.Btn} onClick=${p.onClose}>Close</${UI.Btn}>`}>
      <${UI.Tiles} items=${[{ label: 'Claimed', value: ERP.inr(e.amt) }, { label: 'Allowed', value: allowed == null ? '—' : ERP.inr(allowed), tone: allowed != null && allowed < e.amt ? 'attention' : allowed != null ? 'done' : '' }, { label: 'Counts as cost', value: allowed == null ? '₹0' : ERP.inr(allowed) }, { label: 'Disallowed', value: allowed == null ? '—' : ERP.inr(e.amt - allowed) }]} />
      ${e.status === 'pending' ? html`<${UI.Banner} tone="info">${'With ' + names(S, ERP.desk(S, 'EXPENSE', e).who) + ' for a decision. Until it is decided it is not a cost.'}</${UI.Banner}>` : e.status === 'draft' ? html`<${UI.Banner} tone="info">A draft — not sent for approval.</${UI.Banner}>` : e.status === 'returned' || e.status === 'refused' || e.status === 'part' ? html`<${UI.Banner} tone=${e.status === 'refused' ? 'bad' : 'warn'}><b>${st[0]}.</b> “${e.note}”</${UI.Banner}>` : null}
      <p style=${{ margin: 0 }}>${e.desc}</p>
      <div className="ph-field"><span className="lbl">Bill</span><${SCR.PhotoStrip} list=${e.photos} title=${e.id} empty=${e.status === 'draft' ? 'No photo yet — attach one before sending.' : 'No photo attached.'} /></div>
      <${UI.KV} items=${[['Claimed by', ERP.uname(S, e.by)], e.paidTo ? ['Paid to', e.paidTo] : null, e.billNo ? ['Bill number', e.billNo] : null, e.claimNote ? ['Note', e.claimNote] : null]} />
      <${UI.Table} tools=${false} cols=${[{ k: 'w', label: 'When' }, { k: 'a', label: 'What happened', kind: 'tag' }, { k: 'm', label: 'Amount', al: 'r' }, { k: 'b', label: 'By' }, { k: 'n', label: 'Note' }]} rows=${(e.events || []).map(function (ev, i) { return { w: ERP.d(ev.at), a: [ev.act, /Refused|back/i.test(ev.act) ? 'stopped' : /Approved/.test(ev.act) ? 'done' : 'info'], m: ev.amt == null ? '—' : ERP.inr(ev.amt), b: ERP.uname(S, ev.by), n: ev.note || '—', _key: i }; })} empty="Not sent for approval yet." />
    </${UI.Modal}>`;
  };
  SCR.Expenses = function () {
    var ctx = UI.use(), S = ctx.S, fS = useState(null), cS = useState(null), canRaise = ['SITE', 'PM'].indexOf(ctx.role) >= 0;
    var list = S.expenses.filter(function (e) { return ctx.sc.indexOf(e.project) >= 0 && (e.status !== 'draft' || e.by === ctx.uid); });
    var edit = function (e) { cS[1](null); fS[1](e ? { id: e.id, project: e.project, date: e.date, cat: e.cat, amt: String(e.amt), desc: e.desc, paidTo: e.paidTo || '', billNo: e.billNo || '', claimNote: e.claimNote || '', photos: (e.photos || []).slice(), note: e.note, status: e.status } : { project: ctx.sc[0], date: ERP.TODAY, cat: 'Labour', amt: '', desc: '', paidTo: '', billNo: '', claimNote: '', photos: [] }); };
    var claimed = ERP.sum(list.filter(function (e) { return e.status !== 'draft'; }), function (e) { return e.amt; }), allowed = ERP.sum(list, function (e) { return e.approved || 0; });
    var decided = list.filter(function (e) { return e.approved != null; }), dis = ERP.sum(decided, function (e) { return e.amt - e.approved; }), wait = ERP.sum(list.filter(function (e) { return e.status === 'pending'; }), function (e) { return e.amt; });
    var back = list.filter(function (e) { return e.status === 'returned' && e.by === ctx.uid; });
    var tS = useState('open'), tab = tS[0], shownE = list.filter(function (e) { return (e.approved != null) === (tab === 'done'); });
    return html`<${R.Fragment}>
      ${canRaise ? html`<div><${UI.Btn} kind="pri" icon="plus" onClick=${function () { edit(null); }}>New expense claim</${UI.Btn}></div>` : null}
      ${back.length ? html`<${UI.Banner} tone="warn"><b>${back.length + (back.length === 1 ? ' claim' : ' claims')} sent back to you.</b> Open ${back.length === 1 ? 'it' : 'each one'}, change it and send it again.</${UI.Banner}>` : null}
      <${UI.Chips} items=${[{ label: 'Open', n: list.length - decided.length, on: tab === 'open', go: function () { tS[1]('open'); } }, { label: 'Decided', n: decided.length, on: tab === 'done', go: function () { tS[1]('done'); } }]} />
      <${UI.Card} flush=${true} foot=${tab === 'open' ? (wait ? ERP.money(wait) + ' is with the GM for a decision. ' : '') + 'Drafts, claims waiting for the GM and claims sent back. Decided claims move to Decided.' : 'Allowed ' + ERP.money(allowed) + (dis ? ' · disallowed ' + ERP.money(dis) : '') + '. What is allowed is what counts as cost; the Expense report in Reports has every claim.'}>
        <${UI.Table} cols=${[{ k: 'id', label: 'Claim', kind: 'code' }, { k: 'd', label: 'Spent on' }, { k: 'p', label: 'Site' }, { k: 'cat', label: 'Kind' }, { k: 'what', label: 'What for', sub: 'to' }, { k: 'amt', label: 'Claimed', al: 'r' }, { k: 'ok', label: 'Allowed', al: 'r' }, { k: 'ph', label: 'Bill' }, { k: 'st', label: 'Status', kind: 'tag' }, { k: 'by', label: 'Claimed by' }]} filters=${['st', 'cat']}
          rows=${shownE.map(function (e) { return { id: e.id, d: ERP.d(e.date), p: ERP.pname(S, e.project), cat: e.cat, what: e.desc, to: e.paidTo ? 'paid to ' + e.paidTo : '', amt: ERP.inr(e.amt), ok: e.approved != null ? ERP.inr(e.approved) : '—', ph: (e.photos || []).length ? (e.photos.length === 1 ? '1 photo' : e.photos.length + ' photos') : e.status === 'draft' ? 'not yet' : '—', phTone: !(e.photos || []).length && e.status === 'draft' ? 'warn' : '', okTone: e.approved != null && e.approved < e.amt ? 'warn' : '', st: ERP.expState(S, e), by: ERP.uname(S, e.by), _e: e, _key: e.id }; })}
          onRow=${function (r) { cS[1](r._e.id); }} empty="No claims yet." minw=${980} />
      </${UI.Card}>
      ${cS[0] ? html`<${ExpenseCard} id=${cS[0]} edit=${edit} onClose=${function () { cS[1](null); }} />` : null}
      ${fS[0] ? html`<${ExpenseForm} f=${fS[0]} set=${fS[1]} />` : null}
    </${R.Fragment}>`;
  };

  /* ================================================================ site to site */
  var RequestModal = function (p) {
    var ctx = UI.use(), S = ctx.S, t = findBy(S.transfers, p.id), nS = useState('');
    if (!t) return null;
    var prn = findBy(S.prns, t.prn), ts = ERP.transferState(S, t), can = ERP.canSign(S, ctx.uid, 'TRANSFER', t), hand = ERP.siteHand(S, t.from, t.item);
    var run = function (accept) { var r = ctx.act(function (N) { return ERP.decideTransfer(N, ctx.uid, t.id, accept, nS[0]); }); if (r !== undefined) p.onClose(); };
    return html`<${UI.Modal} wide=${true} title=${t.id} sub=${ERP.pname(S, t.from) + ' → ' + ERP.pname(S, t.to) + ' · for ' + t.prn} onClose=${p.onClose}
        foot=${can ? html`<${UI.Btn} kind="bad" disabled=${!nS[0].trim()} title="Your site will not send it; Procurement finds it another way" onClick=${function () { run(false); }}>Reject</${UI.Btn}><span className="sp"></span><${UI.Btn} kind="pri" title="Your site agrees to send it, then dispatches it on a delivery challan" onClick=${function () { run(true); }}>Accept</${UI.Btn}>` : html`<span className="sp"></span><${UI.Btn} onClick=${p.onClose}>Close</${UI.Btn}>`}>
      <${UI.Tiles} items=${[{ label: 'Asked for', value: ERP.q(t.qty, t.item) }, { label: 'Sent', value: ERP.q(t.sent || 0, t.item) }, { label: 'Received there', value: ERP.q(ts.got, t.item) }, { label: 'Needed by', value: prn ? ERP.d(prn.need) : '—', tone: prn && prn.need < ERP.TODAY && ts.got < t.qty ? 'stopped' : '' }]} />
      ${hand < t.qty - (t.sent || 0) && t.status !== 'sent' && t.status !== 'refused' ? html`<${UI.Banner} tone="bad">${'Your site holds only ' + ERP.q(hand, t.item) + ' of what is asked.'}</${UI.Banner}>` : null}
      ${t.note ? html`<${UI.Banner} tone="info">${'Procurement: “' + t.note + '”'}</${UI.Banner}>` : null}
      <${UI.Table} tools=${false} cols=${[{ k: 'c', label: 'Item code', kind: 'code' }, { k: 'i', label: 'Item' }, { k: 'u', label: 'Unit' }, { k: 'a', label: 'Asked for', al: 'r' }, { k: 's', label: 'Sent', al: 'r' }, { k: 'h', label: 'In our stock', al: 'r' }]} rows=${[{ c: t.item, i: ERP.iname(t.item), u: ERP.ITEMS[t.item].unit, a: num(t.qty), s: num(t.sent || 0), h: num(hand), hTone: hand < t.qty ? 'bad' : '', _key: 1 }]} />
      ${can ? html`<${UI.Field} label="Reason · required if you reject it — Procurement sees this"><${UI.Area} value=${nS[0]} onChange=${nS[1]} /></${UI.Field}>` : html`<${UI.Banner} tone="info">${t.status === 'pending' ? 'Waiting on ' + names(S, ERP.desk(S, 'TRANSFER', t).who) + ' to answer.' : ts.label + '.'}</${UI.Banner}>`}
    </${UI.Modal}>`;
  };
  var DispatchModal = function (p) {
    var ctx = UI.use(), S = ctx.S, t = findBy(S.transfers, p.id), left = t.qty - (t.sent || 0), hand = ERP.siteHand(S, t.from, t.item);
    var fS = useState({ at: ERP.TODAY, vehicle: '', driver: '', qty: String(Math.min(left, hand)) }), f = fS[0], set = function (x) { fS[1](Object.assign({}, f, x)); };
    return html`<${UI.Modal} wide=${true} title=${'Dispatch for ' + t.id} sub=${ERP.pname(S, t.from) + ' → ' + ERP.pname(S, t.to)} onClose=${p.onClose}
        foot=${html`<span className="sp"></span><${UI.Btn} onClick=${p.onClose}>Cancel</${UI.Btn}><${UI.Btn} kind="pri" onClick=${function () { var r = ctx.act(function (N) { return ERP.dispatchTransfer(N, ctx.uid, t.id, f); }); if (r !== undefined) p.onClose(); }}>Dispatch</${UI.Btn}>`}>
      ${hand < left ? html`<${UI.Banner} tone="bad">${'Your site holds only ' + ERP.q(hand, t.item) + '. Send what you have; the rest stays on the request.'}</${UI.Banner}>` : null}
      <${UI.Banner} tone="info">This writes a delivery challan from your site. ${ERP.pname(S, t.to)} confirms receipt of it like any other challan.</${UI.Banner}>
      <div className="form" style=${{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
        <${UI.Field} label="Dispatch date"><${UI.Inp} type="date" value=${f.at} max=${ERP.TODAY} onChange=${function (v) { set({ at: v }); }} /></${UI.Field}>
        <${UI.Field} label="Vehicle number · optional"><${UI.Inp} value=${f.vehicle} onChange=${function (v) { set({ vehicle: v }); }} /></${UI.Field}>
        <${UI.Field} label="Driver’s name · optional"><${UI.Inp} value=${f.driver} onChange=${function (v) { set({ driver: v }); }} /></${UI.Field}></div>
      <div className="tw"><table className="bq"><thead><tr><th style=${{ width: '110px' }}>Item code</th><th>Item</th><th className="r" style=${{ width: '100px' }}>Still to send</th><th className="r" style=${{ width: '100px' }}>In our stock</th><th className="r" style=${{ width: '120px' }}>Send now</th></tr></thead>
        <tbody><tr><td><span className="code">${t.item}</span></td><td>${ERP.iname(t.item)}</td><td className="r mono">${num(left)}</td><td className="r mono">${num(hand)}</td><td><input className="inp num" inputMode="decimal" aria-label=${'Quantity of ' + ERP.iname(t.item) + ' to send'} value=${f.qty} onChange=${function (e) { set({ qty: wrap()(e) }); }} /></td></tr></tbody></table></div>
    </${UI.Modal}>`;
  };
  SCR.Requests = function () {
    var ctx = UI.use(), S = ctx.S, oS = useState(null), dS = useState(null), fS = useState('open');
    var all = S.transfers.filter(function (t) { return ctx.sc.indexOf(t.from) >= 0; });
    var open = function (t) { return t.status === 'pending' || t.status === 'accepted' || (t.status === 'sent' && ERP.transferState(S, t).got < t.qty - 0.0005); };
    var list = all.filter(function (t) { return fS[0] === 'all' ? !open(t) : open(t); });
    var n = { wait: all.filter(function (t) { return t.status === 'pending'; }).length, send: all.filter(function (t) { return t.status === 'accepted'; }).length, road: all.filter(function (t) { return t.status === 'sent' && ERP.transferState(S, t).got < t.qty - 0.0005; }).length };
    var late = all.filter(function (t) { var r = findBy(S.prns, t.prn); return open(t) && r && r.need < ERP.TODAY; }).length;
    return html`<${R.Fragment}>
      ${late ? html`<${UI.Banner} tone="warn"><b>${late + (late === 1 ? ' request is' : ' requests are')} past the needed-by date.</b> Answer or send it today.</${UI.Banner}>` : null}
      <${UI.Chips} items=${[{ label: 'Open', n: all.filter(open).length, on: fS[0] === 'open', go: function () { fS[1]('open'); } }, { label: 'Done', n: all.filter(function (t) { return !open(t); }).length, on: fS[0] === 'all', go: function () { fS[1]('all'); } }]} />
      <${UI.Card} flush=${true}>
        <${UI.Table} cols=${[{ k: 'id', label: 'Request', kind: 'code', sub: 'date' }, { k: 'to', label: 'Send to' }, { k: 'prn', label: 'For PRN', kind: 'code' }, { k: 'need', label: 'Needed by' }, { k: 'item', label: 'Item' }, { k: 'a', label: 'Asked for', al: 'r' }, { k: 's', label: 'Sent', al: 'r' }, { k: 'st', label: 'Status', kind: 'tag' }, { k: 'x', label: '', render: function (r) { var t = r._t; return t.status === 'pending' && ERP.canSign(S, ctx.uid, 'TRANSFER', t) ? html`<${UI.Btn} kind="sm pri" onClick=${function (e) { e.stopPropagation(); oS[1](t.id); }}>Answer</${UI.Btn}>` : t.status === 'accepted' ? html`<${UI.Btn} kind="sm pri" onClick=${function (e) { e.stopPropagation(); dS[1](t.id); }}>Dispatch</${UI.Btn}>` : null; } }]}
          rows=${list.map(function (t) { var r = findBy(S.prns, t.prn), ts = ERP.transferState(S, t); return { id: t.id, date: 'asked ' + ERP.d(t.date), to: ERP.pname(S, t.to), prn: t.prn, need: r ? ERP.d(r.need) : '—', needTone: r && r.need < ERP.TODAY && open(t) ? 'bad' : '', item: ERP.iname(t.item), a: ERP.q(t.qty, t.item), s: num(t.sent || 0), st: [ts.label, ts.tone], _t: t, _key: t.id }; })}
          onRow=${function (r) { oS[1](r._t.id); }} empty="Nothing has been asked of your site." minw=${1000} />
      </${UI.Card}>
      ${oS[0] ? html`<${RequestModal} id=${oS[0]} onClose=${function () { oS[1](null); }} />` : null}
      ${dS[0] ? html`<${DispatchModal} id=${dS[0]} onClose=${function () { dS[1](null); }} />` : null}
    </${R.Fragment}>`;
  };
  var ReorderModal = function (p) {
    var ctx = UI.use(), S = ctx.S, rows = ERP.lentRows(S, p.site).filter(function (x) { return x.toReorder > 0; }), qS = useState({}), nS = useState('');
    var any = Object.keys(qS[0]).some(function (k) { return Number(qS[0][k]) > 0; });
    return html`<${UI.Modal} wide=${true} title="Reorder what was sent" sub=${ERP.pname(S, p.site)} onClose=${p.onClose}
        foot=${html`<span className="sp"></span><${UI.Btn} onClick=${p.onClose}>Cancel</${UI.Btn}><${UI.Btn} kind="pri" disabled=${!any} onClick=${function () { var r = ctx.act(function (N) { return ERP.reorderLent(N, ctx.uid, p.site, { need: nS[0], qty: qS[0] }); }); if (r !== undefined) p.onClose(); }}>Raise the PRN</${UI.Btn}>`}>
      <${UI.Banner} tone="info">This raises a real PRN to the store for what your site sent away. It replaces stock the site already had, so it does <b>not</b> count against the BOQ a second time. It is approved like any other PRN.</${UI.Banner}>
      <div className="form"><${UI.Field} label="Needed by · optional"><${UI.Inp} type="date" value=${nS[0]} min=${ERP.TODAY} onChange=${nS[1]} /></${UI.Field}></div>
      <div className="tw"><table className="bq"><thead><tr><th style=${{ width: '110px' }}>Item code</th><th>Item</th><th className="r">Sent out</th><th className="r">Already reordered</th><th className="r">Still to reorder</th><th className="r">In our stock</th><th className="r" style=${{ width: '120px' }}>Reorder now</th></tr></thead>
        <tbody>${rows.length ? rows.map(function (x) { return html`<tr key=${x.item}><td><span className="code">${x.item}</span></td><td>${ERP.iname(x.item)}</td><td className="r mono">${num(x.lent)}</td><td className="r mono">${num(x.reordered)}</td><td className="r mono"><b>${num(x.toReorder)}</b></td><td className="r mono">${num(x.hand)}</td><td><input className="inp num" placeholder="0" inputMode="decimal" aria-label=${'Quantity of ' + ERP.iname(x.item) + ' to reorder'} value=${qS[0][x.item] || ''} onChange=${function (e) { var q = Object.assign({}, qS[0]); q[x.item] = wrap()(e); qS[1](q); }} /></td></tr>`; }) : html`<tr><td colSpan="7"><${UI.Empty} title="Nothing left to reorder">Everything sent out has been reordered.</${UI.Empty}></td></tr>`}</tbody></table></div>
    </${UI.Modal}>`;
  };
  SCR.Sent = function () {
    var ctx = UI.use(), S = ctx.S, pS = useState(ctx.sc[0]), rS = useState(false), p = pS[0];
    var dcs = S.challans.filter(function (d) { return d.from === p; }), lent = ERP.lentRows(S, p);
    var tot = { lent: ERP.sum(lent, function (x) { return x.lent; }), re: ERP.sum(lent, function (x) { return x.reordered; }), to: ERP.sum(lent, function (x) { return x.toReorder; }) };
    return html`<${R.Fragment}>
      <div className="gap">${ctx.sc.length > 1 ? html`<${UI.Chips} items=${ctx.sc.map(function (x) { return { label: S.projects[x].name, on: p === x, go: function () { pS[1](x); } }; })} />` : null}<span style=${{ flex: 1 }}></span><${UI.Btn} kind="pri" disabled=${tot.to <= 0} title=${tot.to <= 0 ? 'Nothing sent out is waiting to be replaced' : null} onClick=${function () { rS[1](true); }}>Reorder what was sent</${UI.Btn}></div>
      <${UI.Tiles} items=${[{ label: 'Delivery challans sent', value: dcs.length }, { label: 'Units sent to other sites', value: num(tot.lent) }, { label: 'Units already reordered', value: num(tot.re) }, { label: 'Units still to reorder', value: num(tot.to), tone: tot.to ? 'attention' : '' }]} />
      <${UI.Banner} tone="info">What your site sent to another site leaves its stock. Reorder it from the store when you need it back — the replacement PRN does not count against the BOQ.</${UI.Banner}>
      <${UI.Card} title="Sent, challan by challan" flush=${true}>
        <${UI.Table} cols=${[{ k: 'id', label: 'Challan', kind: 'code', sub: 'date' }, { k: 'to', label: 'Sent to' }, { k: 'prn', label: 'For PRN', kind: 'code' }, { k: 'n', label: 'Items', al: 'r' }, { k: 's', label: 'Sent', al: 'r' }, { k: 'r', label: 'Received there', al: 'r' }, { k: 'w', label: 'On the road', al: 'r' }, { k: 'st', label: 'Status', kind: 'tag' }]}
          rows=${dcs.map(function (d) { var s = ERP.dcState(d); return { id: d.id, date: ERP.d(d.date), to: ERP.pname(S, d.to), prn: d.lines.map(function (l) { return l.prn; }).filter(Boolean).join(', ') || '—', n: d.lines.length, s: num(s.sent), r: num(s.got), w: s.left ? num(s.left) : '—', st: [s.label, s.tone], _go: ['challan', { id: d.id }], _key: d.id }; })} nav=${ctx.nav} empty="This site has sent nothing to another site." minw=${860} />
      </${UI.Card}>
      ${rS[0] ? html`<${ReorderModal} site=${p} onClose=${function () { rS[1](false); }} />` : null}
    </${R.Fragment}>`;
  };

  /* ================================================================ the site store
     The store keeper of a site issues material to the people doing the work and takes back what they return.
     People are typed by name (they are not logins). Who holds what is open to the whole site team, the project
     manager, the GM and Management: it is the audit of where the site's material physically is. */
  var personItems = function (S, p, who) {
    var o = {}; (S.issues || []).forEach(function (d) { if (d.project !== p || d.person !== who) return; d.lines.forEach(function (l) { var r = o[l.item] = o[l.item] || { iss: 0, ret: 0 }; if (d.kind === 'issue') r.iss += l.qty; else r.ret += l.qty; }); });
    return o;
  };
  var KIND = { issue: ['Issued', 'info'], return: ['Taken back', 'done'] };
  var slipWhat = function (d) { return d.lines.map(function (l) { return ERP.q(l.qty, l.item) + ' ' + ERP.iname(l.item); }).join(', '); };
  var SlipModal = function (p) {
    var S = p.S, d = findBy(S.issues || [], p.id);
    if (!d) return null;
    var iss = d.kind === 'issue', cols = '30px 110px 1fr 70px 100px';
    return html`<${UI.Modal} wide=${true} title=${(iss ? 'Issue slip ' : 'Take-back slip ') + d.id} sub=${ERP.pname(S, d.project) + ' site store · ' + ERP.d(d.date, true)} onClose=${p.onClose}
        foot=${html`<span className="sp"></span><${UI.Btn} onClick=${p.onClose}>${p.doneLabel || 'Close'}</${UI.Btn}><${UI.Btn} kind="pri" icon="print" onClick=${function () { try { G.print(); } catch (e) { /* printing is the browser's */ } }}>Print</${UI.Btn}>`}>
      ${p.fresh ? html`<${UI.Banner} tone="ok"><b>${iss ? 'Issued to ' + d.person + '.' : 'Taken back from ' + d.person + '.'}</b> ${iss ? 'It has left the site stock and now shows against ' + d.person + ' under Who holds what.' : 'It is back in the site stock.'}</${UI.Banner}>` : null}
      <div className="paper">${paperHead(iss ? 'MATERIAL ISSUE SLIP' : 'MATERIAL RETURN SLIP', d.id, ERP.d(d.date, true))}
        <div style=${{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px', margin: '14px 0' }}><div><b>Site store</b><div>${ERP.pname(S, d.project)}</div></div><div><b>${iss ? 'Issued to' : 'Returned by'}</b><div>${d.person}</div></div><div><b>Store keeper</b><div>${ERP.uname(S, d.by)}</div></div></div>
        ${d.note ? html`<div style=${{ marginBottom: '10px' }}><b>For:</b> ${d.note}</div>` : null}
        <div className="pt h" style=${{ gridTemplateColumns: cols }}><span>Sl</span><span>Item code</span><span>Item</span><span>Unit</span><span style=${{ textAlign: 'right' }}>Qty</span></div>
        ${d.lines.map(function (l, i) { return html`<div key=${i} className="pt" style=${{ gridTemplateColumns: cols }}><span>${i + 1}</span><span>${l.item}</span><span>${ERP.iname(l.item)}</span><span>${ERP.ITEMS[l.item].unit}</span><span style=${{ textAlign: 'right' }}>${num(l.qty)}</span></div>`; })}
        <div className="ack"><div>Store keeper</div><div>${iss ? 'Received by' : 'Returned by'}</div></div><small>Quantities only — the site store keeps no money.</small></div>
    </${UI.Modal}>`;
  };
  var keeperSite = function (ctx) {
    var p = ctx.sc[0], x = p && ctx.S.projects[p];
    if (!x) return { stop: html`<${UI.Card}><${UI.Empty} title="No site store yet">Planning names you store keeper of a site when the site is set up.</${UI.Empty}></${UI.Card}>` };
    if (x.keeper !== ctx.uid) return { stop: html`<${UI.Banner} tone="info">Only the store keeper of ${x.name}, ${ERP.uname(ctx.S, x.keeper) || 'when one is named'}, issues and takes back material.</${UI.Banner}>` };
    return { p: p, x: x };
  };

  SCR.Issue = function () {
    var ctx = UI.use(), S = ctx.S, k = keeperSite(ctx), fS = useState({ date: ERP.TODAY, person: '', note: '' }), qS = useState({}), findS = useState(''), doneS = useState(null);
    if (k.stop) return k.stop;
    var p = k.p, f = fS[0], set = function (o) { fS[1](Object.assign({}, f, o)); };
    var hold = ERP.holdings(S, p), who = f.person.replace(/\s+/g, ' ').trim(), theirs = hold[who] || {};
    var known = Object.keys(hold).sort(), holdsN = Object.keys(theirs).filter(function (it) { return theirs[it] > 0.0005; }).length;
    var words = findS[0].trim().toLowerCase().split(/\s+/).filter(Boolean);
    var all = Object.keys(S.siteStock[p]).filter(function (it) { return ERP.siteHand(S, p, it) > 0.0005; }).sort(function (a, b) { return ERP.iname(a) < ERP.iname(b) ? -1 : 1; });
    var items = all.filter(function (it) { var h = (it + ' ' + ERP.iname(it)).toLowerCase(); return words.every(function (w) { return h.indexOf(w) >= 0; }) || Number(qS[0][it]) > 0; });
    var typed = all.filter(function (it) { return Number(qS[0][it]) > 0; }), over = typed.filter(function (it) { return Number(qS[0][it]) > ERP.siteHand(S, p, it) + 0.0005; });
    var save = function () { var id = null; var r = ctx.act(function (N) { var d = ERP.issueMaterial(N, ctx.uid, p, { date: f.date, person: who, note: f.note, lines: typed.map(function (it) { return { item: it, qty: qS[0][it] }; }) }); id = d.id; return d.id + ' · ' + typed.length + (typed.length === 1 ? ' item' : ' items') + ' issued to ' + d.person + '.'; }); if (r !== undefined && id) doneS[1](id); };
    if (doneS[0]) return html`<${SlipModal} S=${S} id=${doneS[0]} fresh=${true} doneLabel="Issue more" onClose=${function () { doneS[1](null); qS[1]({}); fS[1]({ date: f.date, person: '', note: '' }); findS[1](''); }} />`;
    return html`<${R.Fragment}>
      <div className="form" style=${{ maxWidth: '860px' }}>
        <${UI.Field} label="Issued to" hint=${!who ? 'Pick someone this store has issued to before, or type a new name.' : hold[who] ? who + (holdsN ? ' holds ' + holdsN + (holdsN === 1 ? ' item' : ' items') + ' from this store already.' : ' holds nothing from this store right now.') : 'New name — it starts a line under Who holds what.'}><input className="inp" list="ajp-people" value=${f.person} placeholder="Name and trade, e.g. Mahesh (electrician)" onChange=${function (e) { set({ person: e.target.value }); }} /></${UI.Field}>
        <datalist id="ajp-people">${known.map(function (w) { return html`<option key=${w} value=${w} />`; })}</datalist>
        <${UI.Field} label="Issued on"><${UI.Inp} type="date" value=${f.date} max=${ERP.TODAY} onChange=${function (v) { set({ date: v }); }} /></${UI.Field}>
        <${UI.Field} label="For (optional)"><${UI.Inp} value=${f.note} placeholder="e.g. DB room wiring, block B" onChange=${function (v) { set({ note: v }); }} /></${UI.Field}>
      </div>
      <${UI.Card} title="What is being issued" sub=${'From the ' + k.x.name + ' site store · only items in stock are listed'} flush=${true}
          act=${html`<input className="inp" style=${{ width: '240px' }} value=${findS[0]} placeholder="Find an item" aria-label="Find an item" onChange=${function (e) { findS[1](e.target.value); }} />`}>
        <div className="tw"><table className="bq"><thead><tr><th style=${{ width: '110px' }}>Item code</th><th>Item</th><th style=${{ width: '60px' }}>Unit</th><th className="r" style=${{ width: '110px' }}>In site store</th><th className="r" style=${{ width: '130px' }}>${who ? 'Already with them' : 'With people'}</th><th className="r" style=${{ width: '120px' }}>Issue now</th></tr></thead>
          <tbody>${items.map(function (it) { var v = qS[0][it] || '', h = ERP.siteHand(S, p, it), bad = Number(v) > h + 0.0005, w = who ? Math.max(0, theirs[it] || 0) : ERP.sum(known, function (n) { return Math.max(0, hold[n][it] || 0); });
            return html`<tr key=${it} style=${Number(v) > 0 ? { background: 'var(--brand-soft)' } : null}><td><span className="code">${it}</span></td><td>${ERP.iname(it)}${ERP.ITEMS[it].make ? html`<small>${ERP.ITEMS[it].make}</small>` : null}</td><td>${ERP.ITEMS[it].unit}</td><td className="r mono"><b>${num(h)}</b></td><td className="r mono">${w > 0.0005 ? num(w) : '—'}</td>
              <td><input className="inp num" placeholder="0" inputMode="decimal" aria-label=${'Issue now of ' + ERP.iname(it)} style=${bad ? { borderColor: 'var(--red)' } : null} value=${v} onChange=${function (e) { var n = Object.assign({}, qS[0]); n[it] = wrap()(e); qS[1](n); }} />${bad ? html`<small className="bad-t">more than in stock</small>` : null}</td></tr>`; })}
            ${!items.length ? html`<tr><td colSpan="6" className="muted" style=${{ padding: '18px' }}>${all.length ? 'No item matches.' : 'The site store holds nothing to issue. Material arrives when a delivery is received.'}</td></tr>` : null}</tbody></table></div>
      </${UI.Card}>
      <div className="card pad" style=${{ display: 'flex', gap: '18px', alignItems: 'center', flexWrap: 'wrap' }}>
        <span><b className="mono" style=${{ fontSize: '18px' }}>${typed.length}</b> <span className="muted">${typed.length === 1 ? 'item on this slip' : 'items on this slip'}</span></span>
        <span className="muted" style=${{ flex: 1, minWidth: '220px', fontSize: '12.5px' }}>${!who ? 'Type who it is issued to.' : over.length ? 'Bring the quantities down to what is in the site store.' : typed.length ? 'It leaves the site stock and shows against ' + who + ' until they bring it back.' : 'Type a quantity against what you are handing over.'}</span>
        <${UI.Btn} onClick=${function () { ctx.back(); }}>Cancel</${UI.Btn}><${UI.Btn} kind="pri" icon="send" disabled=${!who || !typed.length || over.length > 0} onClick=${save}>Issue</${UI.Btn}></div>
    </${R.Fragment}>`;
  };

  SCR.TakeBack = function (p0) {
    var ctx = UI.use(), S = ctx.S, k = keeperSite(ctx), ppl = k.p ? ERP.people(S, k.p).filter(function (r) { return r.items > 0; }) : [];
    var pS = useState(p0.person && ppl.some(function (r) { return r.person === p0.person; }) ? p0.person : ppl[0] ? ppl[0].person : ''), fS = useState({ date: ERP.TODAY, note: '' }), qS = useState({}), doneS = useState(null);
    if (k.stop) return k.stop;
    var p = k.p, who = pS[0], f = fS[0], hold = ERP.holdings(S, p)[who] || {}, pi = personItems(S, p, who);
    if (doneS[0]) return html`<${SlipModal} S=${S} id=${doneS[0]} fresh=${true} doneLabel="Done" onClose=${function () { doneS[1](null); qS[1]({}); }} />`;
    if (!ppl.length) return html`<${UI.Card}><${UI.Empty} title="Nobody holds material from this store">Whatever you issue shows here, against the person, until they bring it back.</${UI.Empty}></${UI.Card}>`;
    var items = Object.keys(hold).filter(function (it) { return hold[it] > 0.0005; }).sort(function (a, b) { return ERP.iname(a) < ERP.iname(b) ? -1 : 1; });
    var typed = items.filter(function (it) { return Number(qS[0][it]) > 0; }), over = typed.filter(function (it) { return Number(qS[0][it]) > hold[it] + 0.0005; });
    var save = function () { var id = null; var r = ctx.act(function (N) { var d = ERP.takeBack(N, ctx.uid, p, { date: f.date, person: who, note: f.note, lines: typed.map(function (it) { return { item: it, qty: qS[0][it] }; }) }); id = d.id; return d.id + ' · taken back from ' + who + '.'; }); if (r !== undefined && id) doneS[1](id); };
    return html`<${R.Fragment}>
      <div className="form" style=${{ maxWidth: '860px' }}>
        <${UI.Field} label="Who is bringing it back"><${UI.Sel} value=${who} onChange=${function (v) { pS[1](v); qS[1]({}); }} options=${ppl.map(function (r) { return [r.person, r.person + ' · holds ' + r.items + (r.items === 1 ? ' item' : ' items')]; })} /></${UI.Field}>
        <${UI.Field} label="Brought back on"><${UI.Inp} type="date" value=${f.date} max=${ERP.TODAY} onChange=${function (v) { fS[1](Object.assign({}, f, { date: v })); }} /></${UI.Field}>
        <${UI.Field} label="Note (optional)"><${UI.Inp} value=${f.note} placeholder="e.g. unused, good condition" onChange=${function (v) { fS[1](Object.assign({}, f, { note: v })); }} /></${UI.Field}>
      </div>
      <${UI.Card} title=${'What ' + who + ' holds'} sub="Only what this store issued to them, less what they already brought back" flush=${true}>
        <div className="tw"><table className="bq"><thead><tr><th style=${{ width: '110px' }}>Item code</th><th>Item</th><th style=${{ width: '60px' }}>Unit</th><th className="r" style=${{ width: '100px' }}>Issued</th><th className="r" style=${{ width: '110px' }}>Brought back</th><th className="r" style=${{ width: '100px' }}>Holds now</th><th className="r" style=${{ width: '130px' }}>Taking back now</th></tr></thead>
          <tbody>${items.map(function (it) { var v = qS[0][it] || '', bad = Number(v) > hold[it] + 0.0005; return html`<tr key=${it} style=${Number(v) > 0 ? { background: 'var(--brand-soft)' } : null}><td><span className="code">${it}</span></td><td>${ERP.iname(it)}</td><td>${ERP.ITEMS[it].unit}</td><td className="r mono">${num(pi[it].iss)}</td><td className="r mono">${pi[it].ret ? num(pi[it].ret) : '—'}</td><td className="r mono"><b>${num(hold[it])}</b></td>
            <td><input className="inp num" placeholder="0" inputMode="decimal" aria-label=${'Taking back now of ' + ERP.iname(it)} style=${bad ? { borderColor: 'var(--red)' } : null} value=${v} onChange=${function (e) { var n = Object.assign({}, qS[0]); n[it] = wrap()(e); qS[1](n); }} />${bad ? html`<small className="bad-t">more than they hold</small>` : null}</td></tr>`; })}</tbody></table></div>
      </${UI.Card}>
      <div className="card pad" style=${{ display: 'flex', gap: '18px', alignItems: 'center', flexWrap: 'wrap' }}>
        <span className="muted" style=${{ flex: 1, minWidth: '220px', fontSize: '12.5px' }}>${over.length ? 'Nobody can bring back more than they hold.' : typed.length ? 'It goes back into the site stock.' : 'Count what came back and type it.'}</span>
        <${UI.Btn} onClick=${function () { var q = {}; items.forEach(function (it) { q[it] = String(hold[it]); }); qS[1](q); }}>Fill in: everything</${UI.Btn}><${UI.Btn} kind="pri" icon="undo" disabled=${!typed.length || over.length > 0} onClick=${save}>Take back</${UI.Btn}></div>
    </${R.Fragment}>`;
  };

  SCR.People = function (p0) {
    var ctx = UI.use(), S = ctx.S, sc = ctx.sc.filter(function (p) { return S.boqs[p].status === 'approved' || (S.issues || []).some(function (d) { return d.project === p; }); });
    var sS = useState(p0.project && sc.indexOf(p0.project) >= 0 ? p0.project : sc[0]), oS = useState(p0.person || null), slipS = useState(null), fS = useState('hold');
    if (!sc.length) return html`<${UI.Card}><${UI.Empty} title="No site store to show">Material is issued from a site store once the site is receiving deliveries.</${UI.Empty}></${UI.Card}>`;
    var p = sS[0], x = S.projects[p], ppl = ERP.people(S, p), docs = (S.issues || []).filter(function (d) { return d.project === p; }).slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : a.id < b.id ? 1 : -1; });
    var keeper = ctx.role === 'KEEPER' && x.keeper === ctx.uid, holding = ppl.filter(function (r) { return r.items > 0; });
    var month = ERP.TODAY.slice(0, 7), shown = fS[0] === 'hold' ? holding : ppl;
    var who = oS[0], pi = who ? personItems(S, p, who) : {}, mine = who ? docs.filter(function (d) { return d.person === who; }) : [];
    return html`<${R.Fragment}>
      ${sc.length > 1 ? html`<${UI.Chips} items=${sc.map(function (q) { return { label: S.projects[q].name, on: q === p, go: function () { sS[1](q); oS[1](null); } }; })} />` : null}
      <${UI.Tiles} items=${[{ label: 'People holding material', value: holding.length, sub: 'of ' + ppl.length + ' ever issued to' }, { label: 'Issue slips this month', value: docs.filter(function (d) { return d.kind === 'issue' && d.date.slice(0, 7) === month; }).length }, { label: 'Take-backs this month', value: docs.filter(function (d) { return d.kind === 'return' && d.date.slice(0, 7) === month; }).length }, { label: 'Store keeper', value: x.keeper ? ERP.uname(S, x.keeper) : '—', sub: x.name + ' site store' }]} />
      <${UI.Card} title="People" sub="Everyone this site store has issued material to. Click a person for everything they took and brought back." flush=${true}
          act=${html`<${UI.Chips} items=${[{ label: 'Holding material', n: holding.length, on: fS[0] === 'hold', go: function () { fS[1]('hold'); } }, { label: 'Everyone', n: ppl.length, on: fS[0] === 'all', go: function () { fS[1]('all'); } }]} />`}>
        <${UI.Table} cols=${[{ k: 'w', label: 'Person' }, { k: 'h', label: 'Holds now', kind: 'tag' }, { k: 'i', label: 'Issue slips', al: 'r' }, { k: 'r', label: 'Take-backs', al: 'r' }, { k: 'l', label: 'Last movement' }]}
          rows=${shown.map(function (r) { var mineD = docs.filter(function (d) { return d.person === r.person; }); return { w: r.person, h: r.items ? [r.items + (r.items === 1 ? ' item' : ' items'), 'attention'] : ['Nothing', 'neutral'], i: mineD.filter(function (d) { return d.kind === 'issue'; }).length, r: mineD.filter(function (d) { return d.kind === 'return'; }).length || '—', l: r.last ? ERP.d(r.last) : '—', _p: r.person, _key: r.person }; })}
          onRow=${function (r) { oS[1](r._p); }} empty="Nobody holds material from this store." minw=${640} />
      </${UI.Card}>
      <${UI.Card} title="Every slip" sub="Each issue and take-back, newest first. Nothing here can be changed." flush=${true}>
        <${UI.Table} cols=${[{ k: 'd', label: 'Date' }, { k: 'id', label: 'Slip', kind: 'code' }, { k: 'k', label: 'What', kind: 'tag' }, { k: 'w', label: 'Person' }, { k: 'what', label: 'Items' }, { k: 'by', label: 'Store keeper' }, { k: 'n', label: 'For / note' }]}
          rows=${docs.map(function (d) { return { d: ERP.d(d.date), id: d.id, k: KIND[d.kind], w: d.person, what: slipWhat(d), by: ERP.uname(S, d.by), n: d.note || '—', _id: d.id, _key: d.id }; })} onRow=${function (r) { slipS[1](r._id); }} empty="Nothing has been issued from this store yet." minw=${900} />
      </${UI.Card}>
      ${who && !slipS[0] ? html`<${UI.Modal} wide=${true} title=${who} sub=${x.name + ' site store · ' + mine.length + (mine.length === 1 ? ' slip' : ' slips')} onClose=${function () { oS[1](null); }}
          foot=${html`${keeper && Object.keys(pi).some(function (it) { return pi[it].iss - pi[it].ret > 0.0005; }) ? html`<${UI.Btn} icon="undo" onClick=${function () { ctx.nav('takeback', { person: who }); }}>Take back from ${who}</${UI.Btn}>` : null}<span className="sp"></span><${UI.Btn} onClick=${function () { oS[1](null); }}>Close</${UI.Btn}>`}>
        <span className="lbl">What they hold now</span>
        <${UI.Table} tools=${false} cols=${[{ k: 'c', label: 'Item code', kind: 'code' }, { k: 'i', label: 'Item' }, { k: 'u', label: 'Unit' }, { k: 'is', label: 'Issued', al: 'r' }, { k: 'rt', label: 'Brought back', al: 'r' }, { k: 'h', label: 'Holds now', al: 'r' }]}
          rows=${Object.keys(pi).sort(function (a, b) { return (pi[b].iss - pi[b].ret) - (pi[a].iss - pi[a].ret); }).map(function (it) { var h = pi[it].iss - pi[it].ret; return { c: it, i: ERP.iname(it), u: ERP.ITEMS[it].unit, is: num(pi[it].iss), rt: pi[it].ret ? num(pi[it].ret) : '—', h: h > 0.0005 ? num(h) : '—', hTone: h > 0.0005 ? 'warn' : '', _key: it }; })} />
        <span className="lbl" style=${{ marginTop: '16px' }}>History</span>
        <${UI.Table} tools=${false} cols=${[{ k: 'd', label: 'Date' }, { k: 'id', label: 'Slip', kind: 'code' }, { k: 'k', label: 'What', kind: 'tag' }, { k: 'what', label: 'Items' }, { k: 'by', label: 'Store keeper' }]}
          rows=${mine.map(function (d) { return { d: ERP.d(d.date), id: d.id, k: KIND[d.kind], what: slipWhat(d), by: ERP.uname(S, d.by), _id: d.id, _key: d.id }; })} onRow=${function (r) { slipS[1](r._id); }} />
      </${UI.Modal}>` : null}
      ${slipS[0] ? html`<${SlipModal} S=${S} id=${slipS[0]} onClose=${function () { slipS[1](null); }} />` : null}
    </${R.Fragment}>`;
  };

  /* ================================================================ home for the site team, the project manager and the store keeper
     The first thing on it is the thing they came to do. Then what is coming to the site beside what has gone
     wrong, and the PRNs underneath. Nothing to customize. */
  var ageOf = function (x) { return x.late ? x.late + (x.late === 1 ? ' day late' : ' days late') : x.kind === 'DC' ? (ERP.days(x.date, ERP.TODAY) ? 'sent ' + ERP.dW(ERP.days(x.date, ERP.TODAY)) + ' ago' : 'sent today') : 'due ' + ERP.d(x.date); };
  var itemsText = function (ls) { return ls.slice(0, 2).map(function (l) { return ERP.q(l.qty, l.item) + ' ' + ERP.iname(l.item); }).join(', ') + (ls.length > 2 ? ' + ' + (ls.length - 2) + ' more' : ''); };
  SCR.SiteHome = function () {
    var ctx = UI.use(), S = ctx.S, sc = ctx.sc, role = ctx.role, keeper = role === 'KEEPER', inSc = function (p) { return sc.indexOf(p) >= 0; };
    var inc = ERP.siteIncoming(S, sc), toRcv = inc.filter(function (x) { return x.ok; });
    var drafts = keeper ? [] : S.prns.filter(function (r) { return r.status === 'draft' && r.by === ctx.uid && inSc(r.project); });
    var back = keeper ? [] : S.prns.filter(function (r) { return r.status === 'returned' && inSc(r.project); });
    var open = keeper ? [] : S.prns.filter(function (r) { return inSc(r.project) && (r.status === 'pending' || (r.status === 'approved' && ERP.prnState(S, r).key !== 'site')); }).sort(function (a, b) { return a.need < b.need ? -1 : 1; });
    var iss = ERP.myIssues(S, ctx.uid).filter(function (i) { return !i.project || inSc(i.project); });
    var mine = role === 'PM' ? ERP.mine(S, ctx.uid) : [];
    var slips = keeper ? (S.issues || []).filter(function (d) { return inSc(d.project); }).slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : a.id < b.id ? 1 : -1; }).slice(0, 8) : [];
    var act = function (o) { return html`<button key=${o.t} type="button" className=${'hact' + (o.pri ? ' pri' : '')} onClick=${o.go}><span className="ic"><${UI.Icon} name=${o.icon} size=${20} /></span><span><b>${o.t}</b><small>${o.s}</small></span>${o.n != null ? html`<span className=${'n' + (o.n ? '' : ' z')}>${o.n}</span>` : null}</button>`; };
    var acts = keeper ? [{ t: 'Issue to a worker', s: 'Material out of the store, against a name', icon: 'send', pri: true, go: function () { ctx.nav('issue'); } }, { t: 'Take back', s: 'What a worker brings back', icon: 'undo', go: function () { ctx.nav('takeback'); } }, { t: 'Receive deliveries', s: 'Challans and direct POs', icon: 'down', n: toRcv.length, go: function () { ctx.nav('receive'); } }, { t: 'Store', s: 'What is in stock now', icon: 'cube', go: function () { ctx.nav('sstock'); } }]
      : [{ t: 'Raise a PRN', s: 'Ask for material against the BOQ', icon: 'plus', pri: true, go: function () { ctx.nav('prnForm', {}); } }, { t: 'Receive deliveries', s: 'Challans and direct POs', icon: 'down', n: toRcv.length, go: function () { ctx.nav('receive'); } }]
        .concat(role === 'PM' ? [{ t: 'Approvals', s: 'PRNs from your site team', icon: 'inbox', n: mine.length, go: function () { ctx.nav('approvals'); } }] : [{ t: 'PRNs', s: 'Still to receive', icon: 'clip', n: open.length, go: function () { ctx.nav('prns'); } }]);
    var need = function (k, tone, title, sub, age, btn) { return html`<div key=${k} className="need"><i className=${tone}></i><span className="t"><b>${title}</b><span>${sub}</span></span><span className="a">${age ? html`<span className=${'age ' + (tone === 'r' ? 'r' : '')}>${age}</span>` : null}${btn}</span></div>`; };
    return html`<${R.Fragment}>
      <div className="home-acts">${acts.map(act)}</div>
      ${drafts.length || back.length ? html`<div className="card needs"><header className="card-h"><h3>${back.length ? 'Sent back and drafts' : drafts.length === 1 ? 'Your draft PRN' : 'Your draft PRNs'}</h3><span className="sp"></span><p>Finish and send, or delete a draft you do not need</p></header>
        <div className="need-list">${back.map(function (r) { return need(r.id, 'r', r.id + ' was sent back', '“' + (r.returnNote || 'no reason given') + '” — change it and send it again', 'sent back', html`<${UI.Btn} kind="sm pri" onClick=${function () { ctx.nav('prnForm', { id: r.id }); }}>Change it</${UI.Btn}>`); })
          .concat(drafts.map(function (r) { return need(r.id, 'y', r.id + ' · draft', (r.lines.length ? itemsText(r.lines.map(function (l) { return { item: l.item, qty: l.qty }; })) : 'nothing typed yet') + ' · needed by ' + ERP.d(r.need), null, html`<div className="gap" style=${{ flexWrap: 'nowrap' }}><${UI.Btn} kind="sm bad" onClick=${function () { ctx.act(function (N) { ERP.discardPrn(N, ctx.uid, r.id); return r.id + ' deleted.'; }); }}>Delete</${UI.Btn}><${UI.Btn} kind="sm pri" onClick=${function () { ctx.nav('prnForm', { id: r.id }); }}>Continue</${UI.Btn}></div>`); }))}</div></div>` : null}
      ${keeper ? html`<div className="home-2"><div className="card needs"><header className="card-h"><h3>Deliveries coming</h3><span className="sp"></span><${UI.Btn} kind="sm" onClick=${function () { ctx.nav('receive'); }}>All deliveries</${UI.Btn}></header>
          ${inc.length ? html`<div className="need-list">${inc.map(function (x) { return need(x.key, x.late ? 'r' : x.ok ? 'g' : 'n', x.doc + ' · from ' + x.from, itemsText(x.lines) + (x.prns.length ? ' · for ' + x.prns.join(', ') : '') + (sc.length > 1 ? ' · to ' + ERP.pname(S, x.place) : ''), ageOf(x),
            x.ok ? html`<${UI.Btn} kind="sm pri" onClick=${function () { ctx.nav('receive', { open: x.key }); }}>Receive</${UI.Btn}>` : html`<small className="muted">order not approved yet</small>`); })}</div>` : html`<div className="empty" style=${{ textAlign: 'left' }}>Nothing is on its way to your site.</div>`}</div><div className="card needs"><header className="card-h"><h3>Recent slips</h3><span className="sp"></span><${UI.Btn} kind="sm" onClick=${function () { ctx.nav('report', { id: 'person' }); }}>Person audit</${UI.Btn}></header>
            ${slips.length ? html`<div className="need-list">${slips.map(function (d) { return need(d.id, d.kind === 'issue' ? 'n' : 'g', (d.kind === 'issue' ? 'Issued to ' : 'Taken back from ') + d.person, d.id + ' · ' + itemsText(d.lines), ERP.d(d.date), null); })}</div>` : html`<div className="empty" style=${{ textAlign: 'left' }}>Nothing issued yet.</div>`}</div></div>` : html`<div className="card needs"><header className="card-h"><h3>Deliveries coming</h3><span className="sp"></span><${UI.Btn} kind="sm" onClick=${function () { ctx.nav('receive'); }}>All deliveries</${UI.Btn}></header>
          ${inc.length ? html`<div className="need-list">${inc.map(function (x) { return need(x.key, x.late ? 'r' : x.ok ? 'g' : 'n', x.doc + ' · from ' + x.from, itemsText(x.lines) + (x.prns.length ? ' · for ' + x.prns.join(', ') : '') + (sc.length > 1 ? ' · to ' + ERP.pname(S, x.place) : ''), ageOf(x),
            x.ok ? html`<${UI.Btn} kind="sm pri" onClick=${function () { ctx.nav('receive', { open: x.key }); }}>Receive</${UI.Btn}>` : html`<small className="muted">order not approved yet</small>`); })}</div>` : html`<div className="empty" style=${{ textAlign: 'left' }}>Nothing is on its way to your site.</div>`}</div>`}
      ${keeper ? null : html`<${UI.Card} title="PRNs still to receive" sub="Soonest needed first" flush=${true} act=${html`<${UI.Btn} kind="sm" onClick=${function () { ctx.nav('prns'); }}>All PRNs</${UI.Btn}>`}>
        <${UI.Table} tools=${false} maxh=${380} cols=${[{ k: 'id', label: 'PRN', kind: 'code', sub: 'raised' }].concat(sc.length > 1 ? [{ k: 'proj', label: 'Site' }] : []).concat([{ k: 'st', label: 'Status', kind: 'tag' }, { k: 'pct', label: 'Received', kind: 'bar' }, { k: 'pend', label: 'Still to come' }, { k: 'need', label: 'Needed by' }])}
          rows=${open.map(function (r) { var st = ERP.prnState(S, r); return { id: r.id, raised: 'raised ' + ERP.d(r.raised), proj: ERP.pname(S, r.project), st: prnTag(S, r), pct: r.status === 'approved' ? [st.pct, st.pct + '%'] : '—', pend: r.status === 'approved' ? pendText(r) : 'waiting for approval', need: ERP.d(r.need) + (st.late ? ' · late' : ''), needTone: st.late ? 'bad' : '', _go: ['prn', { id: r.id }], _key: r.id }; })} nav=${ctx.nav} empty="Every PRN has been received in full." minw=${760} />
      </${UI.Card}>`}
    </${R.Fragment}>`;
  };

  /* ================================================================ choosing the site, and the PM's progress view */
  SCR.Choose = function (p) {
    var ctx = UI.use(), S = ctx.S, keeper = p.roleKey === 'KEEPER';
    return html`<div className="cards">${p.list.map(function (id) {
      var x = S.projects[id], b = S.boqs[id], open = S.prns.filter(function (r) { return r.project === id && ['pending', 'approved'].indexOf(r.status) >= 0 && ERP.prnState(S, r).key !== 'site'; }).length;
      var rcv = S.challans.filter(function (d) { return d.status !== 'done' && d.to === id; }).length, stock = Object.keys(S.siteStock[id] || {}).filter(function (it) { return ERP.siteHand(S, id, it) > 0.0005; }).length, held = ERP.people(S, id).filter(function (r) { return r.items > 0; }).length;
      var role = x.pm === ctx.uid ? 'Project manager' : x.keeper === ctx.uid ? 'Store keeper' : x.head === ctx.uid ? 'Site head' : 'Site team';
      return html`<button key=${id} type="button" className="dcard" onClick=${function () { p.pick(id); }}>
        <span className="h"><b>${keeper ? x.name + ' site store' : x.name}</b><${UI.Tag} tone=${b.status === 'approved' ? 'done' : 'neutral'}>${b.status === 'approved' ? 'BOQ locked' : 'BOQ not approved'}</${UI.Tag}></span>
        <small className="muted">${S.clients[x.client].name + ' · ' + S.branches[x.branch].name + ' · you are ' + role.toLowerCase()}</small>
        ${keeper ? null : html`<span className="l"><span>Open PRNs</span><span>${open}</span></span>`}
        <span className="l"><span>Deliveries to receive</span><span className=${rcv ? 'warn-t' : ''}>${rcv}</span></span>
        <span className="l"><span>Items in the site store</span><span>${stock}</span></span>
        <span className="l"><span>People holding material</span><span>${held}</span></span>
      </button>`; })}</div>`;
  };

  var stageCell = function (a, b) { var n = b > 0 ? Math.round(a / b * 100) : 0; return { n: n, txt: b > 0 ? n + '%' : '—' }; };
  SCR.Progress = function (p0) {
    var ctx = UI.use(), S = ctx.S, sc = ctx.sc.filter(function (p) { return S.boqs[p].status === 'approved'; });
    var sS = useState(p0.project && sc.indexOf(p0.project) >= 0 ? p0.project : sc[0]), dS = useState(null), qS = useState('');
    if (!sc.length) return html`<${UI.Card}><${UI.Empty} title="Nothing to show yet">Progress starts once the site's BOQ is approved and locked.</${UI.Empty}></${UI.Card}>`;
    var p = sS[0], fl = SCR.siteFlow(S, p), pj = fl.pj;
    var ST = [['ind', 'Indented', 'of the estimate', 'var(--c2)'], ['rx', 'Received at site', 'of indented', 'var(--c3)'], ['cons', 'Consumed', 'of received', 'var(--c4)'], ['billed', 'Billed', 'of indented', 'var(--brand)']];
    var base = { ind: 'est', rx: 'ind', cons: 'rx', billed: 'ind' };
    var tot = function (k) { return stageCell(fl[k], fl[base[k]]); };
    var words = qS[0].trim().toLowerCase().split(/\s+/).filter(Boolean);
    var rows = fl.rows.filter(function (r) { var h = (r.ln + ' ' + r.desc).toLowerCase(); return words.every(function (w) { return h.indexOf(w) >= 0; }); });
    var d = dS[0], line = d ? pj.lines.filter(function (l) { return l.ln === d.ln; })[0] : null, it = line && line.item;
    var detail = function () {
      if (d.k === 'ind') { var out = []; S.prns.forEach(function (r) { if (r.project !== p || r.replace || ['draft'].indexOf(r.status) >= 0) return; ERP.prnAsk(S, r).filter(function (a) { return a.ln === d.ln; }).forEach(function (a, i) { out.push({ id: r.id, d: ERP.d(r.raised), it: ERP.iname(a.item), q: ERP.q(a.qty, a.item), st: SCR.prnApproval(S, r), by: ERP.uname(S, r.by), _go: ['prn', { id: r.id }], _key: r.id + i }); }); });
        return html`<${UI.Table} tools=${false} cols=${[{ k: 'id', label: 'PRN', kind: 'code', sub: 'd' }, { k: 'it', label: 'Item' }, { k: 'q', label: 'Asked for', al: 'r' }, { k: 'by', label: 'Raised by' }, { k: 'st', label: 'Approval', kind: 'tag' }]} rows=${out} nav=${function (k, q) { dS[1](null); ctx.nav(k, q); }} empty="No PRN has asked for this line yet." />`; }
      if (d.k === 'rx') { var mv = S.moves.filter(function (m) { return m.place === p && m.item === it && m.dir === 'in'; }).slice().reverse();
        return html`<${UI.Table} tools=${false} cols=${[{ k: 'd', label: 'Received on' }, { k: 'doc', label: 'Document', kind: 'code' }, { k: 'n', label: 'From' }, { k: 'q', label: 'Qty', al: 'r' }].concat(mv.some(function (m) { return m.by; }) ? [{ k: 'by', label: 'Received by' }] : [])} rows=${mv.map(function (m, i) { return { d: ERP.d(m.date), doc: m.doc, n: m.note || '—', q: ERP.q(m.qty, it), by: m.by ? ERP.uname(S, m.by) : '—', _key: i }; })} empty="Nothing of this has been received at the site yet." />`; }
      if (d.k === 'cons') { var ds = (S.issues || []).filter(function (x) { return x.project === p && x.lines.some(function (l) { return l.item === it; }); }).slice().reverse();
        return html`<${UI.Table} tools=${false} cols=${[{ k: 'd', label: 'Date' }, { k: 'id', label: 'Slip', kind: 'code' }, { k: 'k', label: 'What', kind: 'tag' }, { k: 'w', label: 'Person' }, { k: 'q', label: 'Qty', al: 'r' }, { k: 'by', label: 'Store keeper' }]} rows=${ds.map(function (x) { var l = x.lines.filter(function (l) { return l.item === it; })[0]; return { d: ERP.d(x.date), id: x.id, k: KIND[x.kind], w: x.person, q: (x.kind === 'return' ? '−' : '') + ERP.q(l.qty, it), by: ERP.uname(S, x.by), _key: x.id }; })} empty="Nothing of this has been issued from the site store yet." />`; }
      var bs = S.bills.filter(function (b) { return b.project === p && b.lines.some(function (l) { return l.item === it; }); });
      return html`<${UI.Table} tools=${false} cols=${[{ k: 'id', label: 'RA bill', kind: 'code' }, { k: 'd', label: 'Date' }, { k: 'q', label: 'Billed on it', al: 'r' }, { k: 'st', label: 'Status', kind: 'tag' }]} rows=${bs.map(function (b) { var l = b.lines.filter(function (l) { return l.item === it; })[0]; return { id: b.id, d: b.date ? ERP.d(b.date) : '—', q: ERP.q(l.qty, it), st: b.status === 'raised' ? ['Raised', 'done'] : b.status === 'pending' ? ['With approval · not counted yet', 'attention'] : ['Draft · not counted yet', 'neutral'], _key: b.id }; })} empty="This line has not been billed yet." />`;
    };
    var dl = d ? ST.filter(function (s) { return s[0] === d.k; })[0] : null, dr = d ? fl.rows.filter(function (r) { return r.ln === d.ln; })[0] : null;
    return html`<${R.Fragment}>
      ${sc.length > 1 ? html`<${UI.Chips} items=${sc.map(function (q) { return { label: S.projects[q].name, on: q === p, go: function () { sS[1](q); } }; })} />` : null}
      <div className="flow" role="list" aria-label="Progress" style=${{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>${ST.map(function (s) { var c = tot(s[0]); return html`<div key=${s[0]} className="fl" role="listitem"><span className="t"><i style=${{ background: s[3] }}></i>${s[1]}</span><span className="p">${c.txt}<small>${s[2]}</small></span><span className="s"></span><span className="bar"><i style=${{ width: Math.min(100, c.n) + '%', background: s[3] }}></i></span></div>`; })}</div>
      <${UI.Card} title="Line by line" sub="Each work order line, in percent. Click a stage on a line for the documents behind it." flush=${true}
          act=${html`<input className="inp" style=${{ width: '220px' }} value=${qS[0]} placeholder="Find a line" aria-label="Find a line" onChange=${function (e) { qS[1](e.target.value); }} />`}>
        <div className="tw"><table className="bq prog" style=${{ minWidth: '900px' }}><thead><tr><th style=${{ width: '58px' }}>Sl no</th><th>Work order line</th>${ST.map(function (s) { return html`<th key=${s[0]} style=${{ width: '150px' }}>${s[1]}<small className="muted" style=${{ display: 'block', fontWeight: 400 }}>${s[2]}</small></th>`; })}</tr></thead>
          <tbody>${rows.map(function (r) { return html`<tr key=${r.ln}><td className="sn"><b>${r.ln}</b></td><td>${r.desc}${r.over ? html`<small className="warn-t">past the estimate</small>` : null}</td>
            ${ST.map(function (s) { var c = stageCell(r[s[0]], r[base[s[0]]]); return html`<td key=${s[0]}><button type="button" className="pcell" aria-label=${s[1] + ' on line ' + r.ln + ': ' + c.txt} onClick=${function () { dS[1]({ ln: r.ln, k: s[0] }); }}><span className="bar"><i style=${{ width: Math.min(100, c.n) + '%', background: s[3] }}></i></span><b>${c.txt}</b></button></td>`; })}</tr>`; })}
            ${!rows.length ? html`<tr><td colSpan="6" className="muted" style=${{ padding: '18px' }}>No line matches.</td></tr>` : null}</tbody></table></div>
      </${UI.Card}>
      ${d ? html`<${UI.Modal} wide=${true} title=${'Line ' + d.ln + ' · ' + dl[1]} sub=${dr.desc + (it ? ' · ' + ERP.iname(it) : '')} onClose=${function () { dS[1](null); }}>
        <${UI.Chips} items=${ST.map(function (s) { return { label: s[1] + ' · ' + stageCell(dr[s[0]], dr[base[s[0]]]).txt, on: s[0] === d.k, go: function () { dS[1]({ ln: d.ln, k: s[0] }); } }; })} />
        ${d.k !== 'ind' ? html`<p className="muted" style=${{ margin: '8px 0 12px', fontSize: '12.5px' }}>Followed through ${ERP.iname(it)}, the line's main item — the same item the percentages use.</p>` : html`<p className="muted" style=${{ margin: '8px 0 12px', fontSize: '12.5px' }}>Every PRN that asked for this line, item by item.</p>`}
        ${detail()}
      </${UI.Modal}>` : null}
    </${R.Fragment}>`;
  };
})(window);
