/* AJ Power ERP prototype — Report center.
   Each report knows which roles may open it; money columns are dropped for
   roles that may not see that kind of money. */
(function (G) {
  var ERP = G.ERP, I = ERP.ITEMS;
  var M = function (n) { return ERP.money(n); };
  var col = function (k, label, o) { return Object.assign({ k: k, label: label, al: '', money: null, kind: 'text' }, o || {}); };
  var within = function (iso, f) { if (!iso) return false; if (!f.period || f.period === 'all') return true; return ERP.days(iso, ERP.TODAY) <= Number(f.period); };
  /* a from / to range as well as the older period choice */
  var dated = function (iso, f) { return within(iso, f) && (!f.from || iso >= f.from) && (!f.to || iso <= f.to); };
  var projs = function (S, uid, f) { var sc = ERP.scope(S, uid); return f.project && f.project !== 'ALL' ? sc.filter(function (p) { return p === f.project; }) : sc; };
  var placeOk = function (S, uid, place) { var r = ERP.role(S, uid); if (place === 'STORE') return ['MGMT', 'GM', 'STORE', 'PROC'].indexOf(r) >= 0; return ERP.scope(S, uid).indexOf(place) >= 0; };

  ERP.REPORT_AREAS = ['Projects and money', 'Material at site', 'Store and stock', 'Buying', 'Billing and claims'];
  var ALL = ['MGMT', 'GM', 'PM', 'PLAN', 'SITE', 'STORE', 'PROC', 'BILL'];

  ERP.REPORTS = [
    { id: 'portfolio', area: 'Projects and money', title: 'Project status', desc: 'Every project: stage, health, material, billing, margin and open issues.', roles: ['MGMT', 'GM', 'PM', 'PLAN', 'BILL'], filters: [],
      run: function (S, uid, f) {
        var iss = ERP.issues(S), ps = projs(S, uid, f).map(function (p) { var x = ERP.proj(S, p), h = ERP.health(S, p, iss); x.h = h; x.iss = iss.filter(function (i) { return i.project === p; }).length; x.finish = S.projects[p].finish; return x; });
        return { tiles: [{ label: 'Projects', value: ps.length, sub: ps.filter(function (p) { return p.live; }).length + ' with material moving' }, { label: 'Contract value', value: M(ERP.sum(ps, function (p) { return p.contract; })), money: 'contract' }, { label: 'Billed', value: M(ERP.sum(ps, function (p) { return p.billed; })), money: 'billing' }, { label: 'Margin so far', value: M(ERP.sum(ps, function (p) { return p.margin; })), money: 'cost', tone: ERP.sum(ps, function (p) { return p.margin; }) < 0 ? 'stopped' : 'done' }, { label: 'Delayed', value: ps.filter(function (p) { return p.h.key === 'late'; }).length, tone: 'stopped' }],
          cols: [col('name', 'Project', { sub: 'client' }), col('health', 'Health', { kind: 'tag' }), col('stage', 'Stage'), col('ind', 'Material indented', { kind: 'bar' }), col('site', 'At site', { kind: 'bar' }), col('contract', 'Contract', { al: 'r', money: 'contract' }), col('billed', 'Billed', { al: 'r', money: 'billing' }), col('cost', 'Cost', { al: 'r', money: 'cost' }), col('margin', 'Margin', { al: 'r', money: 'cost' }), col('iss', 'Issues', { al: 'r' }), col('finish', 'Finish')],
          rows: ps.map(function (p) { return { name: p.name, client: p.client, health: [p.h.label, p.h.tone], stage: ERP.STAGE[p.stage], ind: [p.indPct, p.indPct + '% of BOQ'], site: [p.sitePct, p.sitePct + '%'], contract: M(p.contract), billed: M(p.billed), cost: p.live ? M(p.cost) : '—', margin: p.live ? M(p.margin) : '—', marginTone: p.margin < 0 ? 'bad' : 'good', iss: p.iss || '—', finish: ERP.d(p.finish, true), _go: ['project', { id: p.id }] }; }),
          foot: 'Material indented and at site are shares of the contract value at work-order rates.' };
      } },
    { id: 'pl', area: 'Projects and money', title: 'Profit and loss', desc: 'Billed against cost by project, and how both moved month by month.', roles: ['MGMT', 'GM'], filters: [],
      run: function (S, uid, f) {
        var ps = projs(S, uid, f).map(function (p) { return ERP.proj(S, p); }).filter(function (p) { return p.live; });
        var b = ERP.sum(ps, function (p) { return p.billed; }), c = ERP.sum(ps, function (p) { return p.cost; });
        var mon = ['May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct'], mi = ['05', '06', '07', '08', '09', '10'];
        var groups = mon.map(function (m, i) {
          var bill = ERP.sum(S.bills.filter(function (x) { return x.status === 'raised' && x.date && x.date.slice(5, 7) === mi[i] && ps.some(function (p) { return p.id === x.project; }); }), function (x) { return ERP.billValue(S, x); });
          var cost = ERP.sum(ps, function (p) { return p.cost * S.costCurve[i]; });
          return { label: m, values: [bill / 1e5, cost / 1e5] };
        });
        return { tiles: [{ label: 'Billed', value: M(b), sub: 'raised bills only' }, { label: 'Cost', value: M(c), sub: 'material, labour, other' }, { label: 'Gross margin', value: M(b - c), sub: ERP.pct(b - c, b) + '% of billed', tone: b - c < 0 ? 'stopped' : 'done' }, { label: 'Billable, not billed', value: M(ERP.sum(ps, function (p) { return p.billable; })), tone: 'attention' }],
          chart: { title: 'Billed and cost by month', unit: '₹ lakh', series: ['Billed', 'Cost'], groups: groups },
          cols: [col('name', 'Project'), col('billed', 'Billed', { al: 'r', money: 'billing' }), col('mat', 'Material', { al: 'r', money: 'cost' }), col('lab', 'Labour', { al: 'r', money: 'cost' }), col('oth', 'Other', { al: 'r', money: 'cost' }), col('cost', 'Total cost', { al: 'r', money: 'cost' }), col('margin', 'Margin', { al: 'r', money: 'cost' }), col('mp', 'Margin %', { al: 'r' })],
          rows: ps.map(function (p) { return { name: p.name, billed: M(p.billed), mat: M(p.matCost), lab: M(p.lab), oth: M(p.oth), cost: M(p.cost), margin: M(p.margin), marginTone: p.margin < 0 ? 'bad' : 'good', mp: ERP.pct(p.margin, p.billed) + '%', _go: ['project', { id: p.id }] }; }),
          foot: 'Material cost is what reached site at the store rate. Other includes approved site expenses.' };
      } },
    { id: 'expense', area: 'Projects and money', title: 'Expense report', desc: 'Where the money went on each project: material, labour, and site expenses by category.', roles: ['MGMT', 'GM'], filters: [],
      run: function (S, uid, f) {
        var ps = projs(S, uid, f).filter(function (p) { return ERP.proj(S, p).live; });
        var cats = ERP.EXPENSE_CATS.map(function (c) { return { label: c, values: [ERP.sum(S.expenses.filter(function (e) { return e.cat === c && ps.indexOf(e.project) >= 0 && (e.status === 'approved' || e.status === 'part'); }), function (e) { return e.approved; }) / 1000] }; });
        return { chart: { title: 'Approved site expenses by category', unit: '₹ thousand', series: ['Approved'], groups: cats },
          cols: [col('name', 'Project'), col('mat', 'Material', { al: 'r', money: 'cost' }), col('lab', 'Labour', { al: 'r', money: 'cost' }), col('exp', 'Site expenses', { al: 'r', money: 'expense' }), col('oth', 'Other overheads', { al: 'r', money: 'cost' }), col('tot', 'Total', { al: 'r', money: 'cost' })],
          rows: ps.map(function (p) { var x = ERP.proj(S, p), exp = ERP.sum(S.expenses.filter(function (e) { return e.project === p && e.approved; }), function (e) { return e.approved; }); return { name: x.name, mat: M(x.matCost), lab: M(x.lab), exp: M(exp), oth: M(x.oth - exp), tot: M(x.cost) }; }) };
      } },
    { id: 'issues', area: 'Projects and money', title: 'Delays and issues', desc: 'Everything late or wrong that you can see, with who has to act and for how long.', roles: ALL, filters: [],
      run: function (S, uid, f) {
        var is = ERP.myIssues(S, uid).filter(function (i) { return !f.project || f.project === 'ALL' || i.project === f.project; });
        var kinds = {}; is.forEach(function (i) { kinds[i.kind] = (kinds[i.kind] || 0) + 1; });
        return { tiles: [{ label: 'Open issues', value: is.length }, { label: 'Need action now', value: is.filter(function (i) { return i.tone === 'stopped'; }).length, tone: 'stopped' }, { label: 'Oldest', value: ERP.dW(Math.max.apply(null, is.map(function (i) { return i.days; }).concat([0]))) }],
          chart: { title: 'Open issues by kind', unit: 'issues', series: ['Issues'], groups: Object.keys(kinds).map(function (k) { return { label: k, values: [kinds[k]] }; }), horizontal: true },
          cols: [col('kind', 'Kind', { kind: 'tag' }), col('title', 'What', { sub: 'detail' }), col('where', 'Project'), col('owner', 'Who acts'), col('age', 'Age', { al: 'r' })],
          rows: is.map(function (i) { return { kind: [i.kind, i.tone], title: i.title, detail: i.detail, where: ERP.pname(S, i.project || 'STORE'), owner: ERP.OWNER[i.owner], age: ERP.dW(i.days), _go: i.go }; }) };
      } },
    { id: 'approvals', area: 'Projects and money', title: 'Approval turnaround', desc: 'What is waiting on whom, and how fast each person has been signing.', roles: ['MGMT', 'GM'], filters: [],
      run: function (S, uid, f) {
        var aps = ERP.everyWaiting(S, uid), by = {};
        aps.forEach(function (a) { var d = ERP.desk(S, a.type, a.doc), k = d.who.join('|'); var x = by[k] || (by[k] = { who: d.who.map(function (u) { return ERP.uname(S, u); }).join(' or '), n: 0, old: 0 }); x.n++; x.old = Math.max(x.old, a.days); });
        var dec = {}; S.decisions.filter(function (d) { return ERP.days(d.at, ERP.TODAY) <= 30; }).forEach(function (d) { dec[d.by] = (dec[d.by] || 0) + 1; });
        return { tiles: [{ label: 'Waiting', value: aps.length, sub: 'documents' }, { label: 'Over 2 days', value: aps.filter(function (a) { return a.days > 2; }).length, tone: 'attention' }, { label: 'Decisions in 30 days', value: ERP.sum(Object.keys(dec), function (k) { return dec[k]; }) }],
          chart: { title: 'Waiting, by whose desk', unit: 'documents', series: ['Waiting'], groups: Object.keys(by).map(function (k) { return { label: by[k].who, values: [by[k].n] }; }), horizontal: true },
          cols: [col('doc', 'Document', { sub: 'type' }), col('proj', 'Project'), col('what', 'What'), col('stage', 'Stage'), col('with', 'With'), col('age', 'Waiting', { al: 'r' })],
          rows: aps.map(function (a) { var d = ERP.desk(S, a.type, a.doc); return { doc: a.id, type: ERP.TYPE[a.type], proj: ERP.pname(S, a.project), what: a.summary, stage: a.chain.levels > 1 ? 'Level ' + a.chain.level + ' of 2' : 'One signature', with: d.who.map(function (u) { return ERP.uname(S, u); }).join(' or '), age: ERP.dW(a.days), ageTone: a.days > 2 ? 'bad' : '', _go: ['approvals', {}] }; }) };
      } },

    { id: 'reconcile', area: 'Material at site', title: 'Material reconciliation', desc: 'Per item: BOQ estimate, indented, reached site, issued to workers and still in hand.', roles: ['MGMT', 'GM', 'PM', 'PLAN', 'SITE'], filters: ['project'],
      run: function (S, uid, f) {
        var rows = [];
        projs(S, uid, f).filter(function (p) { return ERP.proj(S, p).live; }).forEach(function (p) { ERP.boqLines(S, p).forEach(function (l) { rows.push({ proj: ERP.pname(S, p), item: ERP.iname(l.item), code: l.item, est: ERP.q(l.est, l.item), ind: ERP.q(l.ind, l.item), indTone: l.over ? 'bad' : '', rx: ERP.q(l.rx, l.item), iss: ERP.q(l.iss, l.item), hand: ERP.q(l.rx - l.iss, l.item), use: [ERP.pct(l.iss, l.rx), ERP.pct(l.iss, l.rx) + '% used'] }); }); });
        return { cols: [col('proj', 'Project'), col('item', 'Item', { sub: 'code' }), col('est', 'BOQ estimate', { al: 'r' }), col('ind', 'Indented', { al: 'r' }), col('rx', 'Reached site', { al: 'r' }), col('iss', 'Issued', { al: 'r' }), col('hand', 'In hand', { al: 'r' }), col('use', 'Used', { kind: 'bar' })], rows: rows, foot: 'Indented in red means past the BOQ estimate plus its allowance.' };
      } },
    { id: 'boq', area: 'Material at site', title: 'BOQ status and amendments', desc: 'Every BOQ, where it is, and the lines indented past their estimate.', roles: ['MGMT', 'GM', 'PM', 'PLAN', 'BILL'], filters: [],
      run: function (S, uid, f) {
        var rows = [];
        projs(S, uid, f).forEach(function (p) { var b = S.boqs[p], x = ERP.proj(S, p), worst = Math.max.apply(null, x.lines.map(function (l) { return l.over ? l.overPct : 0; }).concat([0]));
          rows.push({ boq: b.no || '—', proj: x.name, st: [b.status === 'none' ? 'Not started' : b.status === 'pending' ? 'With approval' : b.status === 'draft' ? 'Draft' : b.status === 'returned' ? 'Sent back' : x.overLines ? 'Amendment due' : 'Approved · locked', b.status === 'approved' ? (x.overLines ? 'stopped' : 'done') : b.status === 'pending' ? 'info' : 'attention'], lines: S.wo[p].length, over: x.overLines || '—', worst: worst ? '+' + worst + '%' : '—', allow: b.status === 'none' ? '—' : ERP.policyText(b), am: (b.amends || []).length ? (b.amends || []).filter(function (a, i, arr) { return arr.findIndex(function (z) { return z.id === a.id; }) === i; }).length : '—', _go: [S.wo[p].length ? 'boq' : 'site', S.wo[p].length ? { project: p } : { id: p }] }); });
        return { cols: [col('boq', 'BOQ'), col('proj', 'Project'), col('st', 'State', { kind: 'tag' }), col('lines', 'Lines', { al: 'r' }), col('allow', 'Past the estimate'), col('am', 'Amendments', { al: 'r' }), col('over', 'Lines over', { al: 'r' }), col('worst', 'Worst', { al: 'r' })], rows: rows };
      } },
    { id: 'prn', area: 'Material at site', title: 'PRN register', desc: 'Every PRN with where it is now, how much is at site and whether it is late.', roles: ['MGMT', 'GM', 'PM', 'PLAN', 'SITE', 'STORE', 'PROC'], filters: ['project', 'period'],
      run: function (S, uid, f) {
        var ps = projs(S, uid, f), rs = S.prns.filter(function (r) { return ps.indexOf(r.project) >= 0 && within(r.raised, f) && (r.status !== 'draft' || r.by === uid); });
        var st = rs.map(function (r) { return { r: r, s: ERP.prnState(S, r) }; });
        return { tiles: [{ label: 'PRNs', value: rs.length }, { label: 'Late', value: st.filter(function (x) { return x.s.late; }).length, tone: 'attention' }, { label: 'Fully at site', value: st.filter(function (x) { return x.s.key === 'site'; }).length, tone: 'done' }],
          cols: [col('id', 'PRN', { kind: 'code' }), col('proj', 'Project'), col('by', 'Raised by'), col('raised', 'Raised'), col('need', 'Needed by'), col('lines', 'Lines', { al: 'r' }), col('st', 'Where it is', { kind: 'tag' }), col('pct', 'At site', { kind: 'bar' })],
          rows: st.map(function (x) { return { id: x.r.id, proj: ERP.pname(S, x.r.project), by: ERP.uname(S, x.r.by), raised: ERP.d(x.r.raised), need: ERP.d(x.r.need), needTone: x.s.late ? 'bad' : '', lines: x.r.lines.length, st: [x.s.label, x.s.tone], pct: [x.s.pct, x.s.pct + '%'], _go: ['prn', { id: x.r.id }] }; }) };
      } },
    { id: 'challans', area: 'Material at site', title: 'Delivery challan register', desc: 'Every challan to your sites — from the store or from another site: sent, acknowledged, short or still on the road. Each one has its slip, status report and the site’s acknowledgement slips.', roles: ['MGMT', 'GM', 'PM', 'SITE', 'STORE'], filters: ['project', 'dates'],
      run: function (S, uid, f) {
        var ps = projs(S, uid, f), rs = S.challans.filter(function (d) { return ps.indexOf(d.to) >= 0 && dated(d.date, f); }).sort(function (a, b) { return a.date < b.date ? 1 : -1; });
        return { tiles: [{ label: 'Challans', value: rs.length }, { label: 'Not received yet', value: rs.filter(function (d) { return d.status === 'transit'; }).length, tone: 'attention' }, { label: 'Part received', value: rs.filter(function (d) { return d.status === 'part'; }).length, tone: 'stopped' }],
          cols: [col('id', 'Challan', { kind: 'code' }), col('from', 'From'), col('to', 'To'), col('date', 'Sent'), col('lines', 'Lines', { al: 'r' }), col('st', 'State', { kind: 'tag' }), col('sign', 'Last acknowledged by'), col('x', '', { render: function (r) { return G.UI.html`<${G.SCR.DcPapers} id=${r.id} />`; } })],
          rows: rs.map(function (d) { return { id: d.id, from: ERP.pname(S, d.from), to: ERP.pname(S, d.to), date: ERP.d(d.date), _s_date: d.date, lines: d.lines.length, st: [ERP.dcState(d).label, ERP.dcState(d).tone], sign: d.signedBy ? ERP.uname(S, d.signedBy) + ' · ' + ERP.d(d.signedAt) : '—', _go: ['challan', { id: d.id }] }; }) };
      } },
    { id: 'consumption', area: 'Material at site', title: 'Consumption', desc: 'What has been issued to workers at each site, as a share of what arrived.', roles: ['MGMT', 'GM', 'PM', 'PLAN', 'SITE'], filters: ['project'],
      run: function (S, uid, f) {
        var rows = [], by = {};
        projs(S, uid, f).forEach(function (p) { Object.keys(S.siteStock[p]).forEach(function (it) { var x = S.siteStock[p][it]; if (!x.rx) return; by[it] = (by[it] || 0) + x.iss; rows.push({ proj: ERP.pname(S, p), item: ERP.iname(it), rx: ERP.q(x.rx, it), iss: ERP.q(x.iss, it), use: [ERP.pct(x.iss, x.rx), ERP.pct(x.iss, x.rx) + '%'] }); }); });
        return { chart: { title: 'Issued to workers, share of what arrived', unit: '%', series: ['Used'], groups: Object.keys(by).map(function (it) { var rx = ERP.sum(projs(S, uid, f), function (p) { return S.siteStock[p][it] ? S.siteStock[p][it].rx : 0; }); return { label: ERP.iname(it), values: [ERP.pct(by[it], rx)] }; }), horizontal: true, max: 100 },
          cols: [col('proj', 'Project'), col('item', 'Item'), col('rx', 'Arrived', { al: 'r' }), col('iss', 'Issued', { al: 'r' }), col('use', 'Used', { kind: 'bar' })], rows: rows };
      } },
    { id: 'sitestock', area: 'Material at site', title: 'Site stock position', desc: 'What every site holds right now, item by item. Quantities only.', roles: ['MGMT', 'GM', 'PM', 'SITE', 'STORE', 'PROC'], filters: ['project'],
      run: function (S, uid, f) {
        var rows = [];
        projs(S, uid, f).forEach(function (p) { Object.keys(S.siteStock[p]).forEach(function (it) { var h = ERP.siteHand(S, p, it); if (!S.siteStock[p][it].rx) return; rows.push({ proj: ERP.pname(S, p), item: ERP.iname(it), code: it, hand: ERP.q(h, it), handTone: h ? '' : 'bad' }); }); });
        return { cols: [col('proj', 'Project'), col('item', 'Item', { sub: 'code' }), col('hand', 'In hand', { al: 'r' })], rows: rows };
      } },

    { id: 'stock', area: 'Store and stock', title: 'Store stock position', desc: 'In store, set aside for PRNs, free, on order, still needed — and what is short.', roles: ['MGMT', 'GM', 'STORE', 'PROC'], filters: [],
      run: function (S, uid, f) {
        var rs = ERP.storeRows(S);
        return { tiles: [{ label: 'Stock value', value: M(ERP.sum(rs, function (r) { return r.value; })), money: 'stock' }, { label: 'Items short', value: rs.filter(function (r) { return r.st.k === 'short'; }).length, tone: 'stopped' }, { label: 'Covered by orders', value: rs.filter(function (r) { return r.st.k === 'coming'; }).length }, { label: 'Not needed now', value: rs.filter(function (r) { return r.st.k === 'idle'; }).length }],
          cols: [col('item', 'Item', { sub: 'code' }), col('on', 'In store', { al: 'r' }), col('aside', 'Set aside', { al: 'r' }), col('free', 'Free', { al: 'r' }), col('need', 'PRNs need', { al: 'r' }), col('order', 'On order', { al: 'r' }), col('after', 'After orders', { al: 'r' }), col('st', 'Status', { kind: 'tag' }), col('value', 'Value', { al: 'r', money: 'stock' })],
          rows: rs.map(function (r) { var u = function (n) { return ERP.q(n, r.item); }; return { item: ERP.iname(r.item), code: r.item, on: u(r.on), aside: u(r.aside), free: u(r.free), need: u(r.need), order: u(r.order), after: (r.after > 0 ? '+' : '') + u(r.after), afterTone: r.after < 0 ? 'bad' : '', st: [r.st.label, r.st.tone], value: M(r.value), _go: ['stockItem', { item: r.item }] }; }),
          foot: 'Free = in store minus set aside. After orders = free + on order − what open PRNs still need.' };
      } },
    { id: 'movement', area: 'Store and stock', title: 'Every stock movement', desc: 'Everything in and out, at the store and at the sites you can see.', roles: ['MGMT', 'GM', 'PM', 'SITE', 'STORE', 'PROC'], filters: ['place', 'period'],
      run: function (S, uid, f) {
        var rs = S.moves.filter(function (m) { return placeOk(S, uid, m.place) && within(m.date, f) && (!f.place || f.place === 'ALL' || m.place === f.place); }).slice().reverse();
        var W = { in: 'In', out: 'Out', issue: 'Issued', return: 'Taken back' };
        return { tiles: [{ label: 'Movements', value: rs.length }, { label: 'In', value: rs.filter(function (m) { return m.dir === 'in'; }).length, tone: 'done' }, { label: 'Out or issued', value: rs.filter(function (m) { return m.dir === 'out' || m.dir === 'issue'; }).length }],
          cols: [col('date', 'Date'), col('doc', 'Document', { kind: 'code' }), col('place', 'Where'), col('dir', 'In / out', { kind: 'tag' }), col('item', 'Item'), col('qty', 'Qty', { al: 'r' }), col('note', 'From / to')],
          rows: rs.map(function (m) { return { date: ERP.d(m.date), doc: m.doc, place: ERP.pname(S, m.place), dir: [W[m.dir], m.dir === 'in' ? 'done' : m.dir === 'return' ? 'neutral' : 'info'], item: ERP.iname(m.item), qty: ERP.q(m.qty, m.item), note: m.note }; }) };
      } },
    { id: 'grn', area: 'Store and stock', title: 'GRN register', desc: 'Every GRN: what each purchase order has delivered so far, at the store or straight at a site, with its value. Each GRN downloads on its own.', roles: ['MGMT', 'GM', 'STORE', 'PROC'], filters: ['dates'],
      run: function (S, uid, f) {
        var rows = [];
        S.pos.forEach(function (po) { po.rcpts.forEach(function (g) { if (!dated(g.date, f)) return; var v = ERP.sum(Object.keys(g.items), function (it) { var l = po.lines.filter(function (x) { return x.item === it; })[0]; return g.items[it] * (l ? l.rate : 0); });
          rows.push({ doc: g.doc, _place: g.place, po: po.id, sup: ERP.SUPPLIERS[po.sup].name, place: ERP.pname(S, g.place), date: ERP.d(g.date), _s_date: g.date, what: Object.keys(g.items).map(function (it) { return ERP.q(g.items[it], it) + ' ' + ERP.iname(it); }).join(', '), by: ERP.uname(S, g.by), value: M(v), _go: ['po', { id: po.id }] }); }); });
        rows.sort(function (a, b) { return a.doc < b.doc ? 1 : -1; });
        return { cols: [col('doc', 'GRN', { kind: 'code' }), col('po', 'Order'), col('sup', 'Supplier'), col('place', 'Received at'), col('date', 'Date'), col('what', 'What came'), col('by', 'Received by'), col('value', 'Value', { al: 'r', money: 'purchase' }), col('x', '', { render: function (r) { return G.UI.html`<${G.SCR.GrnPapers} doc=${r.doc} place=${r._place} />`; } })], rows: rows };
      } },

    { id: 'purchase', area: 'Buying', title: 'Purchase register', desc: 'Every purchase order with its value, where it delivers and how much has arrived.', roles: ['MGMT', 'GM', 'PROC', 'STORE'], filters: ['period'],
      run: function (S, uid, f) {
        var rs = S.pos.filter(function (p) { return within(p.date, f); });
        return { tiles: [{ label: 'Orders', value: rs.length }, { label: 'Approved value', value: M(ERP.sum(rs.filter(function (p) { return p.status === 'approved'; }), ERP.poValue)), money: 'purchase' }, { label: 'Waiting approval', value: rs.filter(function (p) { return p.status === 'pending'; }).length }],
          cols: [col('id', 'Order', { kind: 'code' }), col('sup', 'Supplier'), col('date', 'Placed'), col('to', 'Delivers to'), col('value', 'Value incl. GST', { al: 'r', money: 'purchase' }), col('st', 'State', { kind: 'tag' }), col('rcv', 'Received', { kind: 'bar' })],
          rows: rs.map(function (p) { var s = ERP.poState(S, p), r = ERP.poRecv(p); return { id: p.id, sup: ERP.SUPPLIERS[p.sup].name, date: ERP.d(p.date), to: p.locs.map(function (l) { return l.place === 'STORE' ? 'Central store' : S.projects[l.place].name; }).join(' + '), value: M(ERP.poValue(p)), st: [s.label, s.tone], rcv: [r.pct, r.pct + '%'], _go: ['po', { id: p.id }] }; }) };
      } },
    { id: 'supplier', area: 'Buying', title: 'Supplier performance', desc: 'Orders, value, and how often each supplier delivered on time.', roles: ['MGMT', 'GM', 'PROC'], filters: [],
      run: function (S, uid, f) {
        var rows = Object.keys(ERP.SUPPLIERS).map(function (k) {
          var ps = S.pos.filter(function (p) { return p.sup === k && p.status === 'approved'; });
          var done = ps.filter(function (p) { return ERP.poRecv(p).full; }), late = ps.filter(function (p) { var last = p.rcpts.map(function (g) { return g.date; }).sort().pop(); return ERP.poRecv(p).full ? last > p.expected : p.expected < ERP.TODAY; });
          return { sup: ERP.SUPPLIERS[k].name, n: ps.length, value: M(ERP.sum(ps, ERP.poValue)), ontime: ps.length ? [ERP.pct(ps.length - late.length, ps.length), (ps.length - late.length) + ' of ' + ps.length + ' on time'] : [0, '—'], late: late.length || '—', lateTone: late.length ? 'bad' : '', open: ps.length - done.length || '—' };
        });
        return { cols: [col('sup', 'Supplier'), col('n', 'Approved orders', { al: 'r' }), col('value', 'Value', { al: 'r', money: 'purchase' }), col('ontime', 'On time', { kind: 'bar' }), col('late', 'Late', { al: 'r' }), col('open', 'Still open', { al: 'r' })], rows: rows };
      } },
    { id: 'pending', area: 'Buying', title: 'Orders pending and late', desc: 'Approved orders not fully received, location by location.', roles: ['MGMT', 'GM', 'PROC', 'STORE'], filters: [],
      run: function (S, uid, f) {
        var rows = [];
        S.pos.filter(function (p) { return p.status === 'approved' && !ERP.poRecv(p).full; }).forEach(function (p) { p.locs.forEach(function (lc) { var left = Object.keys(lc.items).filter(function (it) { return (lc.rcv[it] || 0) < lc.items[it]; }); if (!left.length) return; var late = ERP.days(p.expected, ERP.TODAY);
          rows.push({ id: p.id, sup: ERP.SUPPLIERS[p.sup].name, place: ERP.pname(S, lc.place), what: left.map(function (it) { return ERP.q(lc.items[it] - (lc.rcv[it] || 0), it) + ' ' + ERP.iname(it); }).join(', '), due: ERP.d(p.expected), late: late > 0 ? late + ' days' : '—', lateTone: late > 0 ? 'bad' : '', _go: ['po', { id: p.id }] }); }); });
        return { cols: [col('id', 'Order', { kind: 'code' }), col('sup', 'Supplier'), col('place', 'Delivers to'), col('what', 'Still to come'), col('due', 'Due'), col('late', 'Late by', { al: 'r' })], rows: rows };
      } },
    { id: 'spend', area: 'Buying', title: 'Spend by project', desc: 'Order value bought for each project and how much of it has arrived.', roles: ['MGMT', 'GM', 'PROC'], filters: [],
      run: function (S, uid, f) {
        var by = {};
        S.pos.filter(function (p) { return p.status === 'approved'; }).forEach(function (p) { p.locs.forEach(function (lc) {
          var add = function (proj, it, q, r) { var l = p.lines.filter(function (x) { return x.item === it; })[0]; var x = by[proj] || (by[proj] = { o: 0, r: 0 }); x.o += q * l.rate; x.r += r * l.rate; };
          if (lc.place !== 'STORE') Object.keys(lc.items).forEach(function (it) { add(lc.place, it, lc.items[it], lc.rcv[it] || 0); });
          else lc.alloc.forEach(function (a) { var r = a.prn && S.prns.filter(function (x) { return x.id === a.prn; })[0]; if (r) add(r.project, a.item, a.qty, a.rel || 0); });
        }); });
        var ps = projs(S, uid, f).filter(function (p) { return by[p]; });
        return { chart: { title: 'Ordered and received, by project', unit: '₹ lakh', series: ['Ordered', 'Received'], groups: ps.map(function (p) { return { label: ERP.pname(S, p), values: [by[p].o / 1e5, by[p].r / 1e5] }; }) },
          cols: [col('proj', 'Project'), col('o', 'Ordered', { al: 'r', money: 'purchase' }), col('r', 'Received', { al: 'r', money: 'purchase' }), col('pct', 'Arrived', { kind: 'bar' })],
          rows: ps.map(function (p) { return { proj: ERP.pname(S, p), o: M(by[p].o), r: M(by[p].r), pct: [ERP.pct(by[p].r, by[p].o), ERP.pct(by[p].r, by[p].o) + '%'] }; }), foot: 'Stock top-ups for the store are not counted against any project.' };
      } },
    { id: 'cmp', area: 'Buying', title: 'Rate comparison history', desc: 'Who was chosen, whether it was the lowest landed cost, and why.', roles: ['MGMT', 'PROC'], filters: [],
      run: function (S, uid, f) {
        return { cols: [col('id', 'Comparison', { kind: 'code' }), col('items', 'Items'), col('chosen', 'Chosen'), col('landed', 'Landed', { al: 'r', money: 'purchase' }), col('low', 'Lowest?'), col('reason', 'Reason'), col('st', 'State', { kind: 'tag' })],
          rows: S.cmps.map(function (c) { var best = ERP.cmpBest(c); return { id: c.id, items: c.items.map(function (x) { return ERP.iname(x.item); }).join(', '), chosen: c.chosen ? ERP.SUPPLIERS[c.chosen].name : '—', landed: c.chosen ? M(ERP.cmpLanded(c, c.chosen).landed) : '—', low: c.chosen ? (c.chosen === best ? 'Yes' : 'No') : '—', lowTone: c.chosen && c.chosen !== best ? 'bad' : '', reason: c.reason || '—', st: [{ draft: 'Being filled in', pending: 'With Management', approved: 'Approved', returned: 'Sent back' }[c.status], { draft: 'neutral', pending: 'info', approved: 'done', returned: 'stopped' }[c.status]], _go: ['cmp', { id: c.id }] }; }) };
      } },

    { id: 'bills', area: 'Billing and claims', title: 'RA bill register', desc: 'Every RA bill: value, date and where it is.', roles: ['MGMT', 'GM', 'BILL'], filters: ['project'],
      run: function (S, uid, f) {
        var ps = projs(S, uid, f), rs = S.bills.filter(function (b) { return ps.indexOf(b.project) >= 0; });
        return { tiles: [{ label: 'Raised', value: M(ERP.sum(rs.filter(function (b) { return b.status === 'raised'; }), function (b) { return ERP.billValue(S, b); })), money: 'billing' }, { label: 'With approval', value: M(ERP.sum(rs.filter(function (b) { return b.status === 'pending'; }), function (b) { return ERP.billValue(S, b); })), money: 'billing' }, { label: 'Draft', value: rs.filter(function (b) { return b.status === 'draft'; }).length }],
          cols: [col('id', 'Bill', { kind: 'code' }), col('proj', 'Project'), col('client', 'Client'), col('date', 'Date'), col('value', 'Value', { al: 'r', money: 'billing' }), col('st', 'State', { kind: 'tag' })],
          rows: rs.map(function (b) { return { id: b.id, proj: ERP.pname(S, b.project), client: S.clients[S.projects[b.project].client].name, date: ERP.d(b.date), value: M(ERP.billValue(S, b)), st: [{ draft: 'Draft', pending: 'With approval', raised: 'Raised to the client', returned: 'Sent back' }[b.status], { draft: 'neutral', pending: 'info', raised: 'done', returned: 'stopped' }[b.status]], _go: ['bill', { id: b.id }] }; }) };
      } },
    { id: 'billable', area: 'Billing and claims', title: 'Billable against billed', desc: 'For each project: what is indented and not billed yet, and what is billed.', roles: ['MGMT', 'GM', 'BILL'], filters: [],
      run: function (S, uid, f) {
        var ps = projs(S, uid, f).map(function (p) { return ERP.proj(S, p); }).filter(function (p) { return p.live; });
        return { chart: { title: 'Billed, in a bill, and billable now', unit: '₹ lakh', series: ['Billed', 'In a bill', 'Billable now'], groups: ps.map(function (p) { return { label: p.name, values: [p.billed / 1e5, p.inBill / 1e5, p.billable / 1e5] }; }) },
          cols: [col('name', 'Project'), col('contract', 'Contract', { al: 'r', money: 'contract' }), col('ind', 'Indented value', { al: 'r', money: 'billing' }), col('billed', 'Billed', { al: 'r', money: 'billing' }), col('inb', 'In a bill', { al: 'r', money: 'billing' }), col('bl', 'Billable now', { al: 'r', money: 'billing' }), col('last', 'Last bill')],
          rows: ps.map(function (p) { var lb = ERP.lastBill(S, p.id); return { name: p.name, contract: M(p.contract), ind: M(p.indVal), billed: M(p.billed), inb: M(p.inBill), bl: M(p.billable), blTone: 'warn', last: lb ? lb.id + ' · ' + ERP.d(lb.date) : '—', _go: ['billsheet', { project: p.id }] }; }), foot: 'Billable now is the indented quantity at the contract rate, less what is billed or in a bill. A bill may go past it; such lines are flagged for the approvers.' };
      } },
    { id: 'expenses', area: 'Billing and claims', title: 'Site expense register', desc: 'Every claim: what was asked, what was allowed, and who decided.', roles: ['MGMT', 'GM', 'PM', 'SITE'], filters: ['project', 'period'],
      run: function (S, uid, f) {
        var ps = projs(S, uid, f), rs = S.expenses.filter(function (e) { return ps.indexOf(e.project) >= 0 && within(e.date, f) && (e.status !== 'draft' || e.by === uid); });
        return { tiles: [{ label: 'Claimed', value: M(ERP.sum(rs, function (e) { return e.amt; })), money: 'expense' }, { label: 'Allowed', value: M(ERP.sum(rs, function (e) { return e.approved || 0; })), money: 'expense' }, { label: 'Waiting', value: rs.filter(function (e) { return e.status === 'pending'; }).length }],
          cols: [col('id', 'Claim', { kind: 'code' }), col('proj', 'Project'), col('by', 'By'), col('date', 'Date'), col('cat', 'Category'), col('amt', 'Claimed', { al: 'r', money: 'expense' }), col('ok', 'Allowed', { al: 'r', money: 'expense' }), col('st', 'State', { kind: 'tag' }), col('dec', 'Decided by')],
          rows: rs.map(function (e) { return { id: e.id, proj: ERP.pname(S, e.project), by: ERP.uname(S, e.by), date: ERP.d(e.date), cat: e.cat, amt: ERP.inr(e.amt), ok: e.approved != null ? ERP.inr(e.approved) : '—', st: ERP.expState(S, e), dec: e.decidedBy ? ERP.uname(S, e.decidedBy) : '—' }; }) };
      } }
  ];
  ERP.expState = function (S, e) {
    return { draft: ['Draft', 'neutral'], pending: e.status === 'pending' ? ['With ' + ERP.desk(S, 'EXPENSE', e).who.map(function (u) { return ERP.uname(S, u); }).join(' or '), 'info'] : null, approved: ['Approved', 'done'], part: ['Part approved', 'done'], refused: ['Refused', 'stopped'], returned: ['Sent back', 'stopped'] }[e.status];
  };
  ERP.reportsFor = function (S, uid) { var r = ERP.role(S, uid); return ERP.REPORTS.filter(function (x) { return x.roles.indexOf(r) >= 0; }); };
  ERP.runReport = function (S, uid, id, f) {
    var rep = ERP.REPORTS.filter(function (x) { return x.id === id; })[0], r = ERP.role(S, uid), money = ERP.ROLES[r].money;
    if (!rep || rep.roles.indexOf(r) < 0) throw new Error('This report is not open to a ' + ERP.ROLES[r].label + ' login');
    var out = rep.run(S, uid, f || {});
    out.cols = out.cols.filter(function (c) { return !c.money || money.indexOf(c.money) >= 0; });
    out.tiles = (out.tiles || []).filter(function (t) { return !t.money || money.indexOf(t.money) >= 0; });
    out.hidden = rep.run.toString().match(/money: '([a-z]+)'/g) ? ['contract', 'billing', 'cost', 'purchase', 'stock', 'expense'].filter(function (k) { return money.indexOf(k) < 0 && rep.run.toString().indexOf("money: '" + k + "'") >= 0; }) : [];
    return out;
  };
  ERP.toCsv = function (rep) {
    var cell = function (v) { var s = Array.isArray(v) ? v[1] : v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    return [rep.cols.map(function (c) { return cell(c.label); }).join(',')].concat(rep.rows.map(function (r) { return rep.cols.map(function (c) { return cell(r[c.k]); }).join(','); })).join('\n');
  };
})(typeof window !== 'undefined' ? window : globalThis);
