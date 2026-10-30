/* AJ Power ERP prototype — the central store's books.
   Stock movement for any period (opening, received, dispatched, written off, found, closing) with an item
   ledger behind every line; the GRN book; the challans the store sent; and the damage and missing reports.
   Worked out from the documents; quantities only. */
(function (G) {
  var ERP = G.ERP, num = function (n) { return ERP.num(n); };
  var col = function (k, label, o) { return Object.assign({ k: k, label: label, al: '', money: null, kind: 'text' }, o || {}); };
  var unit = function (it) { return ERP.ITEMS[it] ? ERP.ITEMS[it].unit : ''; };
  var inRange = function (iso, f) { return ERP.inRange(iso, f); };
  var itemOk = function (f, it) { return !f.item || f.item === 'ALL' || f.item === it; };
  var kindOk = function (f, k) { return !f.kind || f.kind === 'ALL' || f.kind === k; };
  var span = function (f) { return f.from || f.to ? (f.from ? ERP.d(f.from, true) : 'the start') + ' to ' + (f.to ? ERP.d(f.to, true) : 'today') : 'everything on record'; };
  var STAFF = ['MGMT', 'GM', 'STORE', 'PROC'];
  var items = function (S) { var o = {}; S.moves.forEach(function (m) { if (m.place === 'STORE') o[m.item] = 1; }); return Object.keys(o).sort(function (a, b) { return ERP.iname(a) < ERP.iname(b) ? -1 : 1; }).map(function (it) { return [it, ERP.iname(it)]; }); };
  var WHAT = { in: ['Received', 'done'], out: ['Dispatched', 'info'], loss: ['Written off', 'stopped'], found: ['Found extra', 'done'] };
  var poOfGrn = function (S, doc) { var p = S.pos.filter(function (po) { return (po.rcpts || []).some(function (g) { return g.doc === doc; }); })[0]; return p ? p.id : null; };
  var goOf = function (S, doc) { if (/^DC\//.test(doc)) return ['challan', { id: doc }]; if (/^DM\//.test(doc)) return ['loss', { id: doc }]; if (/^GRN\//.test(doc)) { var po = poOfGrn(S, doc); return po ? ['po', { id: po }] : null; } return null; };
  var byOf = function (S, m) { if (m.by) return ERP.uname(S, m.by); if (/^DC\//.test(m.doc)) { var d = S.challans.filter(function (x) { return x.id === m.doc; })[0]; return d ? ERP.uname(S, d.by) : '—'; } return '—'; };
  var plain = function (o) { o.plain = true; return o; };
  var find = function (id) { return ERP.REPORTS.filter(function (r) { return r.id === id; })[0]; };

  ERP.REPORTS.push(
    { id: 'storesum', area: 'Store', title: 'Store opening to closing', desc: 'The store, item by item, for any period: opening, received, dispatched, written off, found and closing — with the last in and last out.', roles: STAFF, filters: ['dates', 'item'], options: { item: items },
      run: function (S, uid, f) {
        var by = {};
        S.moves.forEach(function (m) {
          if (m.place !== 'STORE' || !itemOk(f, m.item) || (f.to && m.date > f.to)) return;
          var o = by[m.item] = by[m.item] || { open: 0, in: 0, out: 0, loss: 0, found: 0, lin: '', lout: '' }, sg = m.dir === 'in' || m.dir === 'found' ? 1 : -1;
          if (f.from && m.date < f.from) o.open += sg * m.qty; else o[m.dir] = (o[m.dir] || 0) + m.qty;
          if (m.dir === 'in') o.lin = m.date; if (m.dir === 'out') o.lout = m.date;
        });
        var z = function (v) { return v > 0.0005 ? num(v) : '—'; };
        var rows = Object.keys(by).map(function (it) { var o = by[it], close = o.open + o.in - o.out - o.loss + o.found;
          return { item: ERP.iname(it), code: it, u: unit(it), open: z(o.open), in: z(o.in), out: z(o.out), loss: z(o.loss), lossTone: o.loss > 0.0005 ? 'bad' : '', found: z(o.found), close: num(close), _s_close: close, closeTone: close < 0.0005 ? 'bad' : '', lin: o.lin ? ERP.d(o.lin) : '—', _s_lin: o.lin, lout: o.lout ? ERP.d(o.lout) : '—', _s_lout: o.lout, _go: ['report', { id: 'storeledger', f: { item: it, from: f.from || '', to: f.to || '' } }], _key: it }; })
          .sort(function (a, b) { return a.item < b.item ? -1 : 1; });
        var cnt = function (k) { return S.moves.filter(function (m) { return m.place === 'STORE' && m.dir === k && inRange(m.date, f) && itemOk(f, m.item); }).map(function (m) { return m.doc; }).filter(function (x, i, a) { return a.indexOf(x) === i; }).length; };
        return plain({ tiles: [{ label: 'Items', value: rows.length }, { label: 'GRNs in', value: cnt('in'), tone: 'done' }, { label: 'Challans out', value: cnt('out'), tone: 'info' }, { label: 'Write-offs', value: cnt('loss'), tone: cnt('loss') ? 'stopped' : '' }],
          cols: [col('item', 'Item', { sub: 'code' }), col('u', 'Unit'), col('open', 'Opening', { al: 'r' }), col('in', 'Received', { al: 'r' }), col('out', 'Dispatched', { al: 'r' }), col('loss', 'Written off', { al: 'r' }), col('found', 'Found', { al: 'r' }), col('close', 'Closing', { al: 'r' }), col('lin', 'Last in'), col('lout', 'Last out')],
          rows: rows, foot: 'Period: ' + span(f) + '. Opening + received − dispatched − written off + found = closing. Click an item for its dated history.' });
      } },
    { id: 'storeledger', area: 'Store', title: 'Store item history', desc: 'Every movement of an item at the store — GRN, challan, write-off — dated, with the document, who did it and the running balance.', roles: STAFF, filters: ['item', 'dates', 'kind'], options: { item: items },
      kinds: [['ALL', 'Every movement'], ['in', 'Received'], ['out', 'Dispatched'], ['loss', 'Written off'], ['found', 'Found extra']],
      run: function (S, uid, f) {
        var one = f.item && f.item !== 'ALL', bal = 0, open = 0, tin = 0, tout = 0, rows = [];
        S.moves.forEach(function (m) {
          if (m.place !== 'STORE' || !itemOk(f, m.item) || (f.to && m.date > f.to)) return;
          var sg = m.dir === 'in' || m.dir === 'found' ? 1 : -1;
          if (f.from && m.date < f.from) { bal += sg * m.qty; open = bal; return; }
          bal += sg * m.qty;
          if (!kindOk(f, m.dir)) return;
          if (sg > 0) tin += m.qty; else tout += m.qty;
          rows.push({ date: ERP.d(m.date, true), _s_date: m.date, doc: m.doc === 'OPENING' ? 'Opening' : m.doc, item: ERP.iname(m.item), w: WHAT[m.dir] || [m.dir, 'neutral'], note: m.note || '—', in: sg > 0 ? num(m.qty) : '', inTone: sg > 0 ? 'good' : '', out: sg < 0 ? num(m.qty) : '', outTone: m.dir === 'loss' ? 'bad' : '', bal: one ? num(bal) : '', by: byOf(S, m), _go: goOf(S, m.doc), _key: rows.length });
        });
        return plain({ tiles: one ? [{ label: 'Opening', value: ERP.q(open, f.item) }, { label: 'In', value: ERP.q(tin, f.item), tone: 'done' }, { label: 'Out', value: ERP.q(tout, f.item), tone: 'info' }, { label: 'Closing', value: ERP.q(bal, f.item) }] : [{ label: 'Movements', value: rows.length }],
          cols: [col('date', 'Date'), col('doc', 'Document', { kind: 'code' })].concat(one ? [] : [col('item', 'Item')]).concat([col('w', 'What', { kind: 'tag' }), col('note', 'From / to'), col('in', 'In', { al: 'r' }), col('out', 'Out', { al: 'r' })]).concat(one ? [col('bal', 'Balance', { al: 'r' })] : []).concat([col('by', 'By')]),
          rows: rows, foot: one ? 'Oldest first; the balance runs from the opening of the period.' : 'Pick one item to see the running balance.' });
      } },
    { id: 'grnbook', area: 'Challans and GRNs', title: 'GRN book', desc: 'Every goods receipt at the store: date, GRN, order, supplier and their challan, what came and who received it. Each GRN downloads on its own.', roles: ['MGMT', 'GM', 'STORE'], filters: ['dates', 'kind', 'item'], options: { item: items },
      kinds: [['ALL', 'Every supplier']].concat(Object.keys(ERP.SUPPLIERS).map(function (k) { return [k, ERP.SUPPLIERS[k].name]; })),
      run: function (S, uid, f) {
        var rs = ERP.siteReceipts(S, ['STORE']).filter(function (g) { var po = S.pos.filter(function (p) { return p.id === g.ref; })[0]; return inRange(g.date, f) && (!f.kind || f.kind === 'ALL' || (po && po.sup === f.kind)) && (!f.item || f.item === 'ALL' || g.lines.some(function (l) { return l.item === f.item; })); });
        var sups = {}; rs.forEach(function (g) { sups[g.from] = 1; });
        return plain({ tiles: [{ label: 'GRNs', value: rs.length, tone: 'done' }, { label: 'Suppliers', value: Object.keys(sups).length }, { label: 'Item lines', value: ERP.sum(rs, function (g) { return g.lines.length; }) }],
          cols: [col('date', 'Received on'), col('doc', 'GRN', { kind: 'code', sub: 'po' }), col('sup', 'Supplier', { sub: 'sdc' }), col('what', 'What came'), col('n', 'Lines', { al: 'r' }), col('by', 'Received by'), col('x', '', { render: function (r) { return G.UI.html`<${G.SCR.GrnPapers} g=${r._g} />`; } })],
          rows: rs.map(function (g) { return { date: ERP.d(g.date, true), _s_date: g.date, doc: g.doc, po: 'against ' + g.ref, sup: g.from, sdc: g.note || '', what: g.lines.map(function (l) { return ERP.q(l.qty, l.item) + ' ' + ERP.iname(l.item); }).join(', '), n: g.lines.length, by: ERP.uname(S, g.by), _g: g, _go: g.go, _key: g.key }; }),
          foot: 'Received ' + span(f) + ', newest first. Click a row for the order.' });
      } },
    { id: 'dcbook', area: 'Challans and GRNs', title: 'Challans sent', desc: 'Every delivery challan the store sent: to which site, for which PRNs, what was on it, and whether the site has acknowledged it. Each one has its slip, status report and the site’s acknowledgement slips.', roles: ['MGMT', 'GM', 'STORE'], filters: ['project', 'dates', 'kind'],
      kinds: [['ALL', 'Every challan'], ['transit', 'On the road'], ['part', 'Part received'], ['done', 'Received in full']],
      run: function (S, uid, f) {
        var rs = S.challans.filter(function (d) { return d.from === 'STORE' && inRange(d.date, f) && kindOk(f, d.status) && (!f.project || f.project === 'ALL' || d.to === f.project); });
        var tag = function (d) { var s = ERP.dcState(d); return [s.key === 'done' ? 'Received in full' : s.key === 'part' ? 'Part received' : 'On the road', s.tone]; };
        return plain({ tiles: [{ label: 'Challans', value: rs.length }, { label: 'On the road', value: rs.filter(function (d) { return d.status === 'transit'; }).length, tone: 'info' }, { label: 'Part received', value: rs.filter(function (d) { return d.status === 'part'; }).length, tone: 'stopped' }, { label: 'Received in full', value: rs.filter(function (d) { return d.status === 'done'; }).length, tone: 'done' }],
          cols: [col('date', 'Sent on'), col('id', 'Challan', { kind: 'code', sub: 'veh' }), col('to', 'To'), col('prn', 'For PRN'), col('what', 'What went'), col('rc', 'Received', { kind: 'bar' }), col('st', 'Status', { kind: 'tag' }), col('x', '', { render: function (r) { return G.UI.html`<${G.SCR.DcPapers} id=${r.id} />`; } })],
          rows: rs.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }).map(function (d) { var s = ERP.dcState(d); return { date: ERP.d(d.date, true), _s_date: d.date, id: d.id, veh: d.vehicle ? 'vehicle ' + d.vehicle : '', to: ERP.pname(S, d.to), prn: d.lines.map(function (l) { return l.prn; }).filter(function (x, i, a) { return x && a.indexOf(x) === i; }).join(', ') || '—', what: d.lines.slice(0, 3).map(function (l) { return ERP.q(l.qty, l.item) + ' ' + ERP.iname(l.item); }).join(', ') + (d.lines.length > 3 ? ' + ' + (d.lines.length - 3) + ' more' : ''), rc: [ERP.pct(s.got, s.sent), ERP.pct(s.got, s.sent) + '%'], st: tag(d), _go: ['challan', { id: d.id }], _key: d.id }; }),
          foot: 'Sent ' + span(f) + ', newest first. Papers downloads the challan slip, its status report and the site’s acknowledgement slips.' });
      } },
    { id: 'dcstatus', area: 'Challans and GRNs', title: 'Challan status, item by item', desc: 'Every line of every challan: what was sent, what the site acknowledged, what is still not received, and when it last came in.', roles: ['MGMT', 'GM', 'PM', 'SITE', 'KEEPER', 'STORE'], filters: ['project', 'dates', 'kind', 'item'],
      options: { item: function (S) { var o = {}; S.challans.forEach(function (d) { d.lines.forEach(function (l) { o[l.item] = 1; }); }); return Object.keys(o).sort(function (a, b) { return ERP.iname(a) < ERP.iname(b) ? -1 : 1; }).map(function (it) { return [it, ERP.iname(it)]; }); } },
      kinds: [['ALL', 'Every line'], ['left', 'Not received yet'], ['done', 'Received in full']],
      run: function (S, uid, f) {
        var role = ERP.role(S, uid), sc = ERP.scope(S, uid), rows = [], dcs = {}, lines = 0, left = 0, done = 0;
        S.challans.filter(function (d) { return (role === 'STORE' ? d.from === 'STORE' : sc.indexOf(d.to) >= 0) && (!f.project || f.project === 'ALL' || d.to === f.project) && inRange(d.date, f); })
          .sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : a.id < b.id ? 1 : -1; })
          .forEach(function (d) { d.lines.forEach(function (l, i) {
            if (!itemOk(f, l.item)) return;
            var got = l.rcv || 0, lf = Math.max(0, l.qty - got), k = lf < 0.0005 ? 'done' : 'left'; if (!kindOk(f, k)) return;
            var last = (d.acks || []).filter(function (a) { return a.lines.some(function (x) { return x.i === i && x.qty > 0; }); }).map(function (a) { return a.at; }).sort().pop();
            var st = lf < 0.0005 ? ['Received', 'done'] : got > 0.0005 ? ['Part received', 'stopped'] : d.status === 'transit' ? ['On the road', ERP.days(d.date, ERP.TODAY) > 3 ? 'attention' : 'info'] : ['Not received', 'stopped'];
            dcs[d.id] = 1; lines++; if (lf > 0.0005) left++; else done++;
            rows.push({ date: ERP.d(d.date, true), _s_date: d.date, id: d.id, fromto: (d.from === 'STORE' ? 'Central store' : ERP.pname(S, d.from)) + ' → ' + ERP.pname(S, d.to), to: ERP.pname(S, d.to), prn: l.prn || (d.tr ? 'transfer ' + d.tr : '—'), item: ERP.iname(l.item), code: l.item, u: unit(l.item), sent: num(l.qty), got: got > 0.0005 ? num(got) : '—', left: lf > 0.0005 ? num(lf) : '—', _s_left: lf, leftTone: lf > 0.0005 ? 'warn' : '', st: st, last: last ? ERP.d(last) : '—', _s_last: last || '', _go: ['challan', { id: d.id }], _key: d.id + ':' + i });
          }); });
        return plain({ tiles: [{ label: 'Challans', value: Object.keys(dcs).length }, { label: 'Lines', value: lines }, { label: 'Received in full', value: done, tone: 'done' }, { label: 'Not received yet', value: left, tone: left ? 'attention' : '' }],
          cols: [col('date', 'Sent on'), col('id', 'Challan', { kind: 'code', sub: 'fromto' }), col('prn', 'For PRN'), col('item', 'Item', { sub: 'code' }), col('u', 'Unit'), col('sent', 'Sent', { al: 'r' }), col('got', 'Acknowledged', { al: 'r' }), col('left', 'Not received', { al: 'r' }), col('st', 'Status', { kind: 'tag' }), col('last', 'Last acknowledged')],
          rows: rows, foot: 'Sent ' + span(f) + ', newest first. Click a line for its challan, with the slip, the status report and the acknowledgement slips.' });
      } }
  );
  /* the damage report and the missing report share one shape */
  var lossRun = function (kindFixed) {
    return function (S, uid, f) {
      var rows = [], n = 0, q = {}, wait = 0;
      (S.dmgs || []).forEach(function (d) {
        if (!inRange(d.date, f)) return;
        var stk = d.status === 'pending' ? 'wait' : d.status; if (!kindOk(f, stk)) return;
        d.lines.forEach(function (l) {
          if (l.kind !== kindFixed || !itemOk(f, l.item)) return; n++; q[l.item] = (q[l.item] || 0) + l.qty; if (d.status === 'pending') wait++;
          var tg = G.SCR && G.SCR.lossTag ? G.SCR.lossTag(d) : [d.status, 'neutral'];
          rows.push({ date: ERP.d(d.date, true), _s_date: d.date, id: d.id, src: { audit: 'Stock audit ' + d.ref, dispatch: 'While packing ' + (d.ref || ''), direct: 'Reported at the store' }[d.source] || '—', item: ERP.iname(l.item), code: l.item, qty: ERP.q(l.qty, l.item), prn: l.prn || '—', ph: (l.photos || []).length || '—', note: l.note || '—', by: ERP.uname(S, d.by), chk: d.checkedBy ? ERP.uname(S, d.checkedBy) + ' · ' + ERP.d(d.checkedAt) : '—', apv: d.status === 'approved' ? ERP.uname(S, d.decidedBy) + ' · ' + ERP.d(d.decidedAt) : d.status === 'refused' ? 'refused' : '—', st: tg, _go: ['loss', { id: d.id }], _key: d.id + l.item + rows.length });
        });
      });
      return plain({ tiles: [{ label: kindFixed === 'damaged' ? 'Damaged lines' : 'Missing lines', value: n, tone: kindFixed === 'damaged' ? 'stopped' : 'attention' }, { label: 'Items', value: Object.keys(q).length }, { label: 'Waiting for approval', value: wait, tone: wait ? 'attention' : '' }],
        cols: [col('date', 'Reported'), col('id', 'Note', { kind: 'code', sub: 'src' }), col('item', 'Item', { sub: 'code' }), col('qty', 'Qty', { al: 'r' }), col('prn', 'For PRN')].concat(kindFixed === 'damaged' ? [col('ph', 'Photos', { al: 'r' })] : []).concat([col('note', 'Note'), col('by', 'Reported by'), col('chk', 'Checked · Procurement'), col('apv', 'Approved · Management'), col('st', 'Status', { kind: 'tag' })]),
        rows: rows, foot: 'Reported ' + span(f) + '. Stock comes off only when Management has approved; until then it is under review.' });
    };
  };
  var STATUS = [['ALL', 'Every status'], ['wait', 'Waiting for approval'], ['approved', 'Approved'], ['refused', 'Refused']];
  ERP.REPORTS.push(
    { id: 'damagereg', area: 'Store', title: 'Damage report', desc: 'Everything reported damaged at the store — while packing, in an audit, or on its own — with photos, who checked it and who approved it.', roles: STAFF, filters: ['dates', 'kind', 'item'], kinds: STATUS, options: { item: items }, run: lossRun('damaged') },
    { id: 'missingreg', area: 'Store', title: 'Missing report', desc: 'Everything reported missing at the store, with where it was found short, who checked it and who approved it.', roles: STAFF, filters: ['dates', 'kind', 'item'], kinds: STATUS, options: { item: items }, run: lossRun('missing') }
  );

  /* a store login sees the store's books, not the site and buying registers it used to */
  ['grn', 'challans', 'movement', 'stocknow', 'incoming', 'purchase', 'stock', 'stockall', 'prn', 'prnitems'].forEach(function (id) { var r = find(id); if (r) r.roles = r.roles.filter(function (x) { return x !== 'STORE'; }); });
  if (ERP.REPORT_AREAS.indexOf('Store') < 0) ERP.REPORT_AREAS.splice(3, 0, 'Store');
})(typeof window !== 'undefined' ? window : globalThis);
