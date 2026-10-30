/* AJ Power ERP prototype — Planning, on the formats of the live system:
   sites with their full team, the client's work order (supply and installation rates, RA lines),
   the BOQ recipe sheet (items per work-order line, item qty, estimate, make, overrun choice),
   the amendment sheet with its history, clients, stores and the item master. */
(function (G) {
  var R = G.React, ERP = G.ERP, UI = G.UI, html = UI.html, SCR = G.SCR;
  var useState = R.useState;
  var num = function (v) { return String(v).replace(/[^0-9.]/g, ''); };
  /* The site team: pick people from a searchable drop-down rather than ticking every site login, which does
     not scale once there are many employees. Picked people show as removable chips. */
  var TeamPick = function (p) {
    var qS = useState(''), q = qS[0].trim().toLowerCase();
    var left = p.sites.filter(function (u) { return p.value.indexOf(u[0]) < 0 && (!q || u[1].toLowerCase().indexOf(q) >= 0); });
    var name = function (id) { var u = p.sites.filter(function (x) { return x[0] === id; })[0]; return u ? u[1] : id; };
    return html`<div style=${{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div className="gap">${p.value.length ? p.value.map(function (id) { return html`<span key=${id} className="tag info" style=${{ fontSize: '12.5px', padding: '4px 4px 4px 10px', gap: '4px' }}>${name(id)}<button type="button" aria-label=${'Remove ' + name(id)} style=${{ border: 0, background: 'none', color: 'inherit', cursor: 'pointer', padding: '0 6px', fontSize: '15px', lineHeight: 1 }} onClick=${function () { p.onChange(p.value.filter(function (x) { return x !== id; })); }}>×</button></span>`; }) : html`<span className="muted" style=${{ fontSize: '12.5px' }}>Nobody added yet</span>`}</div>
      <div className="gap"><input className="inp" style=${{ flex: '1 1 180px', maxWidth: '240px' }} placeholder="Search by name" aria-label="Search people to add" value=${qS[0]} onChange=${function (e) { qS[1](e.target.value); }} />
        <select className="inp" style=${{ flex: '1 1 200px', maxWidth: '280px' }} aria-label="Add a person to the site team" value="" onChange=${function (e) { if (e.target.value) { p.onChange(p.value.concat([e.target.value])); qS[1](''); } }}>
          <option value="">${left.length ? 'Add a person… (' + left.length + ')' : q ? 'Nobody matches' : 'Everyone is added'}</option>
          ${left.map(function (u) { return html`<option key=${u[0]} value=${u[0]}>${u[1]}</option>`; })}
        </select></div>
    </div>`;
  };
  var users = function (S, roles) { return Object.keys(S.users).filter(function (u) { return roles.indexOf(S.users[u].role) >= 0 && S.users[u].active; }).map(function (u) { return [u, S.users[u].name]; }); };
  var STAGE_TONE = { noWo: 'neutral', noBoq: 'attention', boqDraft: 'attention', returned: 'stopped', boqAppr: 'info', live: 'done', amend: 'stopped' };
  var prepared = function (S, p) { var b = S.boqs[p]; return S.wo[p].filter(function (w) { return (b.off || []).indexOf(w.ln) >= 0 || (ERP.recipe(S, p, w.ln).some(function (c) { return c.item; }) && (!w.qty || Number((b.estLine || {})[w.ln]) > 0)); }).length; };
  var qtyRa = function (q, unit) { return q ? Number(q).toLocaleString('en-IN', { maximumFractionDigits: 3 }) + (unit ? ' ' + unit : '') : 'RA'; };
  SCR.planPrepared = prepared;

  /* ---------------------------------------------------------------- sites */
  SCR.Sites = function () {
    var ctx = UI.use(), S = ctx.S, fS = useState('all');
    var all = ctx.sc.map(function (p) { return { p: p, x: ERP.proj(S, p) }; });
    var n = {}; all.forEach(function (r) { n[r.x.stage] = (n[r.x.stage] || 0) + 1; });
    var chips = [['all', 'All', all.length]].concat(['noWo', 'noBoq', 'boqDraft', 'returned', 'boqAppr', 'live', 'amend'].filter(function (k) { return n[k]; }).map(function (k) { return [k, ERP.STAGE[k], n[k]]; }));
    var list = all.filter(function (r) { return fS[0] === 'all' || r.x.stage === fS[0]; });
    return html`<${R.Fragment}>
      ${ctx.role === 'PLAN' ? html`<div><${UI.Btn} kind="pri" icon="plus" onClick=${function () { ctx.nav('newProject'); }}>New site</${UI.Btn}></div>` : null}
      <${UI.Chips} items=${chips.map(function (c) { return { label: c[1], n: c[2], on: fS[0] === c[0], go: function () { fS[1](c[0]); } }; })} />
      <${UI.Card} flush=${true} foot="Every project: its client, its team, and the work order it runs on. Click one for its work order, BOQ, amendments and team.">
        <${UI.Table} cols=${[{ k: 'n', label: 'Site', sub: 'c' }, { k: 'st', label: 'Stage', kind: 'tag' }, { k: 'prep', label: 'BOQ lines ready', kind: 'bar' }, { k: 'gm', label: 'GM', sub: 'pm' }, { k: 'team', label: 'At site' }, { k: 'when', label: 'Start → finish' }]}
          rows=${list.map(function (r) { var pr = S.projects[r.p], wl = S.wo[r.p].length, pp = prepared(S, r.p); return { n: pr.name, c: S.clients[pr.client].name + ' · ' + S.branches[pr.branch].name, st: [ERP.STAGE[r.x.stage], STAGE_TONE[r.x.stage]], prep: wl ? [ERP.pct(pp, wl), pp + ' of ' + wl + ' lines'] : [0, 'no work order yet'], gm: ERP.uname(S, pr.gm), pm: pr.pm ? 'PM ' + ERP.uname(S, pr.pm) : 'no PM', team: [pr.head ? 'engineer ' + ERP.uname(S, pr.head) : null, pr.keeper ? 'keeper ' + ERP.uname(S, pr.keeper) : null].filter(Boolean).join(' · ') || 'nobody named yet', teamTone: pr.head || pr.keeper ? '' : 'warn', when: ERP.d(pr.start) + ' → ' + (pr.finish ? ERP.d(pr.finish) : '—'), _go: ['site', { id: r.p }], _key: r.p }; })} nav=${ctx.nav} filters=${[]} empty="No site in this state." minw=${880} />
      </${UI.Card}>
    </${R.Fragment}>`;
  };

  /* ---------------------------------------------------------------- work order lines editor
     Lines can be typed, or brought in from Excel: download the template (Unit is a drop-down in it), fill it,
     upload it. If lines are already here, the upload asks whether to replace them or add after them. */
  var WoLines = function (p) {
    var ctx = UI.use(), lines = p.lines, set = p.set, money = p.money, fileRef = R.useRef(null), askS = useState(null), busyS = useState(false);
    var upd = function (i, k, v) { var a = lines.slice(); a[i] = Object.assign({}, a[i]); a[i][k] = v; set(a); };
    var supT = ERP.sum(lines, function (l) { return (Number(l.qty) || 0) * (Number(l.srate) || 0); }), insT = ERP.sum(lines, function (l) { return (Number(l.qty) || 0) * (Number(l.irate) || 0); }), total = supT + insT;
    var note = function (r) { return (r.blankQty ? ' ' + r.blankQty + (r.blankQty === 1 ? ' line has' : ' lines have') + ' no quantity and will be RA (rate only) — check them.' : '') + (r.skipped ? ' ' + r.skipped + ' total or blank rows skipped.' : '') + (r.oddUnits.length ? ' Check the unit on: ' + r.oddUnits.join(', ') + '.' : ''); };
    var take = function (r, mode) { set(mode === 'append' ? lines.concat(r.lines) : r.lines); askS[1](null); ctx.toast((mode === 'append' ? r.lines.length + ' lines added after the ' + lines.length + ' already here.' : r.lines.length + ' lines taken from the file.') + note(r)); };
    var upload = async function (e) {
      var f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
      busyS[1](true);
      try { var r = XL.parseWorkOrder(await XL.readFile(f)); r.file = f.name; if (lines.some(function (l) { return (l.desc || '').trim(); })) askS[1](r); else take(r, 'replace'); }
      catch (err) { ctx.toast(err.message || 'That file could not be read', 'bad'); }
      busyS[1](false);
    };
    var download = async function () {
      try { var r = await XL.save('Work order template' + (p.site ? ' - ' + p.site : '') + '.xlsx', XL.workOrderTemplate(p.site, lines.filter(function (l) { return (l.desc || '').trim(); }))); if (r === 'saved') ctx.toast('Template downloaded' + (lines.length ? ' with the ' + lines.length + ' lines already here' : '') + '. Fill it in Excel and upload it.'); }
      catch (err) { ctx.toast(err.message, 'bad'); }
    };
    var units = function (u) { return XL.UNITS.indexOf(u) >= 0 || !u ? XL.UNITS : XL.UNITS.concat([u]); };
    var ask = askS[0], filled = lines.filter(function (l) { return (l.desc || '').trim(); }).length;
    return html`<${UI.Card} title="Work order lines" sub=${lines.length ? lines.length + ' lines' + (money ? ' · ' + ERP.money(total) : '') + ' · leave the quantity empty, or type RA in Excel, for a rate-only line' : 'Type the lines, or download the Excel template, fill it and upload it. Once saved the work order is locked.'} flush=${true}
      act=${html`<div className="gap">
        <${UI.Btn} kind="sm" icon="down" onClick=${download}>Download Excel template</${UI.Btn}>
        <${UI.Btn} kind="sm" icon="up" disabled=${busyS[0]} onClick=${function () { fileRef.current && fileRef.current.click(); }}>${busyS[0] ? 'Reading…' : 'Upload filled Excel'}</${UI.Btn}>
        <input ref=${fileRef} type="file" accept=".xlsx,.csv" style=${{ display: 'none' }} aria-label="Upload the filled work order" onChange=${upload} />
        <${UI.Btn} kind="sm" icon="plus" onClick=${function () { set(lines.concat([{ desc: '', unit: 'm', qty: '', srate: '', irate: '' }])); }}>Add a line</${UI.Btn}>
        <${UI.Btn} kind="sm ghost" onClick=${function () { take({ lines: ERP.WO_SAMPLE.map(function (l) { return { desc: l.desc, unit: l.unit, qty: l.qty ? String(l.qty) : '', srate: String(l.srate), irate: String(l.irate) }; }), blankQty: 0, skipped: 0, oddUnits: [] }, 'replace'); }}>Use the sample</${UI.Btn}></div>`}>
      <div className="tw"><table className="bq" style=${{ minWidth: '1060px', tableLayout: 'fixed' }}><thead><tr><th style=${{ width: '58px' }}>Sl no</th><th>Description</th><th style=${{ width: '92px' }}>Unit</th><th className="r" style=${{ width: '92px' }}>Qty</th><th className="r" style=${{ width: '100px', whiteSpace: 'normal' }}>Supply rate</th><th className="r" style=${{ width: '112px', whiteSpace: 'normal' }}>Supply amount</th><th className="r" style=${{ width: '100px', whiteSpace: 'normal' }}>Installation rate</th><th className="r" style=${{ width: '120px', whiteSpace: 'normal' }}>Installation amount</th><th className="r" style=${{ width: '116px', whiteSpace: 'normal' }}>Line total</th><th style=${{ width: '44px' }}></th></tr></thead>
        <tbody>${lines.length ? lines.map(function (l, i) { var q = Number(l.qty) || 0, sa = q * (Number(l.srate) || 0), ia = q * (Number(l.irate) || 0), amt = sa + ia; return html`<tr key=${i}>
          <td className="sn"><b>${i + 1}</b></td>
          <td><input className="inp" value=${l.desc} aria-label=${'Description, line ' + (i + 1)} onChange=${function (e) { upd(i, 'desc', e.target.value); }} /></td>
          <td><select className="inp" value=${l.unit} aria-label=${'Unit, line ' + (i + 1)} onChange=${function (e) { upd(i, 'unit', e.target.value); }}>${units(l.unit).map(function (u) { return html`<option key=${u} value=${u}>${u}</option>`; })}</select></td>
          <td><input className="inp num" value=${l.qty} placeholder="RA" inputMode="decimal" aria-label=${'Quantity, line ' + (i + 1)} onChange=${function (e) { upd(i, 'qty', num(e.target.value)); }} /></td>
          <td><input className="inp num" value=${l.srate} inputMode="decimal" aria-label=${'Supply rate, line ' + (i + 1)} onChange=${function (e) { upd(i, 'srate', num(e.target.value)); }} /></td>
          <td className="r mono calc">${l.qty ? ERP.inr(sa) : 'RA'}</td>
          <td><input className="inp num" value=${l.irate} inputMode="decimal" aria-label=${'Installation rate, line ' + (i + 1)} onChange=${function (e) { upd(i, 'irate', num(e.target.value)); }} /></td>
          <td className="r mono calc">${l.qty ? ERP.inr(ia) : 'RA'}</td>
          <td className="r mono"><b>${l.qty ? ERP.inr(amt) : 'RA'}</b></td>
          <td><button type="button" className="btn sm ghost" aria-label=${'Remove line ' + (i + 1)} title="Remove line" onClick=${function () { set(lines.filter(function (_, j) { return j !== i; })); }}><${UI.Icon} name="x" size=${14} /></button></td>
        </tr>`; }).concat(money ? [html`<tr key="tot" className="tot-row"><td></td><td><b>Total</b><small>${lines.length + (lines.length === 1 ? ' line' : ' lines') + ' · RA lines carry no amount'}</small></td><td></td><td></td><td></td><td className="r mono"><b>${ERP.inr(supT)}</b></td><td></td><td className="r mono"><b>${ERP.inr(insT)}</b></td><td className="r mono"><b>${ERP.inr(supT + insT)}</b></td><td></td></tr>`] : []) : html`<tr><td colSpan="10" className="t-empty">No lines yet. Download the template, fill it in Excel and upload it — or add lines here.</td></tr>`}</tbody></table></div>
      ${ask ? html`<${UI.Modal} title="Replace or add to the lines here?" sub=${ask.file} onClose=${function () { askS[1](null); }}
          foot=${html`<${UI.Btn} onClick=${function () { askS[1](null); }}>Cancel</${UI.Btn}><span className="sp"></span><${UI.Btn} onClick=${function () { take(ask, 'append'); }}>${'Add ' + ask.lines.length + ' after them'}</${UI.Btn}><${UI.Btn} kind="pri" onClick=${function () { take(ask, 'replace'); }}>${'Replace all ' + filled}</${UI.Btn}>`}>
        <p style=${{ margin: 0 }}>${'This work order already has ' + filled + (filled === 1 ? ' line' : ' lines') + '. The file has ' + ask.lines.length + '.'}</p>
        <ul style=${{ margin: 0, paddingLeft: '18px' }}><li><b>Replace</b> — throw away the ${filled} here and keep only the file’s lines.</li><li><b>Add after them</b> — keep what is here and put the file’s lines at the end, numbered on from ${filled + 1}.</li></ul>
      </${UI.Modal}>` : null}
    </${UI.Card}>`;
  };
  var StepHead = function (p) {
    return html`<div className="steps" style=${{ maxWidth: '640px' }}>${[['Site details', 'Who runs it, client, dates'], ['Work order', 'The client’s lines — now or later']].map(function (s, i) { var n = i + 1; return html`<div key=${n} className=${'step ' + (n < p.at ? 'done' : n === p.at ? 'now' : '')}><b>${'Step ' + n + ' · ' + s[0]}</b><small>${s[1]}</small></div>`; })}</div>`;
  };

  /* ---------------------------------------------------------------- new site */
  SCR.NewProject = function () {
    var ctx = UI.use(), S = ctx.S, br0 = ctx.branch && ctx.branch !== 'ALL' ? ctx.branch : 'HYD';
    var fS = useState({ branch: br0, name: '', client: '', clientWo: '', head: '', pm: '', keeper: '', gm: '', team: [], location: '', billAddr: '', start: ERP.addDays(ERP.TODAY, 20), finish: ERP.addDays(ERP.TODAY, 270), lines: [] }), f = fS[0], set = function (o) { fS[1](Object.assign({}, f, o)); };
    var cS = useState(null), c = cS[0];
    var clients = Object.keys(S.clients).filter(function (k) { return S.clients[k].branch === f.branch; });
    var dup = f.name.trim() && Object.keys(S.projects).filter(function (k) { return S.projects[k].name.toLowerCase() === f.name.trim().toLowerCase(); })[0];
    var endBad = f.finish && f.start && f.finish < f.start, sites = users(S, ['SITE']), keepers = users(S, ['KEEPER']);
    var create = function (next) { ctx.act(function (N) { var id = ERP.newProject(N, ctx.uid, Object.assign({}, f, { lines: [] })); ctx.later(function () { ctx.nav(next ? 'woForm' : 'site', next ? { project: id } : { id: id }); }); return N.projects[id].name + ' created.' + (next ? ' Step 2: the work order.' : ' Add the work order whenever it comes — from the site page.'); }); };
    return html`<${R.Fragment}>
      <${StepHead} at=${1} />
      <div className="half" style=${{ gridTemplateColumns: 'minmax(0, 2fr) minmax(260px, 1fr)' }}>
        <${UI.Card} title="The site"><div className="form">
          <${UI.Field} label="Branch" hint="The commercial and tax entity"><${UI.Sel} value=${f.branch} onChange=${function (v) { set({ branch: v, client: '' }); }} options=${Object.keys(S.branches).map(function (k) { return [k, S.branches[k].name]; })} /></${UI.Field}>
          <${UI.Field} label="Site name" hint=${dup ? 'A site with this name already exists' : ''}><${UI.Inp} value=${f.name} onChange=${function (v) { set({ name: v }); }} placeholder="e.g. Nanakramguda block C" /></${UI.Field}>
          <label className="field"><span>Client</span><span className="gap" style=${{ flexWrap: 'nowrap' }}><${UI.Sel} label="Client" blank=${clients.length ? 'Choose the client' : 'No client in this branch yet'} value=${f.client} onChange=${function (v) { set({ client: v }); }} options=${clients.map(function (k) { return [k, S.clients[k].name]; })} /><${UI.Btn} kind="sm" icon="plus" title="Add a client" onClick=${function () { cS[1]({ name: '', branch: f.branch, gstin: '', contact: '', phone: '', address: '' }); }}>New</${UI.Btn}></span><small>One client belongs to one branch</small></label>
          <${UI.Field} label="Client work order no."><${UI.Inp} value=${f.clientWo} onChange=${function (v) { set({ clientWo: v }); }} placeholder="their number" /></${UI.Field}>
          <${UI.Field} label="Project engineer" hint="Runs the site day to day. Site logins only."><${UI.Sel} blank="Not yet" value=${f.head} onChange=${function (v) { set({ head: v }); }} options=${sites} /></${UI.Field}>
          <${UI.Field} label="Project manager" hint="Approves PRNs raised by the site team, alone"><${UI.Sel} blank="No PM" value=${f.pm} onChange=${function (v) { set({ pm: v }); }} options=${users(S, ['PM'])} /></${UI.Field}>
          <${UI.Field} label="Site store keeper" hint="A store keeper login: receives at the site, issues to workers and takes back"><${UI.Sel} blank="Not yet" value=${f.keeper} onChange=${function (v) { set({ keeper: v }); }} options=${keepers} /></${UI.Field}>
          <${UI.Field} label="General manager" hint="Signs level 1 on this site's BOQ, orders and bills"><${UI.Sel} blank="Choose the GM" value=${f.gm} onChange=${function (v) { set({ gm: v }); }} options=${users(S, ['GM', 'MGMT'])} /></${UI.Field}>
          <${UI.Field} label="Site location"><${UI.Inp} value=${f.location} onChange=${function (v) { set({ location: v }); }} /></${UI.Field}>
          <${UI.Field} label="Billing address"><${UI.Inp} value=${f.billAddr} onChange=${function (v) { set({ billAddr: v }); }} /></${UI.Field}>
          <${UI.Field} label="Project start"><${UI.Inp} type="date" value=${f.start} onChange=${function (v) { set({ start: v }); }} /></${UI.Field}>
          <${UI.Field} label="Target completion" hint=${endBad ? 'Completion cannot be before the start date' : ''}><${UI.Inp} type="date" value=${f.finish} onChange=${function (v) { set({ finish: v }); }} /></${UI.Field}>
        </div>
        <div style=${{ marginTop: '14px' }}><span className="lbl">Site team</span><small className="muted" style=${{ display: 'block', margin: '4px 0 8px' }}>They can raise PRNs and expense claims for this site. They cannot issue material.</small>
          <${TeamPick} sites=${sites} value=${f.team} onChange=${function (t) { set({ team: t }); }} /></div>
        </${UI.Card}>
        <${UI.Card} title="What happens next"><${UI.Steps} steps=${[{ label: '2. Work order', sub: 'Next, or later: type it, or fill the Excel template and upload it. You can stop half way and finish later. It locks once saved.', cls: 'now' }, { label: '3. BOQ', sub: 'Build each line from items, type the estimate, choose the overrun rule.' }, { label: '4. Approval', sub: 'The GM signs, then a different Management user.' }, { label: '5. PRNs', sub: 'The site can ask for material against the BOQ.' }]} /></${UI.Card}>
      </div>
      <div className="gap" style=${{ justifyContent: 'flex-end' }}><${UI.Btn} onClick=${function () { ctx.back(); }}>Cancel</${UI.Btn}>
        <${UI.Btn} onClick=${function () { create(false); }}>Create the site · work order later</${UI.Btn}>
        <${UI.Btn} kind="pri" onClick=${function () { create(true); }}>Create and go to step 2</${UI.Btn}></div>
      ${c ? html`<${ClientModal} f=${c} set=${cS[1]} done=${function (id) { set({ client: id }); }} />` : null}
    </${R.Fragment}>`;
  };
  var ClientModal = function (p) {
    var ctx = UI.use(), S = ctx.S, f = p.f, set = function (o) { p.set(Object.assign({}, f, o)); };
    return html`<${UI.Modal} title="Add a client" sub="One client belongs to one branch. A duplicate name is refused." onClose=${function () { p.set(null); }}
      foot=${html`<span className="sp"></span><${UI.Btn} onClick=${function () { p.set(null); }}>Cancel</${UI.Btn}><${UI.Btn} kind="pri" onClick=${function () { var r = ctx.act(function (N) { var id = ERP.addClient(N, ctx.uid, f); ctx.later(function () { if (p.done) p.done(id); }); return N.clients[id].name + ' added.'; }); if (r !== undefined) p.set(null); }}>Add client</${UI.Btn}>`}>
      <div className="form">
        <${UI.Field} label="Client name"><${UI.Inp} value=${f.name} onChange=${function (v) { set({ name: v }); }} /></${UI.Field}>
        <${UI.Field} label="Branch"><${UI.Sel} value=${f.branch} onChange=${function (v) { set({ branch: v }); }} options=${Object.keys(S.branches).map(function (k) { return [k, S.branches[k].name]; })} /></${UI.Field}>
        <${UI.Field} label="GSTIN"><${UI.Inp} value=${f.gstin} onChange=${function (v) { set({ gstin: v.toUpperCase() }); }} /></${UI.Field}>
        <${UI.Field} label="Who to speak to"><${UI.Inp} value=${f.contact} onChange=${function (v) { set({ contact: v }); }} /></${UI.Field}>
        <${UI.Field} label="Their number"><${UI.Inp} value=${f.phone} onChange=${function (v) { set({ phone: v }); }} /></${UI.Field}>
        <${UI.Field} label="Address"><${UI.Inp} value=${f.address} onChange=${function (v) { set({ address: v }); }} /></${UI.Field}>
      </div>
    </${UI.Modal}>`;
  };

  /* ---------------------------------------------------------------- site overview
     Opening a site answers "how far along is it" first: the material flow from estimate to bill, line by line,
     beside the site's details. The work order and the BOQ open as sheets on demand, so the page stays short.
     PRNs, amendments and the activity log sit in tabs underneath. */
  var siteFlow = function (S, id) {
    var pj = ERP.proj(S, id), rows = pj.lines.filter(function (l) { return l.est > 0 || l.ind > 0; }).map(function (l) {
      var cs = ERP.recipe(S, id, l.ln).filter(function (c) { return c.item; }), iq = (cs[0] && Number(cs[0].iq)) || 1;
      var rx = l.rx / iq, iss = l.iss / iq;
      return { ln: l.ln, desc: l.desc, unit: (S.wo[id].filter(function (w) { return w.ln === l.ln; })[0] || {}).unit, rate: l.rate, est: l.est, ind: l.ind, rx: rx, cons: iss, billed: l.billed, over: l.over };
    });
    var v = function (k) { return ERP.sum(rows, function (r) { return r[k] * r.rate; }); };
    return { pj: pj, rows: rows, est: v('est'), ind: v('ind'), rx: v('rx'), cons: v('cons'), billed: v('billed') };
  };
  SCR.siteFlow = siteFlow;
  var pct = function (a, b) { return b > 0 ? Math.round(a / b * 100) : 0; };
  var PB = function (p) { var n = pct(p.a, p.b); return html`<div className=${'pb' + (n > 100 && p.capped ? ' over' : '')}><${UI.Bar} pct=${Math.min(100, n)} /><span>${p.b > 0 ? n + '%' : '—'}${p.q != null ? ' · ' + ERP.num(Math.round(p.q)) : ''}</span></div>`; };
  var SiteSheetWo = function (p) {
    var ctx = UI.use(), S = ctx.S, id = p.id, x = S.projects[id], wo = S.wo[id], money = ctx.money('contract'), eS = useState(null), wS = useState('');
    var can = ctx.role === 'PLAN' && ERP.woEditable(S, id), b = S.boqs[id];
    var T = function (f) { return ERP.sum(wo, function (w) { return w.qty * f(w); }); };
    var save = function () { var r = ctx.act(function (N) { return ERP.editWo(N, ctx.uid, id, eS[0], wS[0]); }); if (r !== undefined) { eS[1](null); wS[1](''); } };
    var sub = x.name + ' · ' + x.wo + (ERP.woEditable(S, id) ? ' · can still be corrected: the BOQ is ' + ({ none: 'not started', draft: 'being prepared', returned: 'sent back' }[b.status]) + ' and no PRN is raised' : ' · locked; scope changes only through a BOQ amendment');
    if (eS[0]) return html`<${UI.Modal} full=${true} title=${'Edit work order ' + (x.clientWo || x.wo)} sub="Edit or delete any line here first; the BOQ follows. A deleted line takes its BOQ items with it." onClose=${function () { eS[1](null); }}
        foot=${html`<${UI.Btn} onClick=${function () { eS[1](null); }}>Cancel</${UI.Btn}><span className="sp"></span><${UI.Btn} kind="pri" disabled=${!wS[0].trim()} onClick=${save}>Save the changes</${UI.Btn}>`}>
      <${WoLines} lines=${eS[0]} set=${eS[1]} site=${x.name} money=${money} />
      <${UI.Field} label="Why (required — it goes into the site’s and the BOQ’s history)"><${UI.Area} value=${wS[0]} onChange=${wS[1]} /></${UI.Field}>
    </${UI.Modal}>`;
    return html`<${UI.Modal} full=${true} title=${'Work order ' + (x.clientWo || x.wo)} sub=${sub} onClose=${p.onClose}
        foot=${html`<${SCR.DocMenu} kind="" label="Download" items=${SCR.woDocs(ctx, id)} />${can ? html`<${UI.Btn} icon="edit" onClick=${function () { eS[1](wo.map(function (w) { return { _ln: w.ln, desc: w.desc, unit: w.unit, qty: w.qty ? String(w.qty) : '', srate: String(w.srate), irate: String(w.irate) }; })); }}>Edit or delete lines</${UI.Btn}>` : null}<span className="sp"></span>${money ? html`<span>Supply <b className="mono">${ERP.inr(T(function (w) { return w.srate; }))}</b></span><span>Installation <b className="mono">${ERP.inr(T(function (w) { return w.irate; }))}</b></span><span>Contract <b className="mono">${ERP.inr(T(function (w) { return w.rate; }))}</b></span>` : null}<${UI.Btn} onClick=${p.onClose}>Close</${UI.Btn}>`}>
      <div className="tw"><table className="bq" style=${{ minWidth: money ? '980px' : '600px' }}><thead><tr><th style=${{ width: '58px' }}>Sl no</th><th>Description</th><th style=${{ width: '64px' }}>Unit</th><th className="r">Contract qty</th><th className="r">Amended</th>${money ? html`<${R.Fragment}><th className="r">Supply rate</th><th className="r">Supply amount</th><th className="r">Installation rate</th><th className="r">Installation amount</th><th className="r">Line total</th></${R.Fragment}>` : null}</tr></thead>
        <tbody>${wo.map(function (w) { var am = ERP.amendSum(S, id, w.ln); return html`<tr key=${w.ln}><td className="sn"><b>${w.ln}</b></td><td>${w.desc}</td><td>${w.unit}</td><td className="r mono">${qtyRa(w.qty)}</td><td className=${'r mono ' + (am ? 'warn-t' : '')}>${am ? (am > 0 ? '+' : '') + ERP.num(am) : '—'}</td>
          ${money ? html`<${R.Fragment}><td className="r mono">${ERP.inr(w.srate)}</td><td className="r mono calc">${w.qty ? ERP.inr(w.qty * w.srate) : 'RA'}</td><td className="r mono">${ERP.inr(w.irate)}</td><td className="r mono calc">${w.qty ? ERP.inr(w.qty * w.irate) : 'RA'}</td><td className="r mono"><b>${w.qty ? ERP.inr(w.qty * w.rate) : 'RA'}</b></td></${R.Fragment}>` : null}</tr>`; })}</tbody></table></div>
    </${UI.Modal}>`;
  };
  var SiteSheetBoq = function (p) {
    var ctx = UI.use(), S = ctx.S, id = p.id, b = S.boqs[id], comps = b.status === 'none' ? [] : ERP.boqComps(S, id);
    return html`<${UI.Modal} full=${true} title=${'BOQ ' + (b.no || '· not started')} sub=${S.projects[id].name + ' · ' + ({ none: 'not started', draft: 'draft', pending: 'with approval', returned: 'sent back', approved: 'approved and locked' }[b.status]) + ' · ' + ERP.policyText(b)} onClose=${p.onClose}
        foot=${html`<span className="sp"></span><${UI.Btn} onClick=${p.onClose}>Close</${UI.Btn}><${UI.Btn} kind="pri" onClick=${function () { p.onClose(); ctx.nav('boq', { project: id }); }}>${ctx.role === 'PLAN' && ['none', 'draft', 'returned'].indexOf(b.status) >= 0 ? 'Open to edit' : 'Open the full BOQ page'}</${UI.Btn}>`}>
      ${b.status === 'none' ? null : html`<${UI.Tiles} items=${[{ label: 'prepared', value: prepared(S, id) }, { label: 'still to prepare', value: S.wo[id].length - prepared(S, id), tone: S.wo[id].length - prepared(S, id) ? 'attention' : '' }, { label: 'work order lines', value: S.wo[id].length }, { label: 'item lines', value: comps.length }]} />`}
      ${b.status === 'none' ? html`<${UI.Empty} title="No BOQ yet">Planning builds it from the work order.</${UI.Empty}>` : html`<div className="tw"><table className="bq" style=${{ minWidth: '900px' }}><thead><tr><th style=${{ width: '58px' }}>Sl no</th><th style=${{ width: '110px' }}>Item code</th><th>Description</th><th>Unit</th><th className="r">Item qty</th><th className="r">BOQ qty</th><th className="r">Estimate</th><th className="r">Indented</th><th>Make</th></tr></thead>
        <tbody>${S.wo[id].filter(function (w) { return (b.off || []).indexOf(w.ln) < 0; }).map(function (w) { var mine = comps.filter(function (c) { return c.ln === w.ln; }); return [html`<tr key=${'w' + w.ln} className="wo-row"><td className="sn"><b>${w.ln}</b></td><td></td><td><b>${w.desc}</b><small>${mine.length + (mine.length === 1 ? ' item' : ' items')}</small></td><td>${w.unit}</td><td></td><td className="r mono"><b>${qtyRa(ERP.woQty(S, id, w))}</b></td><td className="r mono">${!w.qty ? 'RA' : ERP.num((Number((b.estLine || {})[w.ln]) || 0) + ERP.amendSum(S, id, w.ln))}</td><td></td><td></td></tr>`].concat(mine.map(function (c) { return html`<tr key=${c.ln + c.item} className="kid"><td className="sn">${c.ln + c.sub}</td><td><span className="code">${c.item}</span></td><td>${ERP.iname(c.item)}</td><td>${ERP.ITEMS[c.item].unit}</td><td className="r mono">${c.iq}</td><td className="r mono">${c.ra ? 'RA' : ERP.num(c.boqQty)}</td><td className="r mono">${c.ra ? 'RA' : ERP.num(c.est)}</td><td className=${'r mono ' + (c.over ? 'bad-t' : '')}>${c.ind ? ERP.num(c.ind) + (c.over ? ' · over' : '') : '—'}</td><td>${c.make || '—'}</td></tr>`; })); })}</tbody></table></div>`}
    </${UI.Modal}>`;
  };
  /* Everything that happened on the site, from every document, newest first. Read-only: nothing is edited here. */
  var siteLog = function (S, id) {
    var out = [], add = function (at, area, doc, what, by, note) { out.push({ at: at, area: area, doc: doc || '—', what: what, by: by, note: note || '' }); };
    var x = S.projects[id], b = S.boqs[id];
    (x.history || []).forEach(function (h) { add(h.at, 'Site', x.wo || '—', h.what, h.by, h.why); });
    (b.history || []).forEach(function (h) { add(h.at, 'BOQ', b.no, h.what, h.by, h.why); });
    S.prns.filter(function (r) { return r.project === id && r.chain; }).forEach(function (r) { r.chain.events.forEach(function (e) { add(e.at, 'PRN', r.id, e.act, e.by, e.note); }); });
    (S.amendReqs || []).filter(function (a) { return a.project === id; }).forEach(function (a) { a.chain.events.forEach(function (e) { add(e.at, 'BOQ', a.id, (e.act === 'Sent for approval' ? 'Amendment sent to the GM' : e.act), e.by, e.note || (e.act === 'Sent for approval' ? a.why : '')); }); });
    S.challans.filter(function (d) { return d.to === id || d.from === id; }).forEach(function (d) { add(d.date, 'Delivery', d.id, 'Dispatched from ' + ERP.pname(S, d.from) + ' to ' + ERP.pname(S, d.to), d.by, d.vehicle ? 'vehicle ' + d.vehicle : ''); (d.acks || []).forEach(function (a) { add(a.at, 'Delivery', d.id, 'Received at ' + ERP.pname(S, d.to) + ' · ' + ERP.num(ERP.sum(a.lines, function (l) { return l.qty; })), a.by, a.note); }); });
    S.pos.forEach(function (po) { (po.rcpts || []).filter(function (r) { return r.place === id; }).forEach(function (r) { add(r.date, 'Delivery', r.doc, 'Received straight from ' + ERP.SUPPLIERS[po.sup].name + ' · ' + po.id, r.by, r.supplierDc ? 'supplier challan ' + r.supplierDc : ''); }); });
    S.expenses.filter(function (e) { return e.project === id; }).forEach(function (e) { (e.events || []).forEach(function (ev) { add(ev.at, 'Expense', e.id, ev.act + (ev.amt != null ? ' · ' + ERP.inr(ev.amt) : ''), ev.by, ev.note); }); });
    S.transfers.filter(function (t) { return t.from === id || t.to === id; }).forEach(function (t) { add(t.date, 'Transfer', t.id, 'Asked ' + ERP.pname(S, t.from) + ' to send ' + ERP.q(t.qty, t.item) + ' ' + ERP.iname(t.item) + ' to ' + ERP.pname(S, t.to), t.by, t.note); if (t.decidedBy) add(t.decidedAt || t.date, 'Transfer', t.id, t.status === 'refused' ? 'Rejected' : 'Accepted', t.decidedBy, t.status === 'refused' ? t.note : ''); });
    S.bills.filter(function (bl) { return bl.project === id && bl.chain; }).forEach(function (bl) { bl.chain.events.forEach(function (e) { add(e.at, 'Billing', bl.id, e.act, e.by, e.note); }); });
    return out.sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : 0; });
  };
  /* Every edit to the BOQ, before → after: drafts and resends (from the BOQ's history) and amendments. */
  var boqChanges = function (S, id) {
    var b = S.boqs[id], out = [];
    (b.history || []).forEach(function (h) { out.push({ at: h.at, by: h.by, what: h.what, why: h.why || '', rows: (h.changes || []).map(function (c) { return { ln: c.ln, what: c.what, from: c.from, to: c.to }; }) }); });
    var am = {}; (b.amends || []).forEach(function (a) { (am[a.id] = am[a.id] || []).push(a); });
    Object.keys(am).forEach(function (k) { var a = am[k]; out.push({ at: a[0].at, by: a[0].by, what: k + (a[0].signedBy ? ' · amendment signed by ' + ERP.uname(S, a[0].signedBy) : ' · amendment (lowering)'), why: a[0].why, rows: a.map(function (x) { return { ln: x.ln, what: 'work-order line qty ' + (x.qty > 0 ? '+' : '') + ERP.num(x.qty), from: ERP.num(x.from), to: ERP.num(x.to) }; }) }); });
    return out.sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : 0; });
  };
  var BoqLog = function (p) {
    var ctx = UI.use(), S = ctx.S, b = S.boqs[p.id], chgs = boqChanges(S, p.id);
    return html`<${RecordSheet} title=${'BOQ change log · ' + (b.no || S.projects[p.id].name)} sub="Every edit to the BOQ, newest first, with what it was before and after" onClose=${p.onClose}>
      ${chgs.length ? chgs.map(function (c, i) { return html`<div key=${i} className="card"><div className="card-h"><div><h3 style=${{ fontSize: '16px' }}>${c.what}</h3><p>${ERP.d(c.at) + ' · ' + (c.by ? ERP.uname(S, c.by) : 'System') + (c.why ? ' · “' + c.why + '”' : '')}</p></div></div>
        ${c.rows.length ? html`<${UI.Table} tools=${false} cols=${[{ k: 'ln', label: 'Line' }, { k: 'w', label: 'What changed' }, { k: 'f', label: 'Before', al: 'r' }, { k: 't', label: 'After', al: 'r' }]} rows=${c.rows.map(function (r, j) { return { ln: r.ln || '—', w: r.what, f: r.from || '—', t: r.to || '—', tTone: 'good', _key: j }; })} />` : html`<div className="card-b muted">No line changed in this step.</div>`}</div>`; }) : html`<${UI.Empty} title="No BOQ yet" />`}
    </${RecordSheet}>`;
  };
  var RecordSheet = function (p) { return html`<${UI.Modal} full=${true} title=${p.title} sub=${p.sub} onClose=${p.onClose} foot=${html`${p.back || null}<span className="sp"></span><${UI.Btn} onClick=${p.onClose}>Close</${UI.Btn}>`}>${p.children}</${UI.Modal}>`; };
  /* Planning only needs where a PRN stands: needed by, and how much of it has arrived. */
  var PLAN_PRN_COLS = [{ k: 'id', label: 'PRN', kind: 'code', sub: 'by' }, { k: 'raised', label: 'Raised' }, { k: 'need', label: 'Needed by', sub: 'needSub' }, { k: 'rcv', label: 'Received', kind: 'bar' }, { k: 'st1', label: 'Status', kind: 'tag' }];
  var planPrnRows = function (ctx, prns) { var S = ctx.S; return SCR.prnRows(ctx, prns).map(function (row, i) { var r = prns[i], tot = ERP.sum(r.lines, function (l) { return l.qty; }), got = ERP.sum(r.lines, function (l) { return l.dlv; }), n = tot ? Math.round(got / tot * 100) : 0, ap = r.status === 'approved'; row.rcv = [n, ERP.num(got) + ' of ' + ERP.num(tot) + ' received']; row.st1 = !ap ? [row.ap[0], row.ap[1]] : n >= 100 ? ['Fully received', 'done'] : [n ? 'Part received' : 'Approved · nothing yet', ERP.prnState(S, r).late ? 'attention' : 'info']; return row; }); };
  SCR.Site = function (p) {
    var ctx = UI.use(), S = ctx.S, id = p.id, x = S.projects[id];
    var tS = useState(p.tab === 'amend' ? 'amend' : p.tab === 'log' ? 'log' : 'prn'), teamS = useState(null), prS = useState(null), shS = useState(['amend', 'log', 'prn', 'boqlog'].indexOf(p.tab) >= 0 ? p.tab : null), pfS = useState('open');
    if (!x) return html`<${UI.Empty} title="No such site" />`;
    var b = S.boqs[id], money = ctx.money('contract'), wo = S.wo[id], fl = siteFlow(S, id), pj = fl.pj;
    var canTeam = ctx.role === 'PLAN' || (ctx.role === 'GM' && x.gm === ctx.uid);
    var prnsAll = S.prns.filter(function (r) { return r.project === id && (r.status !== 'draft' || r.by === ctx.uid); });
    var openP = function (r) { return r.status !== 'approved' || ERP.prnState(S, r).key !== 'site'; };
    var prns = prnsAll.filter(function (r) { return pfS[0] === 'all' || (pfS[0] === 'open' ? openP(r) : pfS[0] === 'over' ? SCR.prnAgainst(S, r)[0].indexOf('past') >= 0 : r.replace); });
    var nAm = (function () { var n = {}; (b.amends || []).forEach(function (a) { n[a.id] = 1; }); (S.amendReqs || []).forEach(function (a) { if (a.project === id && a.status !== 'approved') n[a.id] = 1; }); return Object.keys(n).length; })();
    var log = siteLog(S, id);
    var days = x.finish ? Math.max(1, ERP.days(x.start, x.finish)) : 0, gone = x.finish ? Math.max(0, Math.min(days, ERP.days(x.start, ERP.TODAY))) : 0;
    var m = function (v) { return money ? ERP.money(v) : ''; };
    var stages = [
      { t: 'BOQ estimate', c: 'var(--c1)', p: wo.length ? (b.status === 'approved' ? 'Locked' : { none: 'Not started', draft: 'Draft', pending: 'With approval', returned: 'Sent back' }[b.status]) : 'No WO', s: money && fl.est ? m(fl.est) + ' of ' + m(pj.contract) + ' contract' : b.no || '', bar: b.status === 'approved' ? 100 : 0, raw: true },
      { t: 'Indented', c: 'var(--c2)', p: pct(fl.ind, fl.est), u: 'of the estimate', s: money ? m(fl.ind) : '', bar: pct(fl.ind, fl.est) },
      { t: 'Received at site', c: 'var(--c3)', p: pct(fl.rx, fl.ind), u: 'of indented', s: money ? m(fl.rx) : '', bar: pct(fl.rx, fl.ind) },
      { t: 'Consumed', c: 'var(--c4)', p: pct(fl.cons, fl.rx), u: 'of received', s: money ? m(fl.cons) : '', bar: pct(fl.cons, fl.rx) },
      { t: 'Billed', c: 'var(--brand)', p: pct(fl.billed, fl.ind), u: 'of indented', s: money ? m(fl.billed) + ' · against what was indented' : 'against what was indented', bar: pct(fl.billed, fl.ind) }
    ];
    return html`<${R.Fragment}>
      <div className="gap"><${UI.Tag} tone=${STAGE_TONE[pj.stage]}>${ERP.STAGE[pj.stage]}</${UI.Tag}><span className="sp" style=${{ flex: 1 }}></span>
        ${wo.length ? html`<${UI.Btn} icon="list" onClick=${function () { shS[1]('wo'); }}>Work order</${UI.Btn}>` : null}
        ${wo.length ? html`<${UI.Btn} icon="grid" onClick=${function () { shS[1]('boq'); }}>BOQ</${UI.Btn}>` : null}
        ${ctx.role === 'PLAN' && !wo.length ? html`<${UI.Btn} kind="pri" onClick=${function () { ctx.nav('woForm', { project: id }); }}>${(S.woDrafts || {})[id] ? 'Continue the work order (draft)' : 'Enter the work order'}</${UI.Btn}>` : null}
        ${ctx.role === 'PLAN' && wo.length && ['none', 'draft', 'returned'].indexOf(b.status) >= 0 ? html`<${UI.Btn} kind="pri" onClick=${function () { ctx.nav('boq', { project: id }); }}>${b.status === 'none' ? 'Prepare the BOQ' : 'Finish the BOQ'}</${UI.Btn}>` : null}
        ${ctx.role === 'PLAN' && b.status === 'approved' ? html`<${UI.Btn} onClick=${function () { ctx.nav('amend', { project: id }); }}>Amend the BOQ</${UI.Btn}>` : null}
        ${canTeam ? html`<${UI.Btn} icon="users" onClick=${function () { teamS[1]({ gm: x.gm, pm: x.pm || '', head: x.head || '', keeper: x.keeper || '', team: x.team.slice(), why: '' }); }}>Change the team</${UI.Btn}>` : null}</div>
      ${b.status === 'approved' ? html`<${R.Fragment}><div className="flow" role="list" aria-label="Material progress">${stages.map(function (st, i) { return html`<div key=${i} className="fl" role="listitem"><span className="t"><i style=${{ background: st.c }}></i>${st.t}</span><span className="p">${st.raw ? html`<span style=${{ fontSize: '22px' }}>${st.p}</span>` : html`${st.p}%<small>${st.u}</small>`}</span><span className="s">${st.s}</span><span className="bar"><i style=${{ width: Math.min(100, st.bar) + '%', background: st.c }}></i></span></div>`; })}</div></${R.Fragment}>` : (function () {
        var dr = (S.woDrafts || {})[id], ready = wo.length ? prepared(S, id) : 0, d = b.status === 'pending' ? ERP.desk(S, 'BOQ', Object.assign(b, { _p: id })) : null;
        var back = b.status === 'returned' ? (b.chain && b.chain.events || []).filter(function (e) { return e.act === 'Sent back'; }).pop() : null;
        var steps = [
          { t: 'Work order', c: 'var(--c1)', p: wo.length ? 'Entered' : dr ? 'Draft' : 'Not entered', s: wo.length ? wo.length + ' lines' + (ERP.woEditable(S, id) ? ' · can still be corrected' : '') : dr ? dr.lines.length + ' lines kept as a draft' : 'the client’s lines, typed or from Excel', bar: wo.length ? 100 : dr ? 40 : 0, tone: wo.length ? 'done' : 'now' },
          { t: 'BOQ prepared', c: 'var(--c2)', p: !wo.length || b.status === 'none' ? 'Not started' : pct(ready, wo.length) + '%', s: wo.length && b.status !== 'none' ? ready + ' of ' + wo.length + ' lines ready' + (b.status === 'returned' ? ' · sent back' : b.status === 'draft' ? ' · draft' : '') : 'items and estimate for each line', bar: wo.length ? pct(ready, wo.length) : 0, tone: b.status === 'pending' ? 'done' : wo.length ? 'now' : '' },
          { t: 'Approval', c: 'var(--c3)', p: b.status === 'pending' ? 'Level ' + b.chain.level + ' of 2' : b.status === 'returned' ? 'Sent back' : 'Not sent', s: b.status === 'pending' ? 'with ' + d.who.map(function (u) { return ERP.uname(S, u); }).join(' or ') : b.status === 'returned' ? (back ? 'by ' + ERP.uname(S, back.by) + ' · ' + ERP.d(back.at) : '') : 'GM first, then Management', bar: b.status === 'pending' ? (b.chain.level - 1) * 50 + 25 : 0, tone: b.status === 'returned' ? 'bad' : b.status === 'pending' ? 'now' : '' },
          { t: 'Live', c: 'var(--brand)', p: 'Not yet', s: 'PRNs can be raised once the BOQ is approved', bar: 0, tone: '' }
        ];
        var next = !wo.length ? (dr ? 'Finish the work order — the draft is waiting.' : 'Enter the client’s work order: type it, or fill the Excel template and upload it.') : b.status === 'none' ? 'Prepare the BOQ: items, item qty and the estimate for each line.' : b.status === 'draft' ? 'Finish the BOQ: ' + (wo.length - ready) + ' of ' + wo.length + ' lines still need items or an estimate. Then send it for approval.' : b.status === 'returned' ? 'Fix what was asked and send the BOQ again.' : 'Nothing for Planning to do — it is with ' + d.who.map(function (u) { return ERP.uname(S, u); }).join(' or ') + '.';
        return html`<${R.Fragment}>
          <div className="flow" role="list" aria-label="Setting up the site" style=${{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>${steps.map(function (st, i) { return html`<div key=${i} className="fl" role="listitem"><span className="t"><i style=${{ background: st.tone === 'bad' ? 'var(--red)' : st.c }}></i>${'Step ' + (i + 1) + ' · ' + st.t}</span><span className="p" style=${{ fontSize: '24px', color: st.tone === 'bad' ? 'var(--st-stop)' : '' }}>${st.p}</span><span className="s">${st.s}</span><span className="bar"><i style=${{ width: st.bar + '%', background: st.c }}></i></span></div>`; })}</div>
          <${UI.Banner} tone=${b.status === 'returned' ? 'bad' : 'info'}><b>Next:</b> ${next}${back && back.note ? html` <span>“${back.note}”</span>` : null}</${UI.Banner}>
        </${R.Fragment}>`;
      })()}
      <div className="gap">${[['prn', 'clip', 'PRNs', prnsAll.length], ['amend', 'list', 'Amendments', nAm], ['boqlog', 'grid', 'BOQ change log', boqChanges(S, id).length], ['log', 'clock', 'Activity log', log.length]].map(function (o) { return html`<${UI.Btn} key=${o[0]} icon=${o[1]} onClick=${function () { shS[1](o[0]); }}>${o[2]} <span className="muted mono">${o[3]}</span></${UI.Btn}>`; })}</div>
      <div>
        <${UI.Card} title="Site details">
          <dl className="dl two">
            <dt>Client</dt><dd><b>${S.clients[x.client].name}</b><small>${'their WO ' + (x.clientWo || '—') + ' · ours ' + (x.wo || '—')}</small></dd>
            <dt>Branch</dt><dd>${S.branches[x.branch].name}<small>${x.location || ''}</small></dd>
            ${x.billAddr ? html`<${R.Fragment}><dt>Billing address</dt><dd>${x.billAddr}</dd></${R.Fragment}>` : null}
            <dt>Dates</dt><dd>${ERP.d(x.start) + ' → ' + (x.finish ? ERP.d(x.finish, true) : '—')}${days ? html`<span className="bar" style=${{ margin: '6px 0 2px' }}><i style=${{ width: pct(gone, days) + '%' }}></i></span><small>${x.start > ERP.TODAY ? 'starts in ' + ERP.days(ERP.TODAY, x.start) + ' days' : 'day ' + gone + ' of ' + days + ' · ' + pct(gone, days) + '% of the time gone'}</small>` : null}</dd>
            ${money && wo.length ? html`<${R.Fragment}><dt>Contract value</dt><dd><b>${ERP.money(pj.contract)}</b><small>${wo.length + ' work-order lines'}</small></dd></${R.Fragment}>` : null}
            <dt>General manager</dt><dd>${ERP.uname(S, x.gm)}<small>signs level 1</small></dd>
            <dt>Project manager</dt><dd>${x.pm ? ERP.uname(S, x.pm) : 'None'}<small>${x.pm ? 'approves site PRNs alone' : 'PRNs go GM then Management'}</small></dd>
            <dt>Project engineer</dt><dd>${x.head ? ERP.uname(S, x.head) : 'Not named'}</dd>
            <dt>Store keeper</dt><dd>${x.keeper ? ERP.uname(S, x.keeper) : 'Not named'}</dd>
            <dt>Site team</dt><dd><div className="gap" style=${{ gap: '6px' }}>${x.team.length ? x.team.map(function (u) { return html`<span key=${u} className="tag info">${ERP.uname(S, u)}</span>`; }) : html`<span className="muted">Nobody yet</span>`}</div></dd>
          </dl>
        </${UI.Card}>
      </div>
      ${shS[0] === 'prn' && prS[0] ? html`<${UI.Modal} full=${true} title=${prS[0]} sub=${x.name + ' · PRN'} onClose=${function () { prS[1](null); shS[1](null); }} foot=${html`<${UI.Btn} icon="undo" onClick=${function () { prS[1](null); }}>All PRNs of this site</${UI.Btn}><span className="sp"></span><${UI.Btn} onClick=${function () { prS[1](null); shS[1](null); }}>Close</${UI.Btn}>`}><${SCR.Prn} id=${prS[0]} /></${UI.Modal}>` : null}
      ${shS[0] === 'prn' && !prS[0] ? html`<${UI.Modal} full=${true} title=${'PRNs · ' + x.name} sub=${ctx.role === 'PLAN' ? 'Where each PRN stands: needed by, and how much has arrived. Click one to open it here.' : 'Every PRN raised for this site. Click one to open it here.'} onClose=${function () { shS[1](null); }}>
        <${UI.Chips} items=${[['open', 'Open'], ['over', 'Past the estimate'], ['replace', 'Replacements'], ['all', 'All']].map(function (c) { return { label: c[1], n: prnsAll.filter(function (r) { return c[0] === 'all' || (c[0] === 'open' ? openP(r) : c[0] === 'over' ? SCR.prnAgainst(S, r)[0].indexOf('past') >= 0 : r.replace); }).length, on: pfS[0] === c[0], go: function () { pfS[1](c[0]); } }; })} />
        <div className="card"><${UI.Table} cols=${ctx.role === 'PLAN' ? PLAN_PRN_COLS : SCR.PRN_COLS.filter(function (c) { return c.k !== 'proj'; })} rows=${(ctx.role === 'PLAN' ? planPrnRows(ctx, prns) : SCR.prnRows(ctx, prns)).map(function (r) { var g = r._go; delete r._go; r._g = g; return r; })} onRow=${function (r) { prS[1](r._g[1].id); }} empty="No PRNs here." minw=${ctx.role === 'PLAN' ? 640 : 900} /></div></${UI.Modal}>` : null}
      ${shS[0] === 'amend' ? html`<${UI.Modal} full=${true} title=${'Amendments · ' + x.name} sub="Every change to the BOQ after it was approved, before → after" onClose=${function () { shS[1](null); }}><${AmendHistory} id=${id} /></${UI.Modal}>` : null}
      ${shS[0] === 'boqlog' ? html`<${BoqLog} id=${id} onClose=${function () { shS[1](null); }} />` : null}
      ${shS[0] === 'log' ? html`<${UI.Modal} full=${true} title=${'Activity log · ' + x.name} sub="Everything that happened on this site, newest first. Read-only." onClose=${function () { shS[1](null); }}><div className="card"><${UI.Table} filters=${['area']} cols=${[{ k: 'at', label: 'When' }, { k: 'area', label: 'Area', kind: 'tag' }, { k: 'doc', label: 'Document', kind: 'code' }, { k: 'what', label: 'What happened', sub: 'note' }, { k: 'by', label: 'By' }]} rows=${log.map(function (l, i) { return { at: ERP.d(l.at), area: [l.area, { Site: 'neutral', BOQ: 'info', PRN: 'attention', Delivery: 'done', Expense: 'neutral', Transfer: 'info', Billing: 'done' }[l.area]], doc: l.doc, what: l.what, note: l.note ? '“' + l.note + '”' : '', by: l.by ? ERP.uname(S, l.by) : 'System', _key: i }; })} empty="Nothing has happened on this site yet." minw=${760} /></div></${UI.Modal}>` : null}
      ${shS[0] === 'wo' ? html`<${SiteSheetWo} id=${id} onClose=${function () { shS[1](null); }} />` : null}
      ${shS[0] === 'boq' ? html`<${SCR.BoqPopup} project=${id} onClose=${function () { shS[1](null); }} />` : null}
      ${teamS[0] ? html`<${TeamModal} id=${id} f=${teamS[0]} set=${teamS[1]} />` : null}
    </${R.Fragment}>`;
  };
  var TeamModal = function (p) {
    var ctx = UI.use(), S = ctx.S, f = p.f, set = function (o) { p.set(Object.assign({}, f, o)); }, sites = users(S, ['SITE']), keepers = users(S, ['KEEPER']), plan = ctx.role === 'PLAN';
    return html`<${UI.Modal} title="Change the team" sub=${plan ? 'Planning can change anyone. The reason goes into the site’s history.' : 'As the GM you can change the engineer, PM, keeper and team. Only Planning can change the GM.'} onClose=${function () { p.set(null); }}
      foot=${html`<span className="sp"></span><${UI.Btn} onClick=${function () { p.set(null); }}>Cancel</${UI.Btn}><${UI.Btn} kind="pri" onClick=${function () { var r = ctx.act(function (N) { var g = Object.assign({}, f); delete g.why; if (!plan) delete g.gm; return ERP.updateTeam(N, ctx.uid, p.id, g, f.why); }); if (r !== undefined) p.set(null); }}>Save the change</${UI.Btn}>`}>
      <div className="form">
        <${UI.Field} label="General manager" hint=${plan ? '' : 'Only Planning can change this'}><select className="inp" value=${f.gm} disabled=${!plan} onChange=${function (e) { set({ gm: e.target.value }); }}>${users(S, ['GM', 'MGMT']).map(function (u) { return html`<option key=${u[0]} value=${u[0]}>${u[1]}</option>`; })}</select></${UI.Field}>
        <${UI.Field} label="Project manager"><${UI.Sel} blank="No PM" value=${f.pm} onChange=${function (v) { set({ pm: v }); }} options=${users(S, ['PM'])} /></${UI.Field}>
        <${UI.Field} label="Project engineer"><${UI.Sel} blank="Not named" value=${f.head} onChange=${function (v) { set({ head: v }); }} options=${sites} /></${UI.Field}>
        <${UI.Field} label="Site store keeper"><${UI.Sel} blank="Not named" value=${f.keeper} onChange=${function (v) { set({ keeper: v }); }} options=${keepers} /></${UI.Field}>
      </div>
      <div style=${{ margin: '12px 0' }}><span className="lbl">Site team</span><div style=${{ marginTop: '6px' }}><${TeamPick} sites=${sites} value=${f.team} onChange=${function (t) { set({ team: t }); }} /></div></div>
      <${UI.Field} label="Why the change (required — it goes into the site’s history)"><${UI.Area} value=${f.why} onChange=${function (v) { set({ why: v }); }} /></${UI.Field}>
    </${UI.Modal}>`;
  };

  /* ---------------------------------------------------------------- work order entry for a site that has none */
  SCR.WoForm = function (p) {
    var ctx = UI.use(), S = ctx.S, x = S.projects[p.project], dr = (S.woDrafts || {})[p.project], lS = useState(dr ? dr.lines : []), cwS = useState(dr ? dr.clientWo : x ? x.clientWo || '' : '');
    if (!x) return html`<${UI.Empty} title="No such site" />`;
    if (S.wo[p.project].length) return html`<${UI.Banner} tone="info">${x.name + ' already has its work order. It is locked; change scope through a BOQ amendment.'}</${UI.Banner}>`;
    var keep = function () { ctx.act(function (N) { var m = ERP.saveWoDraft(N, ctx.uid, p.project, { lines: lS[0], clientWo: cwS[0] }); ctx.later(function () { ctx.nav('site', { id: p.project }); }); return m; }); };
    return html`<${R.Fragment}>
      <${StepHead} at=${2} />
      ${dr ? html`<${UI.Banner} tone="info">${'Carrying on from the draft ' + ERP.uname(S, dr.by) + ' kept on ' + ERP.d(dr.at) + ' — ' + dr.lines.length + (dr.lines.length === 1 ? ' line' : ' lines') + '.'}</${UI.Banner}>` : null}
      <${UI.Banner} tone="warn">Check every line before you save. The work order is the client’s legal agreement: once saved it is locked for good. Not finished? Keep it as a draft and come back.</${UI.Banner}>
      <div className="form" style=${{ maxWidth: '420px' }}><${UI.Field} label="Client work order no."><${UI.Inp} value=${cwS[0]} onChange=${cwS[1]} /></${UI.Field}></div>
      <${WoLines} lines=${lS[0]} set=${lS[1]} site=${x.name} money=${ctx.money('contract')} />
      <div className="gap" style=${{ justifyContent: 'flex-end' }}><${UI.Btn} onClick=${function () { ctx.back(); }}>Cancel</${UI.Btn}><${UI.Btn} onClick=${keep}>Keep as draft, finish later</${UI.Btn}><${UI.Btn} kind="pri" onClick=${function () { ctx.act(function (N) { var m = ERP.saveWo(N, ctx.uid, p.project, { lines: lS[0], clientWo: cwS[0] }); ctx.later(function () { ctx.nav('boq', { project: p.project }); }); return m; }); }}>Save and lock the work order</${UI.Btn}></div>
    </${R.Fragment}>`;
  };

  /* ---------------------------------------------------------------- BOQ list */
  SCR.Boqs = function (p) {
    var ctx = UI.use(), S = ctx.S, fS = useState('all'), oS = useState(p && p.project || null);
    var all = ctx.sc.filter(function (p) { return S.wo[p].length; }).map(function (p) { return { p: p, b: S.boqs[p], x: ERP.proj(S, p) }; });
    var waiting = all.filter(function (r) { return r.b.status === 'none'; });
    var key = function (r) { return r.b.status === 'approved' ? (r.x.overLines ? 'amend' : 'approved') : r.b.status; };
    var names = { all: 'All', draft: 'Draft', returned: 'Sent back', pending: 'With approval', approved: 'Approved', amend: 'Amendment due' }, n = {};
    all.filter(function (r) { return r.b.status !== 'none'; }).forEach(function (r) { n[key(r)] = (n[key(r)] || 0) + 1; });
    var list = all.filter(function (r) { return r.b.status !== 'none' && (fS[0] === 'all' || key(r) === fS[0]); });
    return html`<${R.Fragment}>
      ${waiting.length ? html`<${SCR.MiniList} title="Work orders waiting for a BOQ" sub="No PRN can be raised against these yet." rows=${waiting.map(function (r) { return { k: r.p, t: S.projects[r.p].name + ' · ' + S.projects[r.p].wo, s: S.wo[r.p].length + ' work-order lines · ' + S.clients[S.projects[r.p].client].name, r: ['Prepare', 'attention'], go: function () { oS[1](r.p); } }; })} />` : null}
      <${UI.Chips} items=${['all', 'draft', 'returned', 'pending', 'approved', 'amend'].filter(function (k) { return k === 'all' || n[k]; }).map(function (k) { return { label: names[k], n: k === 'all' ? list.length && all.filter(function (r) { return r.b.status !== 'none'; }).length : n[k], on: fS[0] === k, go: function () { fS[1](k); } }; })} />
      <${UI.Card} flush=${true}><${UI.Table} cols=${[{ k: 'no', label: 'BOQ', kind: 'code' }, { k: 'p', label: 'Site', sub: 'c' }, { k: 'st', label: 'State', kind: 'tag' }, { k: 'prep', label: 'Lines ready', kind: 'bar' }, { k: 'pol', label: 'Past the estimate' }, { k: 'when', label: 'Last change' }]}
        rows=${list.map(function (r) { var wl = S.wo[r.p].length, pp = prepared(S, r.p), k = key(r); return { no: r.b.no, p: S.projects[r.p].name, c: S.branches[S.projects[r.p].branch].name, st: [names[k] + (k === 'amend' ? ' · ' + r.x.overLines + ' items' : ''), { draft: 'attention', returned: 'stopped', pending: 'info', approved: 'done', amend: 'stopped' }[k]], prep: [ERP.pct(pp, wl), pp + ' of ' + wl], pol: ERP.policyText(r.b), when: r.b.on ? ERP.d(r.b.on) : '—', _p: r.p, _key: r.p }; })} onRow=${function (r) { oS[1](r._p); }} filters=${[]} empty="No BOQ in this state." minw=${760} /></${UI.Card}>
      ${oS[0] ? html`<${SCR.BoqPopup} project=${oS[0]} onClose=${function () { oS[1](null); if (p && p.project) ctx.back(); }} />` : null}
    </${R.Fragment}>`;
  };

  /* ---------------------------------------------------------------- the BOQ sheet */
  var PolicyPicker = function (p) {
    var pl = p.value, set = p.set, ro = p.ro;
    var opt = function (mode, title, sub) { var on = pl.mode === mode; return html`<label className=${'check ' + (on ? 'on' : '')} style=${{ alignItems: 'flex-start' }}><input type="radio" name="pol" checked=${on} disabled=${ro} onChange=${function () { set({ mode: mode, pct: mode === 'warn' ? (pl.pct || 10) : 0 }); }} /><span><b>${title}</b><small className="muted" style=${{ display: 'block' }}>${sub}</small>${mode === 'warn' && on ? html`<span className="gap" style=${{ marginTop: '6px' }}><input className="inp num" style=${{ width: '80px' }} value=${pl.pct} disabled=${ro} aria-label="Allowance %" onChange=${function (e) { set({ mode: 'warn', pct: num(e.target.value) }); }} /><span>% over the estimate</span></span>` : null}</span></label>`; };
    return html`<div className="half" style=${{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>${opt('stop', 'Hard stop', 'Not a single unit beyond the estimate')}${opt('warn', 'Warn, up to a limit', 'PRNs may go past the estimate up to this much, marked as over')}${opt('none', 'No limit', 'Any quantity; lines past the estimate are only flagged')}</div>`;
  };
  /* The BOQ opens as a large pop-up over the list or the site, as the live system's BOQ sheet does. */
  /* ---------------------------------------------------------------- the work order and the BOQ as documents
     The same sheets the screens show, as a PDF to read or send and an Excel workbook to work in. */
  SCR.WoSheet = SiteSheetWo;
  var B_ST = { none: 'Not started', draft: 'Draft', pending: 'With approval', returned: 'Sent back', approved: 'Approved' };
  var docKv = function (S, id) { var x = S.projects[id]; return [['Client', S.clients[x.client].name], ['Client WO no.', x.clientWo || '-'], ['Our WO no.', x.wo || '-'], ['Site', x.name + (x.location ? ' · ' + x.location : '')], ['Dates', ERP.d(x.start, true) + ' to ' + (x.finish ? ERP.d(x.finish, true) : '-')], ['General manager', ERP.uname(S, x.gm)]]; };
  var woRowsOf = function (S, id) { return (S.wo[id] || []).map(function (w) { return { w: w, am: ERP.amendSum(S, id, w.ln), unit: w.unit || (ERP.ITEMS[w.item] ? ERP.ITEMS[w.item].unit : ''), amt: (w.qty || 0) * (w.rate || 0) }; }); };
  var signedAt = function (S, b, lv) { var s = b.chain ? (b.chain.signed || []).filter(function (x) { return x.lv === lv; })[0] : null; return s ? ERP.uname(S, s.by) + ' · ' + ERP.d(s.at, true) : b.status === 'pending' && b.chain && b.chain.level === lv ? 'waiting' : '-'; };
  SCR.boqFacts = function (S, id) { var b = S.boqs[id]; return { no: b.no || '', status: B_ST[b.status] || b.status, by: b.by ? ERP.uname(S, b.by) + (b.on ? ' · ' + ERP.d(b.on, true) : '') : '-', l1: signedAt(S, b, 1), l2: signedAt(S, b, 2), allow: (b.overPct || 0) + '%', amends: (b.amends || []).length }; };
  SCR.woPdf = function (S, id, money) {
    var P = G.PDF, x = S.projects[id], doc = P.doc({ landscape: true }), rs = woRowsOf(S, id), total = ERP.sum(rs, function (r) { return r.amt; });
    var top = function () { return P.head(doc, 'WORK ORDER', x.clientWo || x.wo, x.name + ' · as on ' + ERP.d(ERP.TODAY, true)); }, y = top();
    y = P.kv(doc, y, docKv(S, id).concat(money ? [['Contract value', ERP.inr(total)], ['Lines', String(rs.length)]] : [['Lines', String(rs.length)]]));
    var cols = money ? [{ label: 'Sl', w: 34 }, { label: 'Description', w: 270 }, { label: 'Unit', w: 40 }, { label: 'Contract qty', w: 70, al: 'r' }, { label: 'Amended', w: 60, al: 'r' }, { label: 'Supply rate', w: 70, al: 'r' }, { label: 'Install rate', w: 70, al: 'r' }, { label: 'Rate', w: 60, al: 'r' }, { label: 'Amount', w: 95, al: 'r' }]
      : [{ label: 'Sl', w: 40 }, { label: 'Description', w: 480 }, { label: 'Unit', w: 60 }, { label: 'Contract qty', w: 100, al: 'r' }, { label: 'Amended', w: 89, al: 'r' }];
    var rows = rs.map(function (r) { var w = r.w, base = [String(w.ln), w.desc, r.unit, w.qty ? ERP.num(w.qty) : 'RA', r.am ? { t: (r.am > 0 ? '+' : '') + ERP.num(r.am), c: '#8a5a00', b: true } : '-'];
      return money ? base.concat([w.srate != null ? ERP.inr(w.srate) : '-', w.irate != null ? ERP.inr(w.irate) : '-', ERP.inr(w.rate), w.qty ? ERP.inr(r.amt) : 'on actuals']) : base; });
    if (money) rows.push(['', { t: 'Contract value', b: true }, '', '', '', '', '', '', { t: ERP.inr(total), b: true }]);
    P.table(doc, { y: y + 4, top: top, title: 'Lines of the work order', cols: cols, rows: rows, empty: 'The work order is not entered yet.' });
    doc.footer(P.pageFoot('AJ Power Solutions · Work order ' + (x.clientWo || x.wo) + ' · ' + x.name + (money ? '' : ' · quantities only')));
    return doc.blob();
  };
  SCR.woXlsx = function (S, id, money) {
    var x = S.projects[id], rs = woRowsOf(S, id), T = function (v, s) { return { v: v, s: s || 'data' }; }, total = ERP.sum(rs, function (r) { return r.amt; });
    var head = [[T('AJ Power Solutions — work order ' + (x.clientWo || x.wo), 'title')], [T(x.name + ' · ' + S.clients[x.client].name + ' · as on ' + ERP.d(ERP.TODAY, true), 'sub')], []].concat(docKv(S, id).map(function (k) { return [T(k[0], 'bold'), T(k[1])]; })).concat([[]]);
    var at = head.length, hd = ['Sl', 'Description', 'Unit', 'Contract qty', 'Amended'].concat(money ? ['Supply rate', 'Install rate', 'Rate', 'Amount'] : []);
    var body = rs.map(function (r, i) { var z = i % 2 ? 'zebra' : 'data', w = r.w; return [T(w.ln, z), T(w.desc, z), T(r.unit, z), T(w.qty || 'RA', z), T(r.am || 0, r.am ? 'warn' : z)].concat(money ? [T(w.srate != null ? w.srate : '', z), T(w.irate != null ? w.irate : '', z), T(w.rate, z), T(r.amt, z)] : []); });
    if (money) body.push([T(''), T('Contract value', 'bold'), T(''), T(''), T(''), T(''), T(''), T(''), T(total, 'bold')]);
    return G.XL.write([{ name: 'Work order', headAt: at, filter: body.length ? { from: at, to: at + rs.length } : null, widths: [8, 60, 8, 14, 12, 14, 14, 12, 16], rows: head.concat([hd.map(function (h) { return T(h, 'head'); })], body) }]);
  };
  var boqRowsOf = function (S, id) {
    var b = S.boqs[id], comps = b.status === 'none' ? [] : ERP.boqComps(S, id), out = [];
    ERP.boqLines(S, id).forEach(function (l) {
      var w = (S.wo[id] || []).filter(function (z) { return z.ln === l.ln; })[0] || {}, unit = w.unit || (ERP.ITEMS[l.item] ? ERP.ITEMS[l.item].unit : '');
      out.push({ head: true, ln: String(l.ln), desc: l.desc, unit: unit, qty: l.qty, est: l.est, ind: l.ind });
      comps.filter(function (c) { return c.ln === l.ln; }).forEach(function (c) { out.push({ ln: l.ln + c.sub, desc: c.item + ' · ' + ERP.iname(c.item), make: c.make || '', unit: ERP.ITEMS[c.item] ? ERP.ITEMS[c.item].unit : '', iq: c.iq, qty: c.boqQty, est: c.est, ind: c.ind }); });
    });
    return out;
  };
  SCR.boqPdf = function (S, id) {
    var P = G.PDF, x = S.projects[id], f = SCR.boqFacts(S, id), doc = P.doc({ landscape: true }), rs = boqRowsOf(S, id);
    var top = function () { return P.head(doc, 'BILL OF QUANTITIES', f.no || 'Not numbered', x.name + ' · as on ' + ERP.d(ERP.TODAY, true)); }, y = top();
    y = P.kv(doc, y, [['Client', S.clients[x.client].name], ['Against work order', x.clientWo || x.wo], ['Status', f.status], ['Prepared by', f.by], ['Level 1 (GM)', f.l1], ['Level 2 (Management)', f.l2], ['Allowance over estimate', f.allow], ['Amendments', String(f.amends)], ['Site', x.name]]);
    var n = function (v) { return v ? ERP.num(v) : '-'; };
    P.table(doc, { y: y + 4, top: top, title: 'Work-order lines and the items under each', cols: [{ label: 'Line', w: 40 }, { label: 'Description · item', w: 290 }, { label: 'Make', w: 90 }, { label: 'Unit', w: 45 }, { label: 'Per unit', w: 60, al: 'r' }, { label: 'BOQ qty', w: 75, al: 'r' }, { label: 'Estimate', w: 80, al: 'r' }, { label: 'Indented so far', w: 89, al: 'r' }],
      rows: rs.map(function (r) { return r.head ? [{ t: r.ln, b: true }, { t: r.desc, b: true }, '', r.unit, '', { t: r.qty ? ERP.num(r.qty) : 'RA', b: true }, { t: n(r.est), b: true }, n(r.ind)] : [r.ln, '   ' + r.desc, r.make, r.unit, n(r.iq), n(r.qty), n(r.est), n(r.ind)]; }), empty: 'The BOQ is not prepared yet.' });
    doc.footer(P.pageFoot('AJ Power Solutions · ' + (f.no || 'BOQ') + ' · ' + x.name));
    return doc.blob();
  };
  SCR.boqXlsx = function (S, id) {
    var x = S.projects[id], f = SCR.boqFacts(S, id), rs = boqRowsOf(S, id), T = function (v, s) { return { v: v, s: s || 'data' }; };
    var head = [[T('AJ Power Solutions — ' + (f.no || 'BOQ') + ' · ' + x.name, 'title')], [T('Against work order ' + (x.clientWo || x.wo) + ' · as on ' + ERP.d(ERP.TODAY, true), 'sub')], [],
      [T('Status', 'bold'), T(f.status)], [T('Prepared by', 'bold'), T(f.by)], [T('Level 1 (GM)', 'bold'), T(f.l1)], [T('Level 2 (Management)', 'bold'), T(f.l2)], [T('Allowance over estimate', 'bold'), T(f.allow)], []];
    var at = head.length, body = rs.map(function (r) { var z = r.head ? 'bold' : 'data'; return [T(r.ln, z), T(r.head ? r.desc : '   ' + r.desc, z), T(r.make || '', z), T(r.unit, z), T(r.head ? '' : r.iq, z), T(r.qty || (r.head ? 'RA' : 0), z), T(r.est || 0, z), T(r.ind || 0, z)]; });
    return G.XL.write([{ name: 'BOQ', headAt: at, widths: [8, 60, 16, 8, 10, 12, 12, 14], rows: head.concat([['Line', 'Description · item', 'Make', 'Unit', 'Per unit', 'BOQ qty', 'Estimate', 'Indented so far'].map(function (h) { return T(h, 'head'); })], body) }]);
  };
  SCR.woDocs = function (ctx, id) { var x = ctx.S.projects[id], nm = 'Work order ' + (x.clientWo || x.wo) + ' - ' + x.name, m = ctx.money('contract'); return [['Work order · PDF', function () { SCR.saveFile(ctx, nm, SCR.woPdf(ctx.S, id, m), '.pdf'); }], ['Work order · Excel', function () { SCR.saveFile(ctx, nm, SCR.woXlsx(ctx.S, id, m), '.xlsx'); }]]; };
  SCR.boqDocs = function (ctx, id) { var x = ctx.S.projects[id], nm = (ctx.S.boqs[id].no || 'BOQ') + ' - ' + x.name; return [['BOQ · PDF', function () { SCR.saveFile(ctx, nm, SCR.boqPdf(ctx.S, id), '.pdf'); }], ['BOQ · Excel', function () { SCR.saveFile(ctx, nm, SCR.boqXlsx(ctx.S, id), '.xlsx'); }]]; };
  SCR.BoqPopup = function (p) {
    var ctx = UI.use(), S = ctx.S, b = S.boqs[p.project], x = S.projects[p.project];
    if (!x) return null;
    var edit = ctx.role === 'PLAN' && ['none', 'draft', 'returned'].indexOf(b.status) >= 0;
    return html`<${UI.Modal} full=${true} title=${(edit ? 'Prepare ' : '') + (b.no || 'a new BOQ')} sub=${x.name + ' · ' + S.clients[x.client].name + ' · against work order ' + (x.clientWo || x.wo)} onClose=${p.onClose} foot=${!edit && b.status !== 'none' ? html`<${SCR.DocMenu} kind="" label="Download the BOQ" items=${SCR.boqDocs(ctx, p.project)} /><span className="sp"></span><${UI.Btn} onClick=${p.onClose}>Close</${UI.Btn}>` : null}><${SCR.Boq} project=${p.project} inPopup=${true} /></${UI.Modal}>`;
  };
  SCR.Boq = function (p) {
    var ctx = UI.use(), S = ctx.S, id = p.project, b = S.boqs[id], x = S.projects[id], wo = S.wo[id] || [];
    var edit = ctx.role === 'PLAN' && ['none', 'draft', 'returned'].indexOf(b.status) >= 0;
    var init = function () { var c = {}, e = {}; wo.forEach(function (w) { c[w.ln] = (b.comps && b.comps[w.ln] ? b.comps[w.ln] : []).map(function (r) { return { item: r.item, iq: String(r.iq), manual: !!r.manual, est: String(r.est || ''), make: r.make || '' }; }); if (!c[w.ln].length) c[w.ln] = [{ item: '', iq: '1', manual: false, est: '', make: '' }]; e[w.ln] = (b.estLine && b.estLine[w.ln] != null && b.estLine[w.ln] !== 0) ? String(b.estLine[w.ln]) : ''; }); return { comps: c, estLine: e, off: (b.off || []).slice(), policy: Object.assign({}, ERP.policy(b)) }; };
    var fS = useState(init), f = fS[0], set = function (o) { fS[1](Object.assign({}, f, o)); };
    var addS = useState(null), sendS = useState(false);
    if (!x) return html`<${UI.Empty} title="No such site" />`;
    if (!wo.length) return html`<${UI.Banner} tone="info" act=${ctx.role === 'PLAN' ? html`<${UI.Btn} kind="pri" onClick=${function () { ctx.nav('woForm', { project: id }); }}>Enter the work order</${UI.Btn}>` : null}>${x.name + ' has no work order yet, so there is nothing to build a BOQ from.'}</${UI.Banner}>`;
    var pj = ERP.proj(S, id), money = ctx.money('contract'), comps = b.status === 'none' ? [] : ERP.boqComps(S, id);
    var setComp = function (ln, j, o) { var c = Object.assign({}, f.comps); c[ln] = c[ln].map(function (r, k) { return k === j ? Object.assign({}, r, o) : r; }); set({ comps: c }); };
    var itemOpts = Object.keys(ERP.ITEMS).map(function (k) { return [k, k + ' · ' + ERP.ITEMS[k].name]; });
    var ready = wo.filter(function (w) { return f.off.indexOf(w.ln) >= 0 || (f.comps[w.ln].some(function (r) { return r.item; }) && (!w.qty || Number(f.estLine[w.ln]) > 0)); }).length;
    var save = function (submit) { ctx.act(function (N) { var m = ERP.saveBoq(N, ctx.uid, id, f, submit); if (submit) ctx.later(function () { ctx.nav('site', { id: id, tab: 'boq' }); }); return m; }); };
    var words = { none: ['Not started', 'neutral'], draft: ['Draft', 'attention'], returned: ['Sent back', 'stopped'], pending: ['With approval', 'info'], approved: pj.overLines ? ['Approved · ' + pj.overLines + ' items past the limit', 'stopped'] : ['Approved · locked', 'done'] }[b.status];
    return html`<${R.Fragment}>
      <div className="gap"><${UI.Tag} tone=${words[1]}>${words[0]}</${UI.Tag}><span className="muted">${(b.no || 'New BOQ') + ' · ' + x.name + ' · ' + S.clients[x.client].name}</span><span className="sp" style=${{ flex: 1 }}></span>
        ${ctx.role === 'PLAN' && b.status === 'approved' ? html`<${UI.Btn} onClick=${function () { ctx.nav('amend', { project: id }); }}>Amend</${UI.Btn}>` : null}
        ${p.inPopup ? null : html`<${UI.Btn} kind="sm" onClick=${function () { ctx.nav('site', { id: id }); }}>Site details</${UI.Btn}>`}</div>
      ${b.status === 'returned' ? html`<${UI.Banner} tone="bad"><b>Sent back:</b> ${b.returnNote || ''}</${UI.Banner}>` : null}
      <${UI.Tiles} items=${[{ label: 'prepared', value: ready }, { label: 'still to prepare', value: wo.length - ready, tone: wo.length - ready ? 'attention' : '' }, { label: 'work order lines', value: wo.length }, { label: 'item lines', value: ERP.sum(Object.keys(f.comps), function (ln) { return f.off.indexOf(Number(ln)) >= 0 ? 0 : f.comps[ln].filter(function (r) { return r.item; }).length; }) }]} />
      ${b.status === 'pending' ? html`<${UI.Banner} tone="info">With approval — it cannot be changed until it is approved or sent back.</${UI.Banner}>` : null}
      ${ERP.amendPending(S, id) ? html`<${UI.Banner} tone="info" act=${html`<${UI.Btn} kind="sm" onClick=${function () { ctx.openAp('AMEND:' + ERP.amendPending(S, id).id); }}>Open it</${UI.Btn}>`}>${ERP.amendPending(S, id).id + ' raising ' + ERP.amendPending(S, id).lines.length + (ERP.amendPending(S, id).lines.length === 1 ? ' line' : ' lines') + ' is with ' + ERP.desk(S, 'AMEND', ERP.amendPending(S, id)).who.map(function (u) { return ERP.uname(S, u); }).join(' or ') + ' to sign. The limits below change once it is signed.'}</${UI.Banner}>` : null}
      ${b.status === 'approved' && pj.overLines && !ERP.amendPending(S, id) ? html`<${UI.Banner} tone="bad">${pj.overLines + (pj.overLines === 1 ? ' item has' : ' items have') + ' been indented past the limit. Amend the lines whose scope really grew.'}</${UI.Banner}>` : null}
      <${UI.Card} title="Can the site ask for more than the estimate on a PRN?" sub=${edit ? 'Chosen now, agreed when the BOQ is sent for approval' : 'Agreed when it was sent for approval'}><${PolicyPicker} value=${f.policy} set=${function (v) { set({ policy: v }); }} ro=${!edit} /></${UI.Card}>
      <${UI.Card} title="BOQ (bill of quantities)" sub="Item qty is how many go into one unit of the work-order line — BOQ qty follows from it. The estimate is yours to type; the items follow it unless you type one of theirs." flush=${true}
        act=${edit ? html`<span className="tb-n">${ready + ' of ' + wo.length + ' lines ready'}</span>` : null}>
        <div className="tw"><table className="bq"><thead><tr><th style=${{ width: '58px' }}>Sl no</th><th style=${{ width: '104px' }}>Item code</th><th style=${{ minWidth: '300px' }}>Description</th><th style=${{ width: '70px' }}>Unit</th><th className="r" style=${{ width: '92px' }}>Item qty</th><th className="r" style=${{ width: '100px' }}>BOQ qty</th><th className="r" style=${{ width: '110px' }}>Estimate</th>${edit ? html`<th style=${{ width: '140px' }}>Make</th><th style=${{ width: '44px' }}></th>` : html`<th style=${{ width: '120px' }}>Make</th><th className="r" style=${{ width: '110px' }}>Indented</th>`}</tr></thead>
          <tbody>${wo.map(function (w) {
            var off = f.off.indexOf(w.ln) >= 0, ra = !w.qty, q = ERP.woQty(S, id, w), rows = [];
            if (edit) {
              var cs = f.comps[w.ln], ok = cs.some(function (r) { return r.item; }) && (ra || Number(f.estLine[w.ln]) > 0);
              rows.push(html`<tr key=${'w' + w.ln} className=${'wo-row ' + (off ? 'off' : '')}><td className="sn"><b>${w.ln}</b></td><td></td><td><b>${w.desc}</b><small>${off ? 'Taken off the BOQ' : 'Work-order line · '}${off ? null : ok ? html`<span>${cs.filter(function (r) { return r.item; }).length + (cs.filter(function (r) { return r.item; }).length === 1 ? ' item' : ' items')}</span>` : html`<span className="warn-t" style=${{ fontWeight: 600 }}>${cs.some(function (r) { return r.item; }) ? 'Needs an estimate' : 'Needs an item'}</span>`}</small></td><td>${w.unit}</td><td></td><td className="r mono"><b>${qtyRa(q)}</b></td>
                <td>${off ? null : html`<input className="inp num" value=${f.estLine[w.ln]} placeholder=${ra ? 'RA' : ''} inputMode="decimal" aria-label=${'Estimate for work-order line ' + w.ln} title=${ra ? 'RA, rate only: no estimate is needed' : 'Typed by hand; the items below follow it'} onChange=${function (e) { var el = Object.assign({}, f.estLine); el[w.ln] = num(e.target.value); set({ estLine: el }); }} />`}</td><td></td>
                <td><button type="button" className="btn sm ghost" aria-label=${(off ? 'Put back line ' : 'Take line ') + w.ln + (off ? '' : ' off the BOQ')} title=${off ? 'Put it back on the BOQ' : 'Take this line off the BOQ'} onClick=${function () { set({ off: off ? f.off.filter(function (n) { return n !== w.ln; }) : f.off.concat([w.ln]) }); }}>${off ? 'Back' : html`<${UI.Icon} name="x" size=${14} />`}</button></td></tr>`);
              if (!off) {
                cs.forEach(function (r, j) {
                  var it = ERP.ITEMS[r.item], est = r.manual ? r.est : ra && !Number(f.estLine[w.ln]) ? '' : String(Math.round((Number(r.iq) || 0) * (Number(f.estLine[w.ln]) || 0) * 1000) / 1000);
                  rows.push(html`<tr key=${w.ln + '-' + j} className="kid"><td className="sn">${w.ln + String.fromCharCode(97 + j)}</td><td>${r.item ? html`<span className="code">${r.item}</span>` : html`<span className="muted">—</span>`}</td>
                    <td><span className="gap" style=${{ flexWrap: 'nowrap' }}><select className="inp" value=${r.item} aria-label=${'Item for line ' + w.ln + String.fromCharCode(97 + j)} onChange=${function (e) { if (e.target.value === '+new') { addS[1]({ ln: w.ln, j: j, f: { cat: 'Cables', name: '', unit: 'nos', gst: '18', hsn: '', type: 'BILLABLE', makes: '', rate: '' } }); return; } var nit = ERP.ITEMS[e.target.value]; setComp(w.ln, j, { item: e.target.value, make: nit ? nit.make : '' }); }}><option value="">Choose the item…</option>${itemOpts.map(function (o) { return html`<option key=${o[0]} value=${o[0]}>${o[1]}</option>`; })}<option value="+new">+ Not in the list — add it to the item master…</option></select></span></td>
                    <td>${it ? it.unit : html`<span className="muted">—</span>`}</td>
                    <td><input className="inp num" value=${r.iq} inputMode="decimal" aria-label="Item qty per unit of the work-order line" title="How many go into one unit of the work-order line" onChange=${function (e) { setComp(w.ln, j, { iq: num(e.target.value) }); }} /></td>
                    <td className="r mono calc">${ra ? 'RA' : ((Number(r.iq) || 0) * q).toLocaleString('en-IN', { maximumFractionDigits: 3 })}</td>
                    <td><input className=${'inp num ' + (r.manual ? 'man' : '')} value=${est} placeholder=${ra ? 'RA' : ''} inputMode="decimal" aria-label="Estimate for this item" title=${r.manual ? 'Typed by hand for this item' : 'Follows the line estimate × item qty — type to set it by hand'} onChange=${function (e) { setComp(w.ln, j, { manual: true, est: num(e.target.value) }); }} /></td>
                    <td><select className="inp" value=${r.make} aria-label="Make" onChange=${function (e) { setComp(w.ln, j, { make: e.target.value }); }}><option value="">Any make</option>${(it && it.makes ? it.makes : []).map(function (m) { return html`<option key=${m} value=${m}>${m}</option>`; })}</select></td>
                    <td><button type="button" className="btn sm ghost" aria-label="Remove this item" title="Remove this item" onClick=${function () { var c = Object.assign({}, f.comps); c[w.ln] = c[w.ln].filter(function (_, k) { return k !== j; }); if (!c[w.ln].length) c[w.ln] = [{ item: '', iq: '1', manual: false, est: '', make: '' }]; set({ comps: c }); }}><${UI.Icon} name="x" size=${14} /></button></td></tr>`);
                });
                rows.push(html`<tr key=${'add' + w.ln} className="kid addrow"><td></td><td colSpan="8"><button type="button" className="btn link" onClick=${function () { var c = Object.assign({}, f.comps); c[w.ln] = c[w.ln].concat([{ item: '', iq: '1', manual: false, est: '', make: '' }]); set({ comps: c }); }}>${'+ Add an item to line ' + w.ln}</button></td></tr>`);
              }
            } else {
              var mine = comps.filter(function (c) { return c.ln === w.ln; }), wl = ERP.boqLines(S, id).filter(function (l) { return l.ln === w.ln; })[0];
              rows.push(html`<tr key=${'w' + w.ln} className="wo-row"><td className="sn"><b>${w.ln}</b></td><td></td><td><b>${w.desc}</b><small>${(b.off || []).indexOf(w.ln) >= 0 ? 'Not on the BOQ' : mine.length + (mine.length === 1 ? ' item' : ' items') + (ERP.amendSum(S, id, w.ln) ? ' · amended ' + (ERP.amendSum(S, id, w.ln) > 0 ? '+' : '') + ERP.amendSum(S, id, w.ln) : '')}</small></td><td>${w.unit}</td><td></td><td className="r mono"><b>${qtyRa(q)}</b></td><td className="r mono">${ra ? 'RA' : (wl ? wl.est : 0).toLocaleString('en-IN')}</td><td></td><td className="r mono">${wl && b.status === 'approved' ? (Math.round(wl.ind * 1000) / 1000).toLocaleString('en-IN') : ''}</td></tr>`);
              mine.forEach(function (c) { rows.push(html`<tr key=${w.ln + c.sub} className="kid"><td className="sn">${w.ln + c.sub}</td><td><span className="code">${c.item}</span></td><td>${ERP.iname(c.item)}</td><td>${ERP.ITEMS[c.item].unit}</td><td className="r mono">${c.iq}</td><td className="r mono">${c.ra ? 'RA' : c.boqQty.toLocaleString('en-IN', { maximumFractionDigits: 3 })}</td><td className="r mono">${c.ra ? 'RA' : c.est.toLocaleString('en-IN', { maximumFractionDigits: 3 })}</td><td>${c.make || 'Any'}</td><td className=${'r mono ' + (c.over ? 'bad-t' : '')}>${b.status === 'approved' ? c.ind.toLocaleString('en-IN') + (c.over ? ' · over' : '') : ''}</td></tr>`); });
            }
            return rows;
          })}</tbody></table></div>
      </${UI.Card}>
      ${b.chain ? html`<${UI.Card} title="Approval"><${UI.ChainView} S=${S} type="BOQ" doc=${Object.assign(b, { _p: id })} /></${UI.Card}>` : null}
      ${edit ? html`<div className="gap" style=${{ justifyContent: 'flex-end' }}><span className="muted" style=${{ flex: 1, minWidth: '220px' }}>${ready === wo.length ? 'Every work-order line is ready.' : (wo.length - ready) + ' lines still need an item or an estimate.'}${money ? ' Contract ' + ERP.money(pj.contract) + '.' : ''}</span>
          <${UI.Btn} onClick=${function () { save(false); }}>Save draft</${UI.Btn}><${UI.Btn} kind="pri" onClick=${function () { sendS[1](true); }}>Send for approval</${UI.Btn}></div>` : null}
      ${sendS[0] ? html`<${UI.Modal} title="Send the BOQ for approval" sub=${ERP.uname(S, x.gm) + ' (GM) signs first, then a different Management user.'} onClose=${function () { sendS[1](false); }}
          foot=${html`<span className="sp"></span><${UI.Btn} onClick=${function () { sendS[1](false); }}>Go back</${UI.Btn}><${UI.Btn} kind="pri" onClick=${function () { sendS[1](false); save(true); }}>Send</${UI.Btn}>`}>
          <${UI.KV} items=${[['Lines on the BOQ', (wo.length - f.off.length) + ' of ' + wo.length], ['Items', ERP.sum(Object.keys(f.comps), function (ln) { return f.off.indexOf(Number(ln)) >= 0 ? 0 : f.comps[ln].filter(function (r) { return r.item; }).length; })], ['Past the estimate', ERP.policyText({ policy: f.policy })]]} />
          <h3 style=${{ fontSize: '15px', margin: '14px 0 8px' }}>Can the site ask for more than the estimate on a PRN?</h3><${PolicyPicker} value=${f.policy} set=${function (v) { set({ policy: v }); }} />
        </${UI.Modal}>` : null}
      ${addS[0] ? html`<${ItemModal} f=${addS[0].f} set=${function (v) { addS[1](v ? Object.assign({}, addS[0], { f: v }) : null); }} done=${function (code) { setComp(addS[0].ln, addS[0].j, { item: code, make: ERP.ITEMS[code].make }); }} />` : null}
    </${R.Fragment}>`;
  };

  /* ---------------------------------------------------------------- amendments */
  var AmendHistory = function (p) {
    var ctx = UI.use(), S = ctx.S, b = S.boqs[p.id], by = {};
    (b.amends || []).forEach(function (a) { (by[a.id] = by[a.id] || []).push(a); });
    var ids = Object.keys(by).reverse(), reqs = (S.amendReqs || []).filter(function (a) { return a.project === p.id && a.status !== 'approved'; });
    var lineTxt = function (x) { var w = S.wo[p.id].filter(function (l) { return l.ln === x.ln; })[0]; return 'line ' + x.ln + ' ' + (x.qty > 0 ? '+' : '') + x.qty + ' ' + (w ? w.unit : '') + ' (' + x.from + ' → ' + x.to + ')'; };
    return html`<${UI.Card} title="Amendments" sub="Typed against work-order lines. The client’s contract quantities never change. Raising a line needs the GM’s signature." flush=${true}>
      ${reqs.length ? html`<div className="mini">${reqs.map(function (a) { var pend = a.status === 'pending'; return html`<div key=${a.id} className="mi" style=${{ cursor: 'pointer' }} onClick=${function () { ctx.openAp('AMEND:' + a.id); }}><span className="m"><b style=${{ whiteSpace: 'normal' }}>${a.id + ' · ' + a.lines.map(lineTxt).join(' · ')}</b><small>${ERP.d(a.on) + ' · ' + ERP.uname(S, a.by) + ' · “' + a.why + '”' + (pend ? ' · with ' + ERP.desk(S, 'AMEND', a).who.map(function (u) { return ERP.uname(S, u); }).join(' or ') : ' · sent back: ' + (a.returnNote || ''))}</small></span><${UI.Tag} tone=${pend ? 'info' : 'stopped'}>${pend ? 'Waiting for the GM' : 'Sent back'}</${UI.Tag}></div>`; })}</div>` : null}
      ${ids.length ? html`<div className="mini">${ids.map(function (k) { var a = by[k]; return html`<div key=${k} className="mi"><span className="m"><b style=${{ whiteSpace: 'normal' }}>${k + ' · ' + a.map(function (x) { var w = S.wo[p.id].filter(function (l) { return l.ln === x.ln; })[0]; return 'line ' + x.ln + ' ' + (x.qty > 0 ? '+' : '') + x.qty + ' ' + (w ? w.unit : '') + ' (' + x.from + ' → ' + x.to + ')'; }).join(' · ')}</b><small>${ERP.d(a[0].at) + ' · ' + ERP.uname(S, a[0].by) + (a[0].signedBy ? ' · signed by ' + ERP.uname(S, a[0].signedBy) : '') + ' · “' + a[0].why + '”'}</small></span><${UI.Tag} tone="done">${a[0].signedBy ? 'Signed' : 'Lowered'}</${UI.Tag}></div>`; })}</div>` : reqs.length ? null : html`<${UI.Empty} title="Never amended" />`}
    </${UI.Card}>`;
  };
  SCR.Amend = function (p) {
    var ctx = UI.use(), S = ctx.S, id = p.project, x = S.projects[id], b = S.boqs[id], cS = useState({}), wS = useState(''), shS = useState('changed');
    if (!x) return html`<${UI.Empty} title="No such site" />`;
    if (b.status !== 'approved') return html`<${UI.Banner} tone="info">${'Only an approved, locked BOQ can be amended. ' + (b.no || 'This BOQ') + ' is ' + { none: 'not started', draft: 'a draft', pending: 'with approval', returned: 'sent back' }[b.status] + '.'}</${UI.Banner}>`;
    var wait = ERP.amendPending(S, id);
    if (wait) return html`<${R.Fragment}><${UI.Banner} tone="info" act=${html`<${UI.Btn} kind="sm" onClick=${function () { ctx.openAp('AMEND:' + wait.id); }}>Open ${wait.id}</${UI.Btn}>`}>${wait.id + ' is with ' + ERP.desk(S, 'AMEND', wait).who.map(function (u) { return ERP.uname(S, u); }).join(' or ') + ' to sign. Another amendment can be typed once it is signed or sent back.'}</${UI.Banner}><${AmendHistory} id=${id} /></${R.Fragment}>`;
    var prev = ERP.amendPreview(S, id, cS[0]), changed = prev.filter(function (r) { return r.by; }), up = changed.some(function (r) { return r.by > 0; });
    var gmName = (function () { var g = x.gm && S.users[x.gm] && S.users[x.gm].active ? x.gm : null; return g ? ERP.uname(S, g) : 'Management'; })();
    var show = shS[0] === 'changed' && changed.length ? changed : prev;
    return html`<${R.Fragment}>
      <${UI.Banner} tone="info">${'“Change by” is the only column you type. BOQ qty and the estimate follow from it, for every item on the line. The client’s contract quantity is kept as signed. Raising a line goes to ' + gmName + ' to sign; lowering one is recorded at once.'}</${UI.Banner}>
      <${UI.Card} title=${'Amend ' + b.no} sub=${x.name + ' · ' + ERP.policyText(b)} flush=${true}
        act=${changed.length ? html`<${UI.Chips} items=${[{ label: 'Changed lines', n: changed.length, on: shS[0] === 'changed', go: function () { shS[1]('changed'); } }, { label: 'All lines', n: prev.length, on: shS[0] === 'all', go: function () { shS[1]('all'); } }]} />` : null}>
        <div className="tw"><table className="bq"><thead><tr><th style=${{ width: '58px' }}>Sl no</th><th style=${{ minWidth: '280px' }}>Description</th><th style=${{ width: '70px' }}>Unit</th><th className="r" style=${{ width: '110px' }}>Now</th><th className="r" style=${{ width: '120px' }}>Change by</th><th className="r" style=${{ width: '110px' }}>New qty</th><th className="r" style=${{ width: '130px' }}>Estimate → new</th><th className="r" style=${{ width: '110px' }}>Indented</th><th style=${{ width: '150px' }}></th></tr></thead>
          <tbody>${show.map(function (r) {
            var w = r.w, out = [html`<tr key=${'w' + w.ln} className="wo-row"><td className="sn"><b>${w.ln}</b></td><td><b>${w.desc}</b><small>${'contract ' + qtyRa(w.qty, w.unit) + (ERP.amendSum(S, id, w.ln) ? ' · amended ' + ERP.amendSum(S, id, w.ln) + ' so far' : '')}</small></td><td>${w.unit}</td><td className="r mono">${qtyRa(r.from)}</td>
              <td><input className="inp num" value=${cS[0][w.ln] || ''} placeholder="0" inputMode="decimal" aria-label=${'Change line ' + w.ln + ' by'} onChange=${function (e) { var c = Object.assign({}, cS[0]); c[w.ln] = e.target.value.replace(/[^0-9.\-]/g, ''); cS[1](c); }} /></td>
              <td className=${'r mono ' + (r.by ? 'warn-t' : '')}>${r.by ? qtyRa(r.to) : ''}</td><td></td><td></td><td>${r.by && r.to <= 0 ? html`<${UI.Tag} tone="stopped">${r.from === 0 ? 'RA · nothing to cut' : 'Leaves nothing'}</${UI.Tag}>` : null}</td></tr>`];
            r.items.forEach(function (it, j) { var bad = r.by && it.over > 0.0005; out.push(html`<tr key=${w.ln + '-' + j} className="kid"><td className="sn">${w.ln + String.fromCharCode(97 + j)}</td><td>${ERP.iname(it.item)}<small>${'item qty ' + it.iq}</small></td><td>${ERP.ITEMS[it.item].unit}</td><td className="r mono">${(it.iq * r.from).toLocaleString('en-IN')}</td><td></td><td className="r mono">${r.by ? it.boqQty.toLocaleString('en-IN', { maximumFractionDigits: 3 }) : ''}</td><td className="r mono">${r.by ? (it.est - it.iq * r.by).toLocaleString('en-IN') + ' → ' + it.est.toLocaleString('en-IN', { maximumFractionDigits: 3 }) : it.est.toLocaleString('en-IN', { maximumFractionDigits: 3 })}</td><td className="r mono">${it.ind.toLocaleString('en-IN')}</td><td>${bad ? html`<${UI.Tag} tone="attention">${'Over by ' + ERP.q(it.over, it.item)}</${UI.Tag}>` : null}</td></tr>`); });
            return out;
          })}</tbody></table></div>
      </${UI.Card}>
      <div className="form" style=${{ maxWidth: '760px', gridTemplateColumns: '1fr' }}><${UI.Field} label="Why (required — it goes into the BOQ’s history)"><${UI.Area} value=${wS[0]} onChange=${wS[1]} /></${UI.Field}></div>
      <div className="gap" style=${{ justifyContent: 'flex-end' }}><span className="muted" style=${{ flex: 1, minWidth: '200px' }}>${changed.length ? changed.length + (changed.length === 1 ? ' line changes' : ' lines change') + (up ? '. It goes to ' + gmName + ' to sign; the limit goes up once signed.' : '. Lowering only — recorded at once.') : 'Type a change against at least one line.'}</span><${UI.Btn} onClick=${function () { ctx.back(); }}>Cancel</${UI.Btn}>
        <${UI.Btn} kind="pri" disabled=${!changed.length} onClick=${function () { ctx.act(function (N) { var m = ERP.saveAmend(N, ctx.uid, id, cS[0], wS[0]); ctx.later(function () { ctx.nav('site', { id: id, tab: 'amend' }); }); return m; }); }}>${up ? 'Send to ' + gmName : 'Record the amendment'}</${UI.Btn}></div>
      <${AmendHistory} id=${id} />
    </${R.Fragment}>`;
  };

  /* ---------------------------------------------------------------- clients, stores, item master */
  SCR.Clients = function () {
    var ctx = UI.use(), S = ctx.S, fS = useState(null), br = ctx.branch && ctx.branch !== 'ALL' ? ctx.branch : null;
    var ids = Object.keys(S.clients).filter(function (k) { return !br || S.clients[k].branch === br; });
    return html`<${R.Fragment}>
      ${ctx.role === 'PLAN' ? html`<div><${UI.Btn} kind="pri" icon="plus" onClick=${function () { fS[1]({ name: '', branch: br || 'HYD', gstin: '', contact: '', phone: '', address: '' }); }}>Add a client</${UI.Btn}></div>` : null}
      <${UI.Card} flush=${true} foot=${'Who the work is for. One client belongs to one branch' + (br ? ' — showing ' + S.branches[br].name + '; choose All branches at the top to see every client.' : '.') + ' The branch can be corrected until the client has its first site.'}>
        <${UI.Table} cols=${[{ k: 'n', label: 'Client', sub: 'who' }, { k: 'b', label: 'Branch', render: function (r) { return ctx.role === 'PLAN' && !r._used ? html`<select className="inp" style=${{ width: '140px' }} value=${r._b} aria-label=${'Branch of ' + r.n} onChange=${function (e) { ctx.act(function (N) { return ERP.setClientBranch(N, ctx.uid, r._key, e.target.value); }); }}>${Object.keys(S.branches).map(function (k) { return html`<option key=${k} value=${k}>${S.branches[k].name}</option>`; })}</select>` : S.branches[r._b].name; } }, { k: 'p', label: 'Sites' }, { k: 'g', label: 'GSTIN', kind: 'code' }, { k: 'a', label: 'Address' }]}
          rows=${ids.map(function (k) { var c = S.clients[k], ps = Object.keys(S.projects).filter(function (p) { return S.projects[p].client === k; }); return { n: c.name, who: [c.contact, c.phone].filter(Boolean).join(' · '), _b: c.branch, _used: ps.length > 0, p: ps.map(function (p) { return S.projects[p].name; }).join(', ') || 'No site yet', g: c.gstin || '—', a: c.address || c.city || '—', _key: k }; })} minw=${760} />
      </${UI.Card}>
      ${fS[0] ? html`<${ClientModal} f=${fS[0]} set=${fS[1]} />` : null}
    </${R.Fragment}>`;
  };
  SCR.Stores = function () {
    var ctx = UI.use(), S = ctx.S, fS = useState(null), br = ctx.branch && ctx.branch !== 'ALL' ? ctx.branch : null;
    var ids = Object.keys(S.stores).filter(function (k) { return !br || S.stores[k].branch === br; });
    var f = fS[0], set = function (o) { fS[1](Object.assign({}, f, o)); };
    return html`<${R.Fragment}>
      ${ctx.role === 'PLAN' ? html`<div><${UI.Btn} kind="pri" icon="plus" onClick=${function () { fS[1]({ name: '', branch: br || 'HYD', location: '', keeper: '' }); }}>New store</${UI.Btn}></div>` : null}
      <${UI.Card} flush=${true} foot="Branch warehouses. Material lands here against a purchase order and moves out on a challan."><${UI.Table} cols=${[{ k: 'n', label: 'Store', sub: 'l' }, { k: 'b', label: 'Branch' }, { k: 'k', label: 'Storekeeper' }, { k: 'st', label: 'Stock', al: 'r' }]}
        rows=${ids.map(function (k) { var s = S.stores[k], lines = k === 'STORE' ? Object.keys(S.store.on).filter(function (it) { return S.store.on[it] > 0; }).length : 0; return { n: s.name, l: s.location || '', b: S.branches[s.branch].name, k: s.keeper ? ERP.uname(S, s.keeper) : 'No keeper yet', kTone: s.keeper ? '' : 'warn', st: lines ? lines + ' item lines' : 'empty', _key: k }; })} empty="No stores in this branch yet." /></${UI.Card}>
      ${f ? html`<${UI.Modal} title="New store" sub="A branch warehouse — no client, no work order" onClose=${function () { fS[1](null); }} foot=${html`<span className="sp"></span><${UI.Btn} onClick=${function () { fS[1](null); }}>Cancel</${UI.Btn}><${UI.Btn} kind="pri" onClick=${function () { var r = ctx.act(function (N) { return ERP.addStore(N, ctx.uid, f); }); if (r !== undefined) fS[1](null); }}>Add the store</${UI.Btn}>`}>
        <div className="form"><${UI.Field} label="Store name"><${UI.Inp} value=${f.name} onChange=${function (v) { set({ name: v }); }} placeholder="e.g. Central Store — Pune" /></${UI.Field}><${UI.Field} label="Branch"><${UI.Sel} value=${f.branch} onChange=${function (v) { set({ branch: v }); }} options=${Object.keys(S.branches).map(function (k) { return [k, S.branches[k].name]; })} /></${UI.Field}><${UI.Field} label="Location"><${UI.Inp} value=${f.location} onChange=${function (v) { set({ location: v }); }} /></${UI.Field}><${UI.Field} label="Storekeeper"><${UI.Sel} blank="Not yet" value=${f.keeper} onChange=${function (v) { set({ keeper: v }); }} options=${users(S, ['STORE'])} /></${UI.Field}></div>
      </${UI.Modal}>` : null}
    </${R.Fragment}>`;
  };
  var ItemModal = function (p) {
    var ctx = UI.use(), f = p.f, set = function (o) { p.set(Object.assign({}, f, o)); }, sim = ERP.similarItems(f.name), money = ctx.money('stock') || ctx.money('purchase');
    return html`<${UI.Modal} title="Add an item to the master" sub="The code is allocated from the category — nobody types one" onClose=${function () { p.set(null); }}
      foot=${html`<span className="sp"></span><${UI.Btn} onClick=${function () { p.set(null); }}>Cancel</${UI.Btn}><${UI.Btn} kind="pri" onClick=${function () { var r = ctx.act(function (N) { var code = ERP.addItem(N, ctx.uid, f); ctx.later(function () { if (p.done) p.done(code); }); return code + ' added to the item master.'; }); if (r !== undefined) p.set(null); }}>Add the item</${UI.Btn}>`}>
      <div className="form">
        <${UI.Field} label="Category"><${UI.Sel} value=${f.cat} onChange=${function (v) { set({ cat: v }); }} options=${ERP.CATS.map(function (c) { return [c, c + ' · ' + ERP.CAT_CODE[c] + '-0000']; })} /></${UI.Field}>
        <${UI.Field} label="Item name"><${UI.Inp} value=${f.name} onChange=${function (v) { set({ name: v }); }} placeholder="e.g. Cable tie 300 mm" /></${UI.Field}>
        <${UI.Field} label="Unit"><${UI.Sel} value=${f.unit} onChange=${function (v) { set({ unit: v }); }} options=${[['nos', 'nos'], ['m', 'm'], ['kg', 'kg'], ['set', 'set'], ['lot', 'lot']]} /></${UI.Field}>
        <${UI.Field} label="Type"><${UI.Sel} value=${f.type} onChange=${function (v) { set({ type: v }); }} options=${[['BILLABLE', 'Billable — billed to the client'], ['CONSUMABLE', 'Consumable — used up on site']]} /></${UI.Field}>
        <${UI.Field} label="GST %"><${UI.Inp} num=${true} value=${f.gst} onChange=${function (v) { set({ gst: num(v) }); }} /></${UI.Field}>
        <${UI.Field} label="HSN"><${UI.Inp} value=${f.hsn} onChange=${function (v) { set({ hsn: v }); }} /></${UI.Field}>
        <${UI.Field} label="Makes" hint="Separate with commas"><${UI.Inp} value=${f.makes} onChange=${function (v) { set({ makes: v }); }} placeholder="e.g. Hex, Comet" /></${UI.Field}>
        ${money ? html`<${UI.Field} label="Store rate (₹)"><${UI.Inp} num=${true} value=${f.rate} onChange=${function (v) { set({ rate: num(v) }); }} /></${UI.Field}>` : null}
      </div>
      ${sim.length ? html`<${UI.Banner} tone="warn"><b>It may already be in the master.</b> ${'These look like the same thing written differently: ' + sim.map(function (k) { return k + ' — ' + ERP.ITEMS[k].name; }).join('; ') + '. The same name exactly is refused.'}</${UI.Banner}>` : null}
    </${UI.Modal}>`;
  };
  SCR.Items = function () {
    var ctx = UI.use(), fS = useState(null), money = ctx.money('stock') || ctx.money('purchase'), can = ctx.role === 'STORE' || ctx.role === 'PLAN';
    var cols = [{ k: 'c', label: 'Code', kind: 'code' }, { k: 'n', label: 'Item', sub: 'mk' }, { k: 'cat', label: 'Category' }, { k: 'u', label: 'Unit' }, { k: 'ty', label: 'Type' }, { k: 'g', label: 'GST', al: 'r' }, { k: 'h', label: 'HSN' }].concat(money ? [{ k: 'r', label: 'Store rate', al: 'r' }] : []);
    return html`<${R.Fragment}>
      ${can ? html`<div><${UI.Btn} kind="pri" icon="plus" onClick=${function () { fS[1]({ cat: 'Cables', name: '', unit: 'nos', gst: '18', hsn: '', type: 'BILLABLE', makes: '', rate: '' }); }}>Add an item</${UI.Btn}></div>` : html`<${UI.Banner} tone="info">Planning and the Store keep the item master. Ask them to add an item you need.</${UI.Banner}>`}
      <${UI.Card} flush=${true} foot="One item, one code — the duplicate check lives here."><${UI.Table} cols=${cols} rows=${Object.keys(ERP.ITEMS).map(function (k) { var i = ERP.ITEMS[k]; return { c: k, n: i.name, mk: (i.makes || [i.make]).filter(Boolean).join(', '), cat: i.cat || '—', u: i.unit, ty: i.type === 'CONSUMABLE' ? 'Consumable' : 'Billable', g: (i.gst || 18) + '%', h: i.hsn || '—', r: ERP.inr(i.rate), _key: k }; })} minw=${760} /></${UI.Card}>
      ${fS[0] ? html`<${ItemModal} f=${fS[0]} set=${fS[1]} />` : null}
    </${R.Fragment}>`;
  };
})(window);
