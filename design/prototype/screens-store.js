/* AJ Power ERP prototype — the central store as a warehouse.
   Built the way a dark store runs: a live board of what is going out and coming in, a pick-and-pack flow
   that checks every item and explains every shortfall, shelf audits, and damage / missing notes that change
   the stock only after Procurement and then Management have signed. Quantities only. */
(function (G) {
  var R = G.React, ERP = G.ERP, UI = G.UI, html = UI.html, SCR = G.SCR;
  var useState = R.useState;
  var num = function (n) { return ERP.num(n); };
  var findBy = function (arr, id) { return (arr || []).filter(function (x) { return x.id === id; })[0]; };
  var unit = function (it) { return ERP.ITEMS[it] ? ERP.ITEMS[it].unit : ''; };
  var numOnly = function (v) { return String(v).replace(/[^0-9.]/g, ''); };
  var r3 = function (n) { return Math.round(n * 1000) / 1000; };

  /* Only the Hyderabad central store carries stock in the demo; any other store says so plainly. */
  var gate = function (ctx) {
    var k = ctx.store; if (!k || k === 'STORE') return null;
    return html`<${UI.Card}><${UI.Empty} title=${ERP.pname(ctx.S, k) + ' has nothing recorded yet'}>The demo keeps stock, orders and challans for the Hyderabad central store. Everything here works the same way for this store once it starts receiving.</${UI.Empty}></${UI.Card}>`;
  };
  var CAT_COL = ['#2a78d6', '#eb6834', '#1baf7a', '#c98500', '#8a5cf6'];
  var avatar = function (it, size) {
    var c = ERP.ITEMS[it] || {}, i = Math.max(0, (ERP.CATS || []).indexOf(c.cat)), col = CAT_COL[i % CAT_COL.length], s = size || 42;
    return html`<span className="iav" aria-hidden="true" style=${{ background: col + '1c', color: col, width: s + 'px', height: s + 'px', fontSize: Math.round(s * 0.3) + 'px' }}>${it.split('-')[0].slice(0, 3)}</span>`;
  };
  SCR.avatar = avatar;
  var ageText = function (iso) { var n = ERP.days(iso, ERP.TODAY); return n <= 0 ? 'today' : n === 1 ? 'yesterday' : n + ' days ago'; };

  /* PRN lines that are the store's business: told to send from stock, or on an order coming to the store */
  var storeAlloc = function (S) {
    var o = {};
    /* an allocation is still coming only while the order has that item left to deliver */
    S.pos.forEach(function (po) { if (po.status !== 'approved') return; po.locs.forEach(function (lc) { if (lc.place !== 'STORE') return; var left = {}; Object.keys(lc.items).forEach(function (it) { left[it] = Math.max(0, lc.items[it] - (lc.rcv[it] || 0)); });
      lc.alloc.forEach(function (a) { var q = Math.min(Math.max(0, a.qty - (a.rel || 0)), left[a.item] || 0); if (q < 0.0005) return; if (!a.prn) { left[a.item] -= q; return; } left[a.item] -= q; var k = a.prn + ':' + a.idx; o[k] = (o[k] || 0) + q; }); }); });
    return o;
  };
  SCR.storeLines = function (S) {
    var al = storeAlloc(S);
    return ERP.fulfilLines(S).filter(function (x) { return x.l.store > 0.0005 || al[x.prn.id + ':' + x.idx] > 0.0005; }).map(function (x) { x.coming = al[x.prn.id + ':' + x.idx] || 0; return x; });
  };
  /* The store's own work on each PRN line: what it still has to send (set aside for it, plus what is coming
     on orders to the store), what is ready on the shelf, and what it sent that the site has not received yet.
     A PRN whose every line the store has sent and the site has received is delivered — it leaves the lists. */
  var roadOf = function (S) { var o = {}; S.challans.forEach(function (d) { if (d.from !== 'STORE' || d.status === 'done') return; d.lines.forEach(function (l) { var lf = l.qty - (l.rcv || 0); if (l.prn && lf > 0.0005) { var k = l.prn + ':' + l.idx, x = o[k] = o[k] || { road: 0, short: 0 }; x.road += lf; if (d.status === 'part') x.short += lf; } }); }); return o; };
  var sumOf = function (ls, k) { return ERP.sum(ls, function (x) { return x[k]; }); };
  SCR.storeQueue = function (S) {
    var road = roadOf(S), by = {};
    SCR.storeLines(S).forEach(function (x) {
      x.toSend = r3(Math.max(0, (x.l.store || 0) - (x.l.sent || 0)) + (x.coming || 0)); var rd = road[x.prn.id + ':' + x.idx] || { road: 0, short: 0 }; x.road = rd.road; x.short = rd.short; x.on = S.store.on[x.item] || 0;
      var o = by[x.prn.id] = by[x.prn.id] || { prn: x.prn, ls: [] }; o.ls.push(x);
    });
    return Object.keys(by).map(function (k) {
      var o = by[k], send = sumOf(o.ls, 'toSend');
      o.open = o.ls.filter(function (x) { return x.toSend > 0.0005 || x.road > 0.0005; });
      o.ready = o.ls.filter(function (x) { return x.ready > 0.0005; });
      o.key = send < 0.0005 ? (sumOf(o.ls, 'road') > 0.0005 ? 'road' : 'done') : o.ready.length ? 'ready' : sumOf(o.ls, 'held') > 0.0005 ? 'held' : 'wait';
      var part = o.ls.some(function (x) { return x.toSend > 0.0005 && x.ready < x.toSend - 0.0005; });
      var short = S.challans.some(function (d) { return d.from === 'STORE' && d.status === 'part' && d.lines.some(function (l) { return l.prn === o.prn.id; }); });
      o.st = { ready: part ? ['Part ready', 'attention'] : ['Ready to send', 'done'], held: ['Held for review', 'stopped'], wait: o.ls.some(function (x) { return x.coming > 0.0005; }) ? ['Coming from supplier', 'info'] : ['Waiting for stock', 'attention'], road: short ? ['Part received at site', 'stopped'] : ['On the road', 'info'], done: ['Delivered', 'done'] }[o.key];
      o.late = o.prn.need < ERP.TODAY && o.key !== 'done';
      return o;
    });
  };
  var lineState = function (x) {
    if (x.toSend < 0.0005) return x.short > 0.0005 ? ['Short at site', 'stopped'] : x.road > 0.0005 ? ['On the road', 'info'] : ['Delivered', 'done'];
    if (x.ready >= x.toSend - 0.0005) return ['Ready to pack', 'done'];
    if (x.ready > 0.0005) return ['Part ready', 'attention'];
    if (x.held > 0.0005) return ['Held for review', 'stopped'];
    if (x.coming > 0.0005) return ['Coming from supplier', 'info'];
    return ['Waiting for stock', 'attention'];
  };

  /* ================================================================ choosing the store */
  SCR.ChooseStore = function (p) {
    var ctx = UI.use(), S = ctx.S;
    return html`<div className="cards">${p.list.map(function (k) {
      var x = S.stores[k], live = k === 'STORE', ready = live ? Object.keys(SCR.storeLines(S).filter(function (y) { return y.ready > 0.0005; }).reduce(function (o, y) { o[y.prn.id] = 1; return o; }, {})).length : 0;
      var items = live ? Object.keys(S.store.on).filter(function (it) { return S.store.on[it] > 0; }).length : 0;
      return html`<button key=${k} type="button" className="dcard" onClick=${function () { p.pick(k); }}>
        <span className="h"><b>${x.name}</b><${UI.Tag} tone=${live ? 'done' : 'neutral'}>${live ? 'Live' : 'Nothing recorded yet'}</${UI.Tag}></span>
        <small className="muted">${(x.location || '') + ' · ' + S.branches[x.branch].name}</small>
        <span className="l"><span>PRNs ready to pack</span><span className=${ready ? 'warn-t' : ''}>${ready}</span></span>
        <span className="l"><span>Items on the shelves</span><span>${items}</span></span>
      </button>`; })}</div>`;
  };

  /* ================================================================ home: the live board */
  var lane = function (title, dot, list, empty) {
    return html`<div className="lane"><div className="lane-h"><i style=${{ background: dot }}></i><b>${title}</b><span className="n">${list.length}</span></div>
      <div className="lane-b">${list.length ? list : html`<div className="lane-e">${empty}</div>`}</div></div>`;
  };
  var lcard = function (key, go, title, sub, chips) {
    return html`<button key=${key} type="button" className="lcard" onClick=${go}><b>${title}</b><span>${sub}</span>${chips && chips.length ? html`<span className="lchips">${chips.map(function (c, i) { return html`<${UI.Tag} key=${i} tone=${c[1]}>${c[0]}</${UI.Tag}>`; })}</span>` : null}</button>`;
  };
  var itemsText = function (ls) { return ls.slice(0, 2).map(function (l) { return ERP.q(l.qty, l.item) + ' ' + ERP.iname(l.item); }).join(', ') + (ls.length > 2 ? ' + ' + (ls.length - 2) + ' more' : ''); };
  SCR.StoreHome = function () {
    var ctx = UI.use(), S = ctx.S, g = gate(ctx), mS = useState(false); if (g) return g;
    var sl = SCR.storeLines(S), by = {};
    sl.forEach(function (x) { if (x.ready > 0.0005) { var o = by[x.prn.id] = by[x.prn.id] || { prn: x.prn, ls: [] }; o.ls.push({ item: x.item, qty: x.ready }); } });
    var ready = Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return a.prn.need < b.prn.need ? -1 : 1; });
    var out = S.challans.filter(function (d) { return d.from === 'STORE'; });
    var road = out.filter(function (d) { return d.status === 'transit'; }), part = out.filter(function (d) { return d.status === 'part'; });
    var waits = SCR.storeQueue(S).filter(function (o) { return o.key === 'wait' || o.key === 'held'; }).sort(function (a, b) { return a.prn.need < b.prn.need ? -1 : 1; });
    var inc = []; S.pos.forEach(function (po) { if (po.status !== 'approved') return; po.locs.forEach(function (l) { if (l.place !== 'STORE') return; var left = Object.keys(l.items).filter(function (it) { return (l.rcv[it] || 0) < l.items[it] - 0.0005; }); if (left.length) inc.push({ po: po, l: l, left: left, late: po.expected < ERP.TODAY, part: Object.keys(l.rcv).some(function (it) { return l.rcv[it] > 0; }) }); }); });
    var got = ERP.siteReceipts(S, ['STORE']).filter(function (gr) { return ERP.days(gr.date, ERP.TODAY) <= 7; });
    var dms = (S.dmgs || []).filter(function (d) { return d.status === 'pending'; });
    var short = ERP.storeRows(S).filter(function (r) { return r.st.k === 'short'; });
    var held = sl.filter(function (x) { return x.held > 0.0005; }).length;
    var act = function (o) { return html`<button key=${o.t} type="button" className=${'hact' + (o.pri ? ' pri' : '')} onClick=${o.go}><span className="ic"><${UI.Icon} name=${o.icon} size=${20} /></span><span><b>${o.t}</b><small>${o.s}</small></span>${o.n != null ? html`<span className=${'n' + (o.n ? '' : ' z')}>${o.n}</span>` : null}</button>`; };
    var poCard = function (x) { var left = x.left.map(function (it) { return { item: it, qty: x.l.items[it] - (x.l.rcv[it] || 0) }; }); return lcard(x.po.id, function () { ctx.nav('grn'); }, x.po.id + ' · ' + ERP.SUPPLIERS[x.po.sup].name, itemsText(left), [[x.late ? ERP.days(x.po.expected, ERP.TODAY) + ' days late' : 'due ' + ERP.d(x.po.expected), x.late ? 'stopped' : 'info']]); };
    return html`<${R.Fragment}>
      <div className="home-acts">${[
        { t: 'Pack & dispatch', s: 'PRNs ready to go out', icon: 'truck', pri: true, n: ready.length, go: function () { ctx.nav('dispatch'); } },
        { t: 'Receive', s: 'Orders due from suppliers', icon: 'down', n: inc.length, go: function () { ctx.nav('grn'); } },
        { t: 'Stock audit', s: 'Count the shelves', icon: 'check', go: function () { ctx.nav('audit'); } }].map(act)}</div>
      <section className="board">
        <header className="board-h"><h3>Going out</h3><span className="muted">What the store still has to send, and what is on the road. Once the site receives it, it leaves the board.</span><span className="sp"></span><${UI.Btn} kind="sm" onClick=${function () { ctx.nav('fulfil'); }}>PRNs to fulfil</${UI.Btn}></header>
        <div className="lanes">
          ${lane('Waiting for stock', 'var(--c4)', waits.map(function (o) { return lcard(o.prn.id, function () { ctx.nav('fulfilPrn', { id: o.prn.id }); }, o.prn.id + ' · ' + ERP.pname(S, o.prn.project), itemsText(o.ls.filter(function (x) { return x.toSend > 0.0005; }).map(function (x) { return { item: x.item, qty: x.toSend }; })), [[o.st[0], o.st[1]]].concat(o.late ? [['late', 'stopped']] : [])); }), 'Nothing waiting for stock.')}
          ${lane('Ready to pack', 'var(--c3)', ready.map(function (o) { var late = o.prn.need < ERP.TODAY; return lcard(o.prn.id, function () { ctx.nav('dispatchTo', { project: o.prn.project }); }, o.prn.id + ' · ' + ERP.pname(S, o.prn.project), itemsText(o.ls), [[late ? 'late · needed ' + ERP.d(o.prn.need) : 'needed ' + ERP.d(o.prn.need), late ? 'stopped' : 'neutral']]); }), 'Nothing waiting to be packed.')}
          ${lane('On the road', 'var(--c1)', road.map(function (d) { var n = ERP.days(d.date, ERP.TODAY); return lcard(d.id, function () { ctx.nav('challan', { id: d.id }); }, d.id + ' · ' + ERP.pname(S, d.to), itemsText(d.lines), [[n ? 'sent ' + ERP.dW(n) + ' ago' : 'sent today', n > 3 ? 'attention' : 'info']].concat(d.vehicle ? [[d.vehicle, 'neutral']] : [])); }), 'Nothing on the road.')}
          ${lane('Part received', 'var(--c2)', part.map(function (d) { return lcard(d.id, function () { ctx.nav('challan', { id: d.id }); }, d.id + ' · ' + ERP.pname(S, d.to), ERP.num(ERP.dcLeft(d)) + ' not received yet', [['short at site', 'stopped']]); }), 'No challan short at a site.')}
        </div>
      </section>
      <section className="board">
        <header className="board-h"><h3>Coming in</h3><span className="muted">Orders delivering to the store</span><span className="sp"></span><${UI.Btn} kind="sm" onClick=${function () { ctx.nav('grn'); }}>Receive</${UI.Btn}></header>
        <div className="lanes l3">
          ${lane('Due', 'var(--c1)', inc.filter(function (x) { return !x.late && !x.part; }).map(poCard), 'Nothing due.')}
          ${lane('Late', 'var(--red)', inc.filter(function (x) { return x.late && !x.part; }).map(poCard), 'Nothing late.')}
          ${lane('Part received', 'var(--c2)', inc.filter(function (x) { return x.part; }).map(poCard), 'No order part received.')}
        </div>
      </section>
      <div className="home-2">
        <div className="card needs"><header className="card-h"><h3>Damage & missing</h3><span className="sp"></span><${UI.Btn} kind="sm" icon="alert" onClick=${function () { mS[1](true); }}>Report damage</${UI.Btn}></header>
          ${dms.length || held ? html`<div className="need-list">${dms.map(function (d) { return html`<div key=${d.id} className="need"><i className=${d.chain.level === 1 ? 'y' : 'n'}></i><span className="t"><b>${d.id + ' · ' + d.lines.map(function (l) { return ERP.LOSS[l.kind].toLowerCase() + ' ' + ERP.q(l.qty, l.item) + ' ' + ERP.iname(l.item); }).join(', ')}</b><span>${(d.chain.level === 1 ? 'With Procurement to check' : 'With Management to approve') + ' · reported ' + ageText(d.date)}</span></span><span className="a"><${UI.Btn} kind="sm" onClick=${function () { ctx.nav('loss', { id: d.id }); }}>Open</${UI.Btn}></span></div>`; })}</div>` : html`<div className="empty" style=${{ textAlign: 'left' }}>Nothing waiting. Damage and missing notes appear here until Management has approved them.</div>`}</div>
        <div className="card needs"><header className="card-h"><h3>Running short</h3><span className="sp"></span><${UI.Btn} kind="sm" onClick=${function () { ctx.nav('stock', { flt: 'short' }); }}>Stock</${UI.Btn}></header>
          ${short.length ? html`<div className="need-list">${short.map(function (r) { return html`<div key=${r.item} className="need"><i className="r"></i><span className="t"><b>${ERP.iname(r.item)}</b><span>${ERP.q(Math.max(0, r.free), r.item) + ' free · PRNs still need ' + ERP.q(r.need, r.item) + (r.order ? ' · ' + ERP.q(r.order, r.item) + ' on order' : '')}</span></span><span className="a"><${UI.Btn} kind="sm" onClick=${function () { ctx.nav('sreqs', { item: r.item }); }}>Request</${UI.Btn}><${UI.Btn} kind="sm" onClick=${function () { ctx.nav('stockItem', { item: r.item }); }}>Open</${UI.Btn}></span></div>`; })}</div>` : html`<div className="empty" style=${{ textAlign: 'left' }}>Nothing is short. Procurement watches this too.</div>`}</div>
      </div>
      ${mS[0] ? html`<${SCR.MarkLoss} onClose=${function () { mS[1](false); }} />` : null}
    </${R.Fragment}>`;
  };

  /* ================================================================ PRNs to fulfil
     What the store has to send, PRN by PRN with every line against the stock on the shelf — or item by item,
     everything it owes against what it holds. Delivered PRNs leave the list; Reports keep them. */
  var KEYS = { todo: ['ready', 'held', 'wait'], ready: ['ready'], wait: ['wait'], held: ['held'], road: ['road'] };
  var ORDER = { ready: 0, held: 1, wait: 2, road: 3 };
  var fpCell = function (label, v, cls) { return html`<span data-l=${label} className=${cls || ''}>${v}</span>`; };
  SCR.Fulfil = function () {
    var ctx = UI.use(), S = ctx.S, g = gate(ctx), fS = useState('todo'), qS = useState('');
    var vS = useState(function () { try { return localStorage.getItem('ajp.fulfilview') || 'prn'; } catch (e) { return 'prn'; } });
    var fold = UI.useFold(qS[0]), ctl = function (id) { return 'fl-' + id.replace(/\W/g, ''); };
    if (g) return g;
    var setView = function (v) { vS[1](v); try { localStorage.setItem('ajp.fulfilview', v); } catch (e) { /* only a convenience */ } };
    var all = SCR.storeQueue(S), live = all.filter(function (o) { return o.key !== 'done'; }), gone = all.length - live.length;
    var n = { todo: 0, ready: 0, held: 0, wait: 0, road: 0 }; live.forEach(function (o) { n[o.key]++; if (o.key !== 'road') n.todo++; });
    var words = qS[0].trim().toLowerCase().split(/\s+/).filter(Boolean);
    var hay = function (o) { return (o.prn.id + ' ' + ERP.pname(S, o.prn.project) + ' ' + o.ls.map(function (x) { return x.item + ' ' + ERP.iname(x.item); }).join(' ')).toLowerCase(); };
    var list = live.filter(function (o) { return KEYS[fS[0]].indexOf(o.key) >= 0 && words.every(function (w) { return hay(o).indexOf(w) >= 0; }); })
      .sort(function (a, b) { return ORDER[a.key] - ORDER[b.key] || (a.prn.need < b.prn.need ? -1 : a.prn.need > b.prn.need ? 1 : a.prn.id < b.prn.id ? -1 : 1); });
    var chip = function (k, l) { return { label: l, n: n[k], on: fS[0] === k, go: function () { fS[1](k); } }; };
    var pack = function (o) { return o.ready.length && ctx.role === 'STORE' ? html`<${UI.Btn} kind="sm pri" icon="truck" onClick=${function () { ctx.nav('dispatchTo', { project: o.prn.project }); }}>Pack</${UI.Btn}>` : null; };
    /* the To send tabs list what is still to send; On the road lists what the site has not received yet */
    var roadTab = fS[0] === 'road', linesOf = function (o) { return o.ls.filter(function (x) { return roadTab ? x.road > 0.0005 : x.toSend > 0.0005; }); };
    var card = function (o) {
      var sentAll = o.ls.filter(function (x) { return x.toSend < 0.0005; }).length, shown = linesOf(o);
      var rest = o.ls.filter(function (x) { return shown.indexOf(x) < 0; }), rRoad = rest.filter(function (x) { return x.road > 0.0005; }).length, rSend = rest.filter(function (x) { return x.toSend > 0.0005; }).length, rDone = rest.length - rRoad - rSend;
      var nI = function (k) { return k + (k === 1 ? ' item ' : ' items '); }, restText = [rSend ? nI(rSend) + 'still to send' : '', rRoad ? nI(rRoad) + 'on the road' : '', rDone ? nI(rDone) + 'delivered' : ''].filter(Boolean).join(' · ');
      var op = fold.is(o.prn.id), toSendN = o.ls.filter(function (x) { return x.toSend > 0.0005; }).length, readyN = o.ls.filter(function (x) { return x.ready > 0.0005; }).length, roadN = o.ls.filter(function (x) { return x.road > 0.0005; }).length;
      return html`<article key=${o.prn.id} className=${'fp-card' + (o.late ? ' late' : '') + (op ? ' open' : '')}>
        <header className="fp-h">
          <${UI.FoldHead} open=${op} ctl=${ctl(o.prn.id)} id=${o.prn.id} site=${ERP.pname(S, o.prn.project)} count=${roadTab ? roadN + (roadN === 1 ? ' item' : ' items') + ' on the road' : toSendN + (toSendN === 1 ? ' item' : ' items') + ' to send' + (readyN ? ' · ' + readyN + ' ready now' : '')} onClick=${function () { fold.flip(o.prn.id); }} />
          <${UI.Tag} tone=${o.st[1]}>${o.st[0]}</${UI.Tag}>
          <${UI.Tag} tone=${o.late ? 'stopped' : 'neutral'}>${(o.late ? 'late · ' : '') + 'needed ' + ERP.d(o.prn.need)}</${UI.Tag}>
          <span className="sp"></span>${pack(o)}
          <${UI.Btn} kind="sm" onClick=${function () { ctx.nav('fulfilPrn', { id: o.prn.id }); }}>View</${UI.Btn}>
        </header>
        <div className="fp-sub">${'Raised ' + ERP.d(o.prn.raised) + ' by ' + ERP.uname(S, o.prn.by) + ' · ' + sentAll + ' of ' + o.ls.length + (o.ls.length === 1 ? ' item' : ' items') + ' sent by the store'}</div>
        ${op ? html`<${R.Fragment}><div className="fp-t" id=${ctl(o.prn.id)}>
          <div className="fp-r fp-hd" aria-hidden="true"><span>Item</span><span>Asked</span><span>Sent till date</span><span>To send</span><span>In store</span><span>Ready now</span><span>Status</span></div>
          ${shown.map(function (x) { var st = lineState(x), lowShelf = x.toSend > 0.0005 && x.on < x.toSend - x.coming - 0.0005;
            var extra = [x.held > 0.0005 ? num(x.held) + ' held for review' : '', x.coming > 0.0005 ? num(x.coming) + ' coming to the store' : '', x.road > 0.0005 ? num(x.road) + (x.short > 0.0005 && x.short >= x.road - 0.0005 ? ' not received at site' : ' on the road') : ''].filter(Boolean).join(' · ');
            return html`<div key=${x.idx} className="fp-r">
              <span className="fp-i">${avatar(x.item, 34)}<span><b>${ERP.iname(x.item)}</b><small>${x.item + ' · ' + unit(x.item)}</small></span></span>
              ${fpCell('Asked', num(x.asked))}${fpCell('Sent till date', x.sent > 0.0005 ? num(x.sent) : '—')}
              ${fpCell('To send', x.toSend > 0.0005 ? num(x.toSend) : '—', 'fp-send')}
              ${fpCell('In store', num(x.on), lowShelf ? 'bad-t' : '')}
              ${fpCell('Ready now', x.ready > 0.0005 ? num(x.ready) : '—', x.ready > 0.0005 ? 'good-t' : '')}
              <span className="fp-st"><${UI.Tag} tone=${st[1]}>${st[0]}</${UI.Tag}>${extra ? html`<small>${extra}</small>` : null}</span>
            </div>`; })}
        </div>
        ${restText ? html`<div className="fp-more">${'Also on this PRN: ' + restText + '. '}<button type="button" className="btn link" onClick=${function () { ctx.nav('fulfilPrn', { id: o.prn.id }); }}>See every line</button></div>` : null}</${R.Fragment}>` : null}
      </article>`;
    };
    /* item by item: everything the PRNs in view still need from the store, against the shelf */
    var items = function () {
      var by = {};
      list.forEach(function (o) { linesOf(o).forEach(function (x) { var a = by[x.item] = by[x.item] || { item: x.item, prns: [], send: 0, ready: 0, held: 0, coming: 0, road: 0 }; if (a.prns.indexOf(o.prn.id) < 0) a.prns.push(o.prn.id); a.send += x.toSend; a.ready += x.ready; a.held += x.held; a.coming += x.coming; a.road += x.road; }); });
      return Object.keys(by).map(function (it) { var a = by[it], r = ERP.storeRow(S, it), short = r3(a.send - a.ready - a.held - a.coming), u = function (v) { return v > 0.0005 ? num(v) : '—'; };
        var st = a.send < 0.0005 ? ['On the road', 'info'] : short > 0.0005 ? ['Short ' + num(short), 'stopped'] : a.coming > 0.0005 ? ['Waiting for supplier', 'info'] : a.held > 0.0005 ? ['Part held for review', 'stopped'] : ['Ready', 'done'];
        return { i: ERP.iname(it), c: it + ' · ' + unit(it), n: a.prns.length, prns: a.prns.slice(0, 3).join(', ') + (a.prns.length > 3 ? ' …' : ''), send: u(a.send), _s_send: a.send, sendTone: a.send > 0.0005 ? 'warn' : '', ready: u(a.ready), readyTone: a.ready > 0.0005 ? 'good' : '', on: num(r.on), _s_on: r.on, onTone: r.on < a.send - a.coming - 0.0005 ? 'bad' : '', free: num(Math.max(0, r.free)), held: u(a.held), coming: u(a.coming), road: u(a.road), st: st, _go: ['stockItem', { item: it }], _key: it }; })
        .sort(function (a, b) { return b._s_send - a._s_send; });
    };
    return html`<${R.Fragment}>
      <div className="st-tools">
        <label className="tb-s" style=${{ flex: '1 1 240px', maxWidth: '420px' }}><${UI.Icon} name="search" /><input type="search" value=${qS[0]} placeholder="Find a PRN, site or item" aria-label="Find a PRN, site or item" onChange=${function (e) { qS[1](e.target.value); }} /></label>
        ${vS[0] === 'prn' ? fold.btn(list.map(function (o) { return o.prn.id; })) : null}
        <span className="sp" style=${{ flex: 1 }}></span>
        <span className="seg" role="group" aria-label="View"><button type="button" className=${vS[0] === 'prn' ? 'on' : ''} onClick=${function () { setView('prn'); }}>By PRN</button><button type="button" className=${vS[0] === 'item' ? 'on' : ''} onClick=${function () { setView('item'); }}>By item</button></span>
        ${ctx.role === 'STORE' && n.ready ? html`<${UI.Btn} kind="pri" icon="truck" onClick=${function () { ctx.nav('dispatch'); }}>Pack & dispatch</${UI.Btn}>` : null}
      </div>
      <${UI.Chips} items=${[chip('todo', 'To send'), chip('ready', 'Ready now'), chip('wait', 'Waiting for stock'), chip('held', 'Held for review'), chip('road', 'On the road')]} />
      ${vS[0] === 'prn'
        ? html`<div className="fp-list">${list.map(card)}${!list.length ? html`<${UI.Card}><${UI.Empty} title=${words.length ? 'Nothing matches “' + qS[0] + '”' : fS[0] === 'road' ? 'Nothing on the road' : 'Nothing to send'}>${fS[0] === 'road' ? 'Every challan the store sent has been received at site.' : 'When Procurement tells the store to send something, or orders it to the store for a PRN, it shows here.'}</${UI.Empty}></${UI.Card}>` : null}</div>`
        : html`<${UI.Card} flush=${true} foot="To send is everything these PRNs still need from the store. In store is on the shelf now; free is what no PRN or review is holding. Click an item for its stock and movement.">
          <${UI.Table} cols=${[{ k: 'i', label: 'Item', sub: 'c' }, { k: 'n', label: 'PRNs', al: 'r', sub: 'prns' }, { k: 'send', label: 'To send', al: 'r' }, { k: 'ready', label: 'Ready now', al: 'r' }, { k: 'on', label: 'In store', al: 'r' }, { k: 'free', label: 'Free', al: 'r' }, { k: 'held', label: 'Held', al: 'r' }, { k: 'coming', label: 'Coming in', al: 'r' }, { k: 'road', label: 'On the road', al: 'r' }, { k: 'st', label: 'Status', kind: 'tag' }]}
            rows=${items()} nav=${ctx.nav} maxh=${620} minw=${1040} empty="Nothing to send." />
        </${UI.Card}>`}
      <p className="muted fp-foot">${(gone ? gone + (gone === 1 ? ' PRN has' : ' PRNs have') + ' been delivered in full and left this list. ' : 'A PRN leaves this list once the site has received everything the store sent. ') + 'Every challan stays in Reports, with the site’s acknowledgement slips.'}
        <button type="button" className="btn link" onClick=${function () { ctx.nav('report', { id: 'dcbook' }); }}>Challans sent</button></p>
    </${R.Fragment}>`;
  };
  SCR.FulfilPrn = function (p) {
    var ctx = UI.use(), S = ctx.S, r = findBy(S.prns, p.id); if (!r) return html`<${UI.Empty} title="No such PRN" />`;
    var o = SCR.storeQueue(S).filter(function (x) { return x.prn.id === r.id; })[0], ls = o ? o.ls : [], st = o ? o.st : ['Not the store’s', 'neutral'], ready = o && o.ready.length > 0;
    var dcs = S.challans.filter(function (d) { return d.from === 'STORE' && d.lines.some(function (l) { return l.prn === r.id; }); });
    var dms = (S.dmgs || []).filter(function (d) { return d.lines.some(function (l) { return l.prn === r.id; }); });
    var tot = function (k) { return ERP.sum(ls, function (x) { return x[k]; }); };
    return html`<${R.Fragment}>
      <div className="gap"><${UI.Tag} tone=${st[1]}>${st[0]}</${UI.Tag}><span style=${{ flex: 1 }}></span>
        <${UI.Btn} icon="eye" onClick=${function () { ctx.nav('prn', { id: r.id }); }}>Open the PRN</${UI.Btn}>
        ${ready && ctx.role === 'STORE' ? html`<${UI.Btn} kind="pri" icon="truck" onClick=${function () { ctx.nav('dispatchTo', { project: r.project }); }}>Pack for ${ERP.pname(S, r.project)}</${UI.Btn}>` : null}</div>
      ${o && o.key === 'done' ? html`<${UI.Banner} tone="ok">Delivered — everything the store had to send on ${r.id} has reached ${ERP.pname(S, r.project)}. It no longer shows under PRNs to fulfil.</${UI.Banner}>` : null}
      <${UI.KV} items=${[['Site', ERP.pname(S, r.project)], ['Raised', ERP.d(r.raised), ERP.uname(S, r.by)], ['Needed by', ERP.d(r.need, true), o && o.late ? 'late' : ''], ['To send', ls.filter(function (x) { return x.toSend > 0.0005; }).length + ' of ' + ls.length + (ls.length === 1 ? ' item' : ' items'), tot('ready') > 0.0005 ? o.ready.length + ' ready now' : '']]} />
      <${UI.Card} title="What to send, item by item" sub="To send is what the store still owes this PRN. In store is on the shelf now; ready now is set aside for this PRN and not held for review." flush=${true}>
        <${UI.Table} tools=${false} maxh=${460} cols=${[{ k: 'i', label: 'Item', sub: 'c' }, { k: 'q', label: 'Asked', al: 'r' }].concat(ls.some(function (x) { return Math.abs((x.l.store || 0) + x.coming - x.asked) > 0.0005; }) ? [{ k: 'fs', label: 'From the store', al: 'r' }] : []).concat([{ k: 's', label: 'Sent till date', al: 'r' }, { k: 'ts', label: 'To send', al: 'r' }, { k: 'on', label: 'In store', al: 'r' }, { k: 'rd', label: 'Ready now', al: 'r' }]).concat(tot('held') > 0.0005 ? [{ k: 'h', label: 'Held', al: 'r' }] : []).concat(tot('coming') > 0.0005 ? [{ k: 'cm', label: 'Coming in', al: 'r' }] : []).concat(tot('road') > 0.0005 ? [{ k: 'rw', label: 'On the road', al: 'r' }] : []).concat([{ k: 'st', label: 'Status', kind: 'tag' }])}
          rows=${ls.map(function (x) { var low = x.toSend > 0.0005 && x.on < x.toSend - x.coming - 0.0005; return { i: ERP.iname(x.item), c: x.item + ' · ' + unit(x.item), q: num(x.asked), fs: x.l.store + x.coming > 0.0005 ? num(x.l.store + x.coming) : '—', s: x.sent ? num(x.sent) : '—', ts: x.toSend > 0.0005 ? num(x.toSend) : '—', tsTone: x.toSend > 0.0005 ? 'warn' : '', on: num(x.on), onTone: low ? 'bad' : '', rd: x.ready > 0.0005 ? num(x.ready) : '—', rdTone: x.ready > 0.0005 ? 'good' : '', h: x.held > 0.0005 ? num(x.held) : '—', hTone: x.held > 0.0005 ? 'bad' : '', cm: x.coming > 0.0005 ? num(x.coming) : '—', rw: x.road > 0.0005 ? num(x.road) : '—', st: lineState(x), _go: ['stockItem', { item: x.item }], _key: x.idx }; })} nav=${ctx.nav} minw=${900} />
      </${UI.Card}>
      <${UI.Card} title="Challans from the store" flush=${true}><${SCR.DcTable} list=${dcs} papers=${true} empty="Nothing sent from the store for this PRN yet." /></${UI.Card}>
      ${dms.length ? html`<${UI.Card} title="Damage and missing on this PRN" flush=${true}><${UI.Table} tools=${false} cols=${[{ k: 'id', label: 'Note', kind: 'code' }, { k: 'w', label: 'What' }, { k: 'st', label: 'Status', kind: 'tag' }]} rows=${dms.map(function (d) { return { id: d.id, w: d.lines.filter(function (l) { return l.prn === r.id; }).map(function (l) { return ERP.LOSS[l.kind] + ' ' + ERP.q(l.qty, l.item) + ' ' + ERP.iname(l.item); }).join(', '), st: lossTag(d), _go: ['loss', { id: d.id }], _key: d.id }; })} nav=${ctx.nav} /></${UI.Card}>` : null}
    </${R.Fragment}>`;
  };

  /* ================================================================ pack & dispatch
     One clear path, the way a dark store packs an order: choose the PRNs going on this vehicle, count each item
     into it and tick it, then — at the end — say why anything is short, check the challan and dispatch. */
  var readyFor = function (S) {
    var out = [];
    SCR.storeQueue(S).forEach(function (o) { o.ls.forEach(function (x) { if (x.ready > 0.0005) out.push(x); }); });
    return out.sort(function (a, b) { return a.prn.need < b.prn.need ? -1 : a.prn.need > b.prn.need ? 1 : a.prn.id < b.prn.id ? -1 : a.prn.id > b.prn.id ? 1 : a.idx - b.idx; });
  };
  var HOW = [['Choose the PRNs', 'Tick what goes on this vehicle. One challan per site.'], ['Pack each item', 'Count it into the vehicle and tick it. Sending less? Lower the number.'], ['Check and dispatch', 'Say why anything is short, enter the vehicle, send.']];
  var howStrip = function () { return html`<div className="dp-how">${HOW.map(function (h, i) { return html`<div key=${i}><i>${i + 1}</i><span><b>${h[0]}</b>${h[1]}</span></div>`; })}</div>`; };
  SCR.Pack = function () {
    var ctx = UI.use(), S = ctx.S, g = gate(ctx); if (g) return g;
    var by = {};
    readyFor(S).forEach(function (x) { var o = by[x.prn.project] = by[x.prn.project] || { p: x.prn.project, prns: {}, ls: [], need: x.prn.need }; o.prns[x.prn.id] = 1; o.ls.push(x); if (x.prn.need < o.need) o.need = x.prn.need; });
    var sites = Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return a.need < b.need ? -1 : 1; });
    return html`<${R.Fragment}>
      ${howStrip()}
      ${sites.length ? html`<div className="dp-sites">${sites.map(function (o) {
        var late = o.need < ERP.TODAY, np = Object.keys(o.prns).length, more = o.ls.length - 6, go = function () { ctx.nav('dispatchTo', { project: o.p }); };
        return html`<article key=${o.p} className=${'dp-site' + (late ? ' late' : '')}>
          <header className="dp-site-h"><span className="ic"><${UI.Icon} name="truck" size=${22} /></span>
            <span className="t"><b>${ERP.pname(S, o.p)}</b><small>${np + (np === 1 ? ' PRN · ' : ' PRNs · ') + o.ls.length + (o.ls.length === 1 ? ' item ready to go' : ' items ready to go')}</small></span>
            <${UI.Tag} tone=${late ? 'stopped' : 'neutral'}>${(late ? 'late · ' : '') + 'needed ' + ERP.d(o.need)}</${UI.Tag}></header>
          <div className="dp-site-l">${o.ls.slice(0, 6).map(function (x) { return html`<div key=${x.prn.id + ':' + x.idx}><span className="code">${x.prn.id}</span><b className="q">${ERP.q(x.ready, x.item)}</b><span>${ERP.iname(x.item)}</span></div>`; })}${more > 0 ? html`<div className="more">${'+ ' + more + ' more'}</div>` : null}</div>
          <footer className="dp-site-f"><${UI.Btn} kind="pri" icon="truck" onClick=${go}>${'Pack for ' + ERP.pname(S, o.p)}</${UI.Btn}></footer>
        </article>`; })}</div>`
        : html`<${UI.Card}><${UI.Empty} title="Nothing is ready to pack">When Procurement tells the store to send something, or an order for a PRN arrives, it shows here — site by site.</${UI.Empty}></${UI.Card}>`}
    </${R.Fragment}>`;
  };

  /* Pack for one site, in three steps. Nothing is saved until Dispatch. */
  var STEPS = [['pick', 'Choose PRNs'], ['pack', 'Pack items'], ['send', 'Check & dispatch']];
  var WHY = { dmg: 'Damaged', mis: 'Missing', later: 'Send later', split: 'Split' };
  SCR.PackTo = function (p) {
    var ctx = UI.use(), S = ctx.S, g = gate(ctx);
    var lines = readyFor(S).filter(function (x) { return x.prn.project === p.project; });
    var prns = lines.map(function (x) { return x.prn; }).filter(function (r, i, a) { return a.indexOf(r) === i; });
    var selS = useState(function () { var o = {}; prns.forEach(function (r) { o[r.id] = true; }); return o; });
    var stepS = useState('pick'), pkS = useState({}), vS = useState({ vehicle: '', driver: '', mode: 'OWN', transporter: '' }), doneS = useState(null);
    if (g) return g;
    if (doneS[0]) {
      var dc = doneS[0].dc ? findBy(S.challans, doneS[0].dc) : null, dm = doneS[0].dm ? findBy(S.dmgs, doneS[0].dm) : null;
      return html`<div className="pack-done">
        <div className="pd-ic"><${UI.Icon} name="check" size=${34} /></div>
        <h2>${dc ? dc.id + ' is on its way to ' + ERP.pname(S, p.project) : 'Shortfall reported'}</h2>
        <p className="muted">${dc ? dc.lines.length + (dc.lines.length === 1 ? ' item' : ' items') + ' · vehicle ' + dc.vehicle + '. The site acknowledges it when it arrives.' : 'Nothing went out on a challan.'}${dm ? ' ' + dm.id + ' (' + dm.lines.map(function (l) { return ERP.LOSS[l.kind].toLowerCase() + ' ' + ERP.q(l.qty, l.item) + ' ' + ERP.iname(l.item); }).join(', ') + ') is with Procurement to check, then Management.' : ''}</p>
        <div className="gap" style=${{ justifyContent: 'center' }}>${dc ? html`<${SCR.DocMenu} kind="pri" label="Challan papers" items=${SCR.dcDocs(ctx, dc)} />` : null}${dc ? html`<${UI.Btn} onClick=${function () { ctx.nav('challan', { id: dc.id }); }}>Open the challan</${UI.Btn}>` : null}${dm ? html`<${UI.Btn} onClick=${function () { ctx.nav('loss', { id: dm.id }); }}>Open ${dm.id}</${UI.Btn}>` : null}<${UI.Btn} onClick=${function () { ctx.nav('dispatch'); }}>Pack for another site</${UI.Btn}></div>
      </div>`;
    }
    if (!lines.length) return html`<${UI.Card}><${UI.Empty} title=${'Nothing is ready for ' + ERP.pname(S, p.project)}>Everything set aside for this site has gone out, or is held for review.</${UI.Empty}></${UI.Card}>`;
    var site = ERP.pname(S, p.project), key = function (x) { return x.prn.id + ':' + x.idx; };
    var picked = lines.filter(function (x) { return selS[0][x.prn.id]; }), nPrn = prns.filter(function (r) { return selS[0][r.id]; }).length;
    var pk = pkS[0], setPk = function (k, o) { var n = Object.assign({}, pk); n[k] = Object.assign({}, n[k] || {}, o); pkS[1](n); };
    var go = function (st) { stepS[1](st); try { G.scrollTo(0, 0); } catch (e) { /* ignore */ } };
    /* one line, worked out from what the keeper has typed: how much goes, how much is short, and why */
    var stateOf = function (x) {
      var v = pk[key(x)] || {}, q = v.qty === undefined ? x.ready : Number(v.qty) || 0, gap = r3(x.ready - q), over = q > x.ready + 0.0005, why = v.why || '';
      var dmg = 0, mis = 0, later = 0;
      if (gap > 0.0005) { if (why === 'dmg') dmg = gap; else if (why === 'mis') mis = gap; else if (why === 'later') later = gap; else if (why === 'split') { dmg = Number(v.dmg) || 0; mis = Number(v.mis) || 0; later = Number(v.later) || 0; } }
      var adds = Math.abs(dmg + mis + later - gap) < 0.0005, photo = dmg < 0.0005 || (v.photos || []).length > 0;
      return { v: v, q: q, gap: gap > 0.0005 ? gap : 0, over: over, packed: !!v.done, dmg: dmg, mis: mis, later: later, reason: gap < 0.0005 ? 'ok' : !why ? 'none' : !adds ? 'split' : !photo ? 'photo' : 'ok' };
    };
    var states = picked.map(stateOf), stOf = function (x) { return states[picked.indexOf(x)]; };
    var nPacked = states.filter(function (s) { return s.packed && !s.over; }).length, overN = states.filter(function (s) { return s.over; }).length;
    var shortL = picked.filter(function (x, i) { return states[i].gap > 0.0005; }), going = picked.filter(function (x, i) { return states[i].q > 0.0005; });
    var count = function (r) { return states.filter(function (s) { return s.reason === r; }).length; }, lossN = states.filter(function (s) { return s.dmg > 0.0005 || s.mis > 0.0005; }).length;
    var blocker = count('none') ? 'Choose a reason for ' + count('none') + (count('none') === 1 ? ' item' : ' items') : count('split') ? 'The split must add up to what is short' : count('photo') ? 'Add a photo of the damage' : going.length && !vS[0].vehicle.trim() ? 'Enter the vehicle number' : !going.length && !lossN ? 'Nothing is going out — every short item waits for the next trip' : '';
    var send = function () {
      var res = null;
      var r = ctx.act(function (N) { var o = ERP.pack(N, ctx.uid, p.project, { vehicle: vS[0].vehicle, driver: vS[0].driver, mode: vS[0].mode, transporter: vS[0].transporter, picks: picked.map(function (x, i) { var s = states[i]; return { prn: x.prn.id, idx: x.idx, qty: s.q, damaged: s.dmg, missing: s.mis, later: s.later, photos: s.v.photos || [], note: s.v.note || '' }; }) }); res = { dc: o.dc && o.dc.id, dm: o.dm && o.dm.id }; return (o.dc ? o.dc.id + ' dispatched to ' + ERP.pname(N, p.project) + '.' : '') + (o.dm ? ' ' + o.dm.id + ' sent to Procurement.' : ''); });
      if (r !== undefined && res) doneS[1](res);
    };
    var at = STEPS.map(function (x) { return x[0]; }).indexOf(stepS[0]);
    var tip = function (n, title, sub) { return html`<div className="dp-tip"><span className="n">${n}</span><span><b>${title}</b>${sub ? html`<span>${sub}</span>` : null}</span></div>`; };
    var restOf = function (x) { var rest = r3(x.toSend - x.ready); return rest > 0.0005 ? 'Not on this trip: ' + ERP.q(rest, x.item) + ' more, ' + (x.held > 0.0005 ? 'held for review' : x.coming > 0.0005 ? 'coming from the supplier' : 'waiting for stock') + '.' : ''; };
    var chip = function (s) { return s.reason === 'ok' ? html`<${UI.Tag} tone="done">${'✓ ' + WHY[s.v.why]}</${UI.Tag}>` : html`<${UI.Tag} tone="attention">${s.reason === 'none' ? 'Reason needed' : s.reason === 'split' ? 'Split must add up' : 'Photo needed'}</${UI.Tag}>`; };
    return html`<${R.Fragment}>
      <div className="pk-steps" role="list" aria-label="Steps">${STEPS.map(function (x, i) { var on = i === at, past = i < at; return html`<button key=${x[0]} type="button" role="listitem" className=${'pk-step' + (on ? ' on' : past ? ' past' : '')} disabled=${!past} aria-current=${on ? 'step' : null} title=${past ? 'Go back to ' + x[1].toLowerCase() : null} onClick=${function () { if (past) go(x[0]); }}><span>${past ? '✓' : i + 1}</span>${x[1]}</button>`; })}</div>

      ${stepS[0] === 'pick' ? html`<${R.Fragment}>
        ${tip(1, 'Tick the PRNs going on this vehicle', 'Everything you tick goes on one challan to ' + site + '. Leave a PRN unticked to send it on a later trip.')}
        ${prns.length > 1 ? html`<div className="gap dp-links"><button type="button" className="btn link" onClick=${function () { var o = {}; prns.forEach(function (r) { o[r.id] = true; }); selS[1](o); }}>Tick all</button><button type="button" className="btn link" onClick=${function () { selS[1]({}); }}>Clear</button></div>` : null}
        <div className="pk-prns">${prns.map(function (r) { var mine = lines.filter(function (x) { return x.prn === r; }), on = !!selS[0][r.id], late = r.need < ERP.TODAY; return html`<label key=${r.id} className=${'pk-prn' + (on ? ' on' : '')}>
            <input type="checkbox" checked=${on} aria-label=${'Send ' + r.id} onChange=${function () { var o = Object.assign({}, selS[0]); o[r.id] = !on; selS[1](o); }} />
            <span className="t"><span className="dp-prn-h"><b>${r.id}</b><${UI.Tag} tone=${late ? 'stopped' : 'neutral'}>${(late ? 'late · ' : '') + 'needed ' + ERP.d(r.need)}</${UI.Tag}></span><small>${'Raised ' + ERP.d(r.raised) + ' by ' + ERP.uname(S, r.by)}</small>
              <span className="dp-prn-l">${mine.map(function (x) { return html`<span key=${x.idx}><b>${ERP.q(x.ready, x.item)}</b>${ERP.iname(x.item)}</span>`; })}</span></span></label>`; })}</div>
        <div className="pk-bar"><span>${nPrn ? nPrn + (nPrn === 1 ? ' PRN · ' : ' PRNs · ') + picked.length + (picked.length === 1 ? ' item to pack' : ' items to pack') : 'Tick at least one PRN'}</span><span className="sp"></span>
          <${UI.Btn} onClick=${function () { ctx.back(); }}>Cancel</${UI.Btn}><${UI.Btn} kind="pri" disabled=${!picked.length} onClick=${function () { go('pack'); }}>Next: pack items</${UI.Btn}></div>
      </${R.Fragment}>` : null}

      ${stepS[0] === 'pack' ? html`<${R.Fragment}>
        ${tip(2, 'Count each item into the vehicle, then tick it', 'The number starts at everything ready. Sending less? Lower it — you will say why on the next step.')}
        <div className="pk-prog"><div className="bar"><i style=${{ width: (picked.length ? nPacked / picked.length * 100 : 0) + '%' }}></i></div><span><b>${nPacked}</b>${' of ' + picked.length + ' packed'}</span>
          <${UI.Btn} kind="sm" icon="check" onClick=${function () { var n = Object.assign({}, pk); picked.forEach(function (x) { var k = key(x); n[k] = Object.assign({}, n[k] || {}, { done: true }); }); pkS[1](n); }}>Tick all as packed</${UI.Btn}></div>
        ${prns.filter(function (r) { return selS[0][r.id]; }).map(function (r) { var mine = picked.filter(function (x) { return x.prn === r; }), late = r.need < ERP.TODAY; return html`<section key=${r.id} className="dp-group">
          <header className="dp-gh"><b>${r.id}</b><span className="muted">${(late ? 'late · ' : '') + 'needed ' + ERP.d(r.need)}</span><span className="sp"></span><span className="muted">${mine.length + (mine.length === 1 ? ' item' : ' items')}</span></header>
          ${mine.map(function (x) { var s = stOf(x), k = key(x), qv = s.v.qty === undefined ? String(x.ready) : s.v.qty, rest = restOf(x), setQ = function (val) { setPk(k, { qty: val }); };
            return html`<div key=${k} className=${'dp-row' + (s.packed && !s.over ? ' done' : '') + (s.over ? ' bad' : '')}>
              <span className="dp-item">${avatar(x.item, 40)}<span><b>${ERP.iname(x.item)}</b><small>${x.item + ' · ' + unit(x.item)}</small></span></span>
              <span className="dp-ready"><small>Ready</small><b>${num(x.ready)}</b></span>
              <span className="dp-send"><small>Sending</small><span className="stepper"><button type="button" aria-label=${'One less ' + ERP.iname(x.item)} onClick=${function () { setQ(String(Math.max(0, r3((Number(qv) || 0) - 1)))); }}>−</button><input inputMode="decimal" aria-label=${'Sending of ' + ERP.iname(x.item) + ' for ' + x.prn.id} value=${qv} onChange=${function (e) { setQ(numOnly(e.target.value)); }} /><button type="button" aria-label=${'One more ' + ERP.iname(x.item)} onClick=${function () { setQ(String(Math.min(x.ready, r3((Number(qv) || 0) + 1)))); }}>+</button></span></span>
              <button type="button" className=${'dp-tick' + (s.packed ? ' on' : '')} aria-pressed=${s.packed ? 'true' : 'false'} aria-label=${'Packed: ' + ERP.iname(x.item) + ' for ' + x.prn.id} onClick=${function () { setPk(k, { done: !s.packed }); }}><span className="box" aria-hidden="true">${s.packed ? '✓' : ''}</span>${s.packed ? 'Packed' : 'Tick when packed'}</button>
              ${s.over ? html`<div className="dp-hint bad">${'Only ' + ERP.q(x.ready, x.item) + ' is ready for ' + x.prn.id + '.'}</div>` : s.gap > 0.0005 ? html`<div className="dp-hint warn">${'Sending ' + ERP.q(s.gap, x.item) + ' less than ready — you will say why on the next step.'}</div>` : null}
              ${rest ? html`<div className="dp-note">${rest}</div>` : null}
            </div>`; })}
        </section>`; })}
        <div className="pk-bar"><${UI.Btn} onClick=${function () { go('pick'); }}>Back</${UI.Btn}><span className="sp"></span><span className=${overN ? 'warn-t' : 'muted'}>${overN ? 'Lower the number on ' + overN + (overN === 1 ? ' item' : ' items') : nPacked < picked.length ? (picked.length - nPacked) + (picked.length - nPacked === 1 ? ' item still to tick' : ' items still to tick') : 'Every item packed'}</span><${UI.Btn} kind="pri" disabled=${overN > 0 || nPacked < picked.length} onClick=${function () { go('send'); }}>Next: check & dispatch</${UI.Btn}></div>
      </${R.Fragment}>` : null}

      ${stepS[0] === 'send' ? html`<${R.Fragment}>
        ${tip(3, shortL.length ? 'Say why ' + (shortL.length === 1 ? 'one item is' : shortL.length + ' items are') + ' short, then check and dispatch' : 'Check the challan, enter the vehicle and dispatch', shortL.length ? 'Damaged and missing go to Procurement to check, then Management to approve. Send later keeps it ready for the next vehicle.' : 'Everything you packed goes in full.')}
        ${shortL.length ? html`<${UI.Card} title="Sending less — why?" sub="One reason for each item. Some of each? Choose Split." flush=${true}>
          ${shortL.map(function (x) { var s = stOf(x), k = key(x), v = s.v;
            var opt = function (id, sub, dot) { return html`<button type="button" className=${'dp-opt' + (v.why === id ? ' on' : '')} aria-pressed=${v.why === id ? 'true' : 'false'} onClick=${function () { setPk(k, { why: id }); }}><b><i style=${{ background: dot }}></i>${WHY[id]}</b><small>${sub}</small></button>`; };
            return html`<div key=${k} className="dp-why">
              <div className="dp-why-h">${avatar(x.item, 36)}<span className="t"><b>${ERP.iname(x.item)}</b><small>${x.prn.id + ' · sending ' + ERP.q(s.q, x.item) + ' of ' + ERP.q(x.ready, x.item) + ' ready'}</small></span><span className="dp-gap">${ERP.q(s.gap, x.item) + ' short'}</span>${chip(s)}</div>
              <div className="dp-opts">${opt('dmg', 'Broken or unusable. Add a photo.', 'var(--red)')}${opt('mis', 'Not found on the shelf.', 'var(--y)')}${opt('later', 'Goes on the next vehicle. Stays ready.', 'var(--c1)')}${opt('split', 'Some of each — type the numbers.', 'var(--faint)')}</div>
              ${v.why === 'split' ? html`<div className="dp-split">${[['dmg', 'Damaged'], ['mis', 'Missing'], ['later', 'Send later']].map(function (f) { return html`<label key=${f[0]}><span>${f[1]}</span><input className="inp num" inputMode="decimal" placeholder="0" value=${v[f[0]] || ''} aria-label=${f[1] + ' of ' + ERP.iname(x.item)} onChange=${function (e) { var o = {}; o[f[0]] = numOnly(e.target.value); setPk(k, o); }} /></label>`; })}<small className=${s.reason === 'split' ? 'warn-t' : 'muted'}>${'Must add up to ' + ERP.q(s.gap, x.item)}</small></div>` : null}
              ${s.dmg > 0.0005 ? html`<div className="ph-field"><span className="lbl">Photo of the damage<b className="req">Required</b></span><${SCR.PhotoPick} value=${v.photos || []} onChange=${function (ph) { setPk(k, { photos: ph }); }} /></div>` : null}
              ${v.why ? html`<input className="inp" placeholder="Note (optional) · e.g. carton crushed in the rack" aria-label=${'Note on ' + ERP.iname(x.item)} value=${v.note || ''} onChange=${function (e) { setPk(k, { note: e.target.value }); }} />` : null}
            </div>`; })}
        </${UI.Card}>` : null}
        <${UI.Card} title=${going.length ? 'Challan to ' + site : 'Nothing is going out'} sub=${going.length ? going.length + (going.length === 1 ? ' item' : ' items') + ' · ' + nPrn + (nPrn === 1 ? ' PRN' : ' PRNs') + ' · one challan' : 'Every item is short. Only the damage / missing note will be sent.'} flush=${true}>
          ${going.length ? html`<${UI.Table} tools=${false} cols=${[{ k: 'prn', label: 'PRN', kind: 'code' }, { k: 'i', label: 'Item', sub: 'c' }, { k: 'q', label: 'Sending', al: 'r' }]} rows=${going.map(function (x) { var s = stOf(x); return { prn: x.prn.id, i: ERP.iname(x.item), c: x.item, q: ERP.q(s.q, x.item), _key: key(x) }; })} />` : null}
        </${UI.Card}>
        ${going.length ? html`<${UI.Card} title="Vehicle">
          <div className="form">
            <${UI.Field} label="Vehicle number"><${UI.Inp} value=${vS[0].vehicle} placeholder="e.g. TS09 UB 4471" onChange=${function (v) { vS[1](Object.assign({}, vS[0], { vehicle: v.toUpperCase() })); }} /></${UI.Field}>
            <${UI.Field} label="Driver · optional"><${UI.Inp} value=${vS[0].driver} onChange=${function (v) { vS[1](Object.assign({}, vS[0], { driver: v })); }} /></${UI.Field}>
            <${UI.Field} label="Transport"><${UI.Sel} value=${vS[0].mode} onChange=${function (v) { vS[1](Object.assign({}, vS[0], { mode: v })); }} options=${[['OWN', 'Own vehicle'], ['HIRED', 'Hired']]} /></${UI.Field}>
            ${vS[0].mode === 'HIRED' ? html`<${UI.Field} label="Transporter"><${UI.Inp} value=${vS[0].transporter} onChange=${function (v) { vS[1](Object.assign({}, vS[0], { transporter: v })); }} /></${UI.Field}>` : null}
          </div></${UI.Card}>` : null}
        <div className="pk-bar"><${UI.Btn} onClick=${function () { go('pack'); }}>Back</${UI.Btn}><span className="sp"></span><span className=${blocker ? 'warn-t' : 'good-t'}>${blocker || (going.length ? 'Ready to dispatch' : 'Ready to send the note')}</span><${UI.Btn} kind="pri" icon="truck" disabled=${!!blocker} onClick=${send}>${going.length ? 'Dispatch challan' : 'Send the note'}</${UI.Btn}></div>
      </${R.Fragment}>` : null}
    </${R.Fragment}>`;
  };

  /* ================================================================ stock: shelves, like a dark store */
  var stockNow = function (S, it) { var r = ERP.storeRow(S, it); return r; };
  /* Procurement gets its own stock screen — every store and site, and where each item lies (screens-proc.js).
     The store keeps this one: its shelf, what is set aside, under review and free. Two components, so a change
     of login never mixes their hooks. */
  SCR.Stock = function (p) { var ctx = UI.use(); return ctx.role === 'PROC' ? html`<${SCR.StockEverywhere} ...${p} />` : html`<${StoreStock} ...${p} />`; };
  SCR.StockItem = function (p) { var ctx = UI.use(); return ctx.role === 'PROC' ? html`<${SCR.ProcStockItem} ...${p} />` : html`<${StoreStockItem} ...${p} />`; };
  var StoreStock = function (p) {
    var ctx = UI.use(), S = ctx.S, g = gate(ctx), vS = useState(function () { try { return localStorage.getItem('ajp.stockview') || 'cards'; } catch (e) { return 'cards'; } }), qS = useState(''), cS = useState('All'), fS = useState(p.flt || 'all'), money = ctx.money('stock');
    if (g) return g;
    var setView = function (v) { vS[1](v); try { localStorage.setItem('ajp.stockview', v); } catch (e) { /* only a convenience */ } };
    var rows = ERP.storeRows(S), words = qS[0].trim().toLowerCase().split(/\s+/).filter(Boolean);
    var test = { all: function () { return true; }, short: function (r) { return r.st.k === 'short'; }, aside: function (r) { return r.aside > 0.0005; }, review: function (r) { return r.rev > 0.0005; }, free: function (r) { return r.free > 0.0005; }, empty: function (r) { return r.on < 0.0005; } };
    var list = rows.filter(function (r) { var it = ERP.ITEMS[r.item]; return (cS[0] === 'All' || it.cat === cS[0]) && test[fS[0]](r) && words.every(function (w) { return (r.item + ' ' + it.name + ' ' + (it.make || '')).toLowerCase().indexOf(w) >= 0; }); }).sort(function (a, b) { return (b.on > 0) - (a.on > 0) || (a.st.k === 'short' ? -1 : 0) - (b.st.k === 'short' ? -1 : 0) || (ERP.iname(a.item) < ERP.iname(b.item) ? -1 : 1); });
    var cnt = function (k) { return rows.filter(test[k]).length; };
    var chip = function (k, l) { return { label: l, n: cnt(k), on: fS[0] === k, go: function () { fS[1](k); } }; };
    return html`<${R.Fragment}>
      <div className="st-tools">
        <label className="tb-s" style=${{ flex: '1 1 240px', maxWidth: '420px' }}><${UI.Icon} name="search" /><input type="search" value=${qS[0]} placeholder="Find an item, code or make" aria-label="Find an item" onChange=${function (e) { qS[1](e.target.value); }} /></label>
        <select className=${'inp tb-f ' + (cS[0] !== 'All' ? 'set' : '')} aria-label="Category" value=${cS[0]} onChange=${function (e) { cS[1](e.target.value); }}><option value="All">Category: all</option>${(ERP.CATS || []).map(function (c) { return html`<option key=${c} value=${c}>${c}</option>`; })}</select>
        <span className="sp" style=${{ flex: 1 }}></span>
        <span className="seg" role="group" aria-label="View"><button type="button" className=${vS[0] === 'cards' ? 'on' : ''} onClick=${function () { setView('cards'); }}>Cards</button><button type="button" className=${vS[0] === 'table' ? 'on' : ''} onClick=${function () { setView('table'); }}>Table</button></span>
        ${ctx.role === 'STORE' ? html`<${UI.Btn} kind="sm" icon="chart" onClick=${function () { ctx.nav('report', { id: 'storesum' }); }}>Stock movement</${UI.Btn}>` : null}
      </div>
      <${UI.Chips} items=${[chip('all', 'All'), chip('short', 'Short'), chip('aside', 'Set aside for PRNs'), chip('review', 'Under review'), chip('free', 'Free'), chip('empty', 'Nothing on the shelf')]} />
      ${vS[0] === 'cards' ? html`<div className="icards">${list.map(function (r) { var it = ERP.ITEMS[r.item]; return html`<button key=${r.item} type="button" className=${'icard' + (r.st.k === 'short' ? ' short' : '')} onClick=${function () { ctx.nav('stockItem', { item: r.item }); }}>
          <span className="ic-top">${avatar(r.item)}<${UI.Tag} tone=${r.st.tone}>${r.st.label}</${UI.Tag}></span>
          <b className="ic-n">${it.name}</b><small className="muted">${r.item + (it.make ? ' · ' + it.make : '')}</small>
          <span className="ic-q"><b>${num(r.on)}</b><small>${it.unit + ' on the shelf'}</small></span>
          <span className="ic-meter" title="Set aside · under review · free">${r.on > 0 ? html`<i className="as" style=${{ width: Math.min(100, r.aside / r.on * 100) + '%' }}></i><i className="rv" style=${{ width: Math.min(100, r.rev / r.on * 100) + '%' }}></i><i className="fr" style=${{ width: Math.max(0, r.free / r.on * 100) + '%' }}></i>` : null}</span>
          <span className="ic-legend"><span><i className="as"></i>${'aside ' + num(r.aside)}</span>${r.rev > 0.0005 ? html`<span><i className="rv"></i>${'review ' + num(r.rev)}</span>` : null}<span><i className="fr"></i>${'free ' + num(Math.max(0, r.free))}</span></span>
          ${r.order > 0.0005 ? html`<small className="ic-in">${'+' + num(r.order) + ' ' + it.unit + ' coming'}</small>` : null}
        </button>`; })}${!list.length ? html`<${UI.Empty} title="No item matches" />` : null}</div>`
      : html`<${UI.Card} flush=${true} foot="Free = on the shelf − set aside for PRNs − under review. After orders = free + on order − what open PRNs still need.">
        <${UI.Table} cols=${[{ k: 'i', label: 'Item', sub: 'code' }, { k: 'on', label: 'On the shelf', al: 'r' }, { k: 'aside', label: 'Set aside', al: 'r' }, { k: 'rev', label: 'Under review', al: 'r' }, { k: 'free', label: 'Free', al: 'r' }, { k: 'need', label: 'PRNs need', al: 'r' }, { k: 'order', label: 'On order', al: 'r' }, { k: 'after', label: 'After orders', al: 'r' }, { k: 'st', label: 'Status', kind: 'tag' }].concat(money ? [{ k: 'val', label: 'Value', al: 'r' }] : [])} filters=${[]}
          rows=${list.map(function (r) { var u = function (n) { return ERP.q(n, r.item); }; return { i: ERP.iname(r.item), code: r.item, on: u(r.on), aside: u(r.aside), rev: r.rev > 0.0005 ? u(r.rev) : '—', revTone: r.rev > 0.0005 ? 'bad' : '', free: u(Math.max(0, r.free)), freeTone: r.free > 0 ? 'good' : '', need: u(r.need), order: u(r.order), after: (r.after > 0 ? '+' : '') + u(r.after), afterTone: r.after < 0 ? 'bad' : '', st: [r.st.label, r.st.tone], val: ERP.money(r.value), _go: ['stockItem', { item: r.item }], _key: r.item }; })} nav=${ctx.nav} minw=${1040} />
      </${UI.Card}>`}
    </${R.Fragment}>`;
  };

  /* One item, for the store: what it holds, what is coming in and going out, and every movement in a period. */
  var StoreStockItem = function (p) {
    var ctx = UI.use(), S = ctx.S, it = p.item, r = stockNow(S, it), u = function (n) { return ERP.q(n, it); }, mS = useState(false), fS = useState({ from: '', to: '' });
    var inc = []; S.pos.forEach(function (po) { if (['approved', 'pending'].indexOf(po.status) < 0) return; po.locs.forEach(function (lc) { if (lc.place !== 'STORE' || !lc.items[it]) return; var left = lc.items[it] - (lc.rcv[it] || 0); if (left < 0.0005) return; inc.push({ po: po, qty: lc.items[it], got: lc.rcv[it] || 0, left: left }); }); });
    var grns = ERP.siteReceipts(S, ['STORE']).filter(function (gr) { return gr.lines.some(function (l) { return l.item === it; }); }).slice(0, 5);
    var outs = []; SCR.storeQueue(S).forEach(function (o) { o.ls.forEach(function (x) { if (x.item === it && x.toSend > 0.0005) outs.push(x); }); }); outs.sort(function (a, b) { return a.prn.need < b.prn.need ? -1 : 1; });
    var dcs = S.challans.filter(function (d) { return d.from === 'STORE' && d.status !== 'done' && d.lines.some(function (l) { return l.item === it; }); });
    var where = [['Central store', r.on]].concat(Object.keys(S.projects).filter(function (x) { return S.siteStock[x][it] && S.siteStock[x][it].rx; }).map(function (x) { return [S.projects[x].name, ERP.siteHand(S, x, it)]; }));
    var max = Math.max.apply(null, where.map(function (w) { return w[1]; }).concat([1]));
    var led = ERP.runReport(S, ctx.uid, 'storeledger', { item: it, from: fS[0].from, to: fS[0].to });
    var row = function (key, title, sub, tag, go) { return html`<button key=${key} type="button" className="srow" onClick=${go}><span className="t"><b>${title}</b><small>${sub}</small></span><${UI.Tag} tone=${tag[1]}>${tag[0]}</${UI.Tag}></button>`; };
    return html`<${R.Fragment}>
      <div className="si-head">${avatar(it, 48)}<span className="t"><small className="muted">Category</small><b style=${{ fontSize: '15px' }}>${(ERP.ITEMS[it].cat || '—') + (ERP.ITEMS[it].make ? ' · ' + ERP.ITEMS[it].make : '')}</b></span><${UI.Tag} tone=${r.st.tone}>${r.st.label}</${UI.Tag}>
        <span style=${{ flex: 1 }}></span>${ctx.role === 'STORE' ? html`<${UI.Btn} icon="cart" onClick=${function () { ctx.nav('sreqs', { item: it }); }}>Request from Procurement</${UI.Btn}><${UI.Btn} kind="bad" icon="alert" onClick=${function () { mS[1](true); }}>Mark damaged or missing</${UI.Btn}>` : null}</div>
      <${UI.Tiles} items=${[{ label: 'On the shelf', value: u(r.on) }, { label: 'Set aside for PRNs', value: u(r.aside) }, { label: 'Under review', value: u(r.rev), tone: r.rev > 0.0005 ? 'stopped' : '', sub: 'damage / missing waiting for approval' }, { label: 'Free', value: u(Math.max(0, r.free)), tone: r.free > 0.0005 ? 'done' : '' }, { label: 'Coming in', value: u(r.order), sub: r.pending ? u(r.pending) + ' more waiting approval' : 'on approved orders' }]} />
      <div className="home-2">
        <div className="card"><div className="card-h"><div><h3>Coming in</h3><p>Orders delivering this item to the store</p></div></div>
          <div className="slist">${inc.map(function (x) { var late = x.po.status === 'approved' && x.po.expected < ERP.TODAY; return row(x.po.id, x.po.id + ' · ' + ERP.SUPPLIERS[x.po.sup].name, u(x.left) + ' still to come' + (x.got ? ' · ' + u(x.got) + ' received' : ''), x.po.status === 'pending' ? ['Order waiting approval', 'neutral'] : late ? [ERP.days(x.po.expected, ERP.TODAY) + ' days late', 'stopped'] : x.got ? ['Part received', 'attention'] : ['Due ' + ERP.d(x.po.expected), 'info'], function () { ctx.nav('po', { id: x.po.id }); }); })
            .concat(grns.map(function (gr) { var q = ERP.sum(gr.lines.filter(function (l) { return l.item === it; }), function (l) { return l.qty; }); return row(gr.key, gr.doc + ' · ' + gr.from, u(q) + ' received', ['Received ' + ERP.d(gr.date), 'done'], function () { ctx.nav('po', { id: gr.ref }); }); }))}
            ${!inc.length && !grns.length ? html`<div className="empty" style=${{ textAlign: 'left' }}>Nothing on order for the store.</div>` : null}</div></div>
        <div className="card"><div className="card-h"><div><h3>Going out</h3><p>PRNs waiting for it, and challans on the road</p></div></div>
          <div className="slist">${outs.map(function (x) { return row(x.prn.id + x.idx, x.prn.id + ' · ' + ERP.pname(S, x.prn.project), u(x.toSend) + ' to send' + (x.ready ? ' · ' + u(x.ready) + ' ready now' : '') + ' · needed ' + ERP.d(x.prn.need), lineState(x), function () { ctx.nav('fulfilPrn', { id: x.prn.id }); }); })
            .concat(dcs.map(function (d) { var q = ERP.sum(d.lines.filter(function (l) { return l.item === it; }), function (l) { return l.qty - (l.rcv || 0); }); var s = ERP.dcState(d); return row(d.id, d.id + ' · ' + ERP.pname(S, d.to), u(q) + ' not yet received', [s.key === 'part' ? 'Part received' : 'On the road', s.tone], function () { ctx.nav('challan', { id: d.id }); }); }))}
            ${!outs.length && !dcs.length ? html`<div className="empty" style=${{ textAlign: 'left' }}>Nothing waiting to go out.</div>` : null}</div></div>
      </div>
      <${UI.Card} title="Movement" sub="Every receipt, dispatch and adjustment at the store, oldest first, with the running balance" flush=${true}
          act=${html`<div className="gap"><${SCR.DateRange} from=${fS[0].from} to=${fS[0].to} set=${function (a, b) { fS[1]({ from: a, to: b }); }} /><${UI.Btn} kind="sm" icon="chart" onClick=${function () { ctx.nav('report', { id: 'storeledger', f: { item: it, from: fS[0].from, to: fS[0].to } }); }}>As a report</${UI.Btn}></div>`}>
        <${UI.Tiles} items=${led.tiles} />
        <${UI.Table} tools=${false} maxh=${420} cols=${led.cols} rows=${led.rows} nav=${ctx.nav} empty="No movement in this period." />
      </${UI.Card}>
      <${UI.Card} title="Where it is now" sub=${'Central store and every site, in ' + unit(it)} flush=${true}><${UI.Bars} rows=${where.map(function (w) { return { label: w[0], segs: [{ cls: 's1', w: w[1] / max * 100, tip: u(w[1]) }], value: u(w[1]) }; })} /></${UI.Card}>
      ${mS[0] ? html`<${SCR.MarkLoss} item=${it} onClose=${function () { mS[1](false); }} />` : null}
    </${R.Fragment}>`;
  };

  /* ================================================================ damage / missing */
  var lossTag = function (d) { return d.status === 'approved' ? ['Approved · stock adjusted', 'done'] : d.status === 'refused' ? ['Refused', 'stopped'] : d.chain.level === 1 ? ['With Procurement to check', 'attention'] : ['With Management to approve', 'info']; };
  SCR.lossTag = lossTag;
  var SOURCE = function (d) { return { audit: 'Stock audit ' + (d.ref || ''), dispatch: 'While packing ' + (d.ref || ''), direct: 'Reported at the store' }[d.source] || '—'; };
  SCR.MarkLoss = function (p) {
    var ctx = UI.use(), S = ctx.S, fS = useState({ item: p.item || '', kind: 'damaged', qty: '', photos: [], note: '' }), f = fS[0], set = function (o) { fS[1](Object.assign({}, f, o)); };
    var room = f.item ? Math.max(0, (S.store.on[f.item] || 0) - ERP.underReview(S, f.item)) : 0, q = Number(f.qty) || 0;
    var why = !f.item ? 'Pick the item' : !(q > 0) ? 'Type how much' : q > room + 0.0005 ? 'Only ' + ERP.q(room, f.item) + ' can be reported' : f.kind === 'damaged' && !f.photos.length ? 'Add a photo of the damage' : '';
    var save = function () { var r = ctx.act(function (N) { var d = ERP.reportLoss(N, ctx.uid, { store: ctx.store || 'STORE', source: 'direct', lines: [{ item: f.item, kind: f.kind, qty: f.qty, photos: f.photos, note: f.note }] }); return d.id + ' sent to Procurement. ' + ERP.q(q, f.item) + ' is under review until Management approves it.'; }); if (r !== undefined) p.onClose(); };
    return html`<${UI.Modal} wide=${true} title="Report damaged or missing stock" sub="Nothing comes off the books until Procurement has checked it and Management has approved it" onClose=${p.onClose}
        foot=${html`${why ? html`<small className="muted">${why}</small>` : null}<span className="sp"></span><${UI.Btn} onClick=${p.onClose}>Cancel</${UI.Btn}><${UI.Btn} kind="pri" disabled=${!!why} onClick=${save}>Send for approval</${UI.Btn}>`}>
      <div className="form">
        <${UI.Field} label="Item"><${UI.Sel} blank="Pick the item" value=${f.item} onChange=${function (v) { set({ item: v }); }} options=${Object.keys(ERP.ITEMS).filter(function (it) { return (S.store.on[it] || 0) > 0; }).map(function (it) { return [it, ERP.iname(it) + ' · ' + ERP.q(S.store.on[it], it)]; })} /></${UI.Field}>
        <${UI.Field} label="What happened"><${UI.Sel} value=${f.kind} onChange=${function (v) { set({ kind: v }); }} options=${[['damaged', 'Damaged'], ['missing', 'Missing']]} /></${UI.Field}>
        <${UI.Field} label=${'How much' + (f.item ? ' · in ' + unit(f.item) : '')} hint=${f.item ? ERP.q(room, f.item) + ' on the shelf and not already under review' : ''}><${UI.Inp} num=${true} value=${f.qty} onChange=${function (v) { set({ qty: numOnly(v) }); }} /></${UI.Field}>
      </div>
      ${f.kind === 'damaged' ? html`<div className="ph-field"><span className="lbl">Photo of the damage<b className="req">Required</b></span><${SCR.PhotoPick} value=${f.photos} onChange=${function (v) { set({ photos: v }); }} /></div>` : html`<p className="muted" style=${{ margin: '0 0 12px' }}>Missing needs no photo — say where it was looked for.</p>`}
      <${UI.Field} label="Note"><${UI.Area} value=${f.note} onChange=${function (v) { set({ note: v }); }} /></${UI.Field}>
    </${UI.Modal}>`;
  };
  SCR.LossLines = function (p) {
    var d = p.doc;
    return html`<div className="loss-lines">${d.lines.map(function (l, i) { return html`<div key=${i} className=${'loss-line ' + l.kind}>
      <div className="ll-top">${avatar(l.item, 38)}<span className="t"><b>${ERP.iname(l.item)}</b><small>${l.item + (l.prn ? ' · set aside for ' + l.prn : '')}</small></span><${UI.Tag} tone=${l.kind === 'damaged' ? 'stopped' : l.kind === 'missing' ? 'attention' : 'done'}>${ERP.LOSS[l.kind] + ' · ' + ERP.q(l.qty, l.item)}</${UI.Tag}></div>
      ${l.note ? html`<p className="ll-note">“${l.note}”</p>` : null}
      ${(l.photos || []).length ? html`<${SCR.PhotoStrip} list=${l.photos} title=${d.id} />` : l.kind === 'damaged' ? html`<small className="muted">No photo</small>` : null}
    </div>`; })}</div>`;
  };
  SCR.Losses = function () {
    var ctx = UI.use(), S = ctx.S, fS = useState('wait'), mS = useState(false);
    var all = (S.dmgs || []).slice(), key = function (d) { return d.status === 'pending' ? 'wait' : d.status; };
    var n = { wait: 0, approved: 0, refused: 0 }; all.forEach(function (d) { n[key(d)] = (n[key(d)] || 0) + 1; });
    var list = all.filter(function (d) { return fS[0] === 'all' || key(d) === fS[0]; });
    var chip = function (k, l) { return { label: l, n: k === 'all' ? all.length : n[k] || 0, on: fS[0] === k, go: function () { fS[1](k); } }; };
    var sum = function (k) { return all.filter(function (d) { return d.status === 'approved'; }).reduce(function (a, d) { return a + d.lines.filter(function (l) { return l.kind === k; }).length; }, 0); };
    return html`<${R.Fragment}>
      ${ctx.role === 'STORE' ? html`<div><${UI.Btn} kind="pri" icon="alert" onClick=${function () { mS[1](true); }}>Report damaged or missing stock</${UI.Btn}></div>` : null}
      <${UI.Chips} items=${[chip('wait', 'Waiting'), chip('approved', 'Approved'), chip('refused', 'Refused')]} />
      <${UI.Card} flush=${true} foot="Procurement checks each note first — anything set aside for a PRN goes back to them to buy again. Management approves it, and only then does the stock change.">
        <${UI.Table} cols=${[{ k: 'id', label: 'Note', kind: 'code', sub: 'd' }, { k: 'src', label: 'How it was found' }, { k: 'w', label: 'What' }, { k: 'ph', label: 'Photos', al: 'r' }, { k: 'by', label: 'Reported by' }, { k: 'st', label: 'Status', kind: 'tag' }]} filters=${['st', 'src']}
          rows=${list.map(function (d) { var ph = d.lines.reduce(function (a, l) { return a + (l.photos || []).length; }, 0); return { id: d.id, d: ERP.d(d.date), src: SOURCE(d), w: d.lines.map(function (l) { return ERP.LOSS[l.kind] + ' ' + ERP.q(l.qty, l.item) + ' ' + ERP.iname(l.item); }).join(', '), ph: ph || '—', by: ERP.uname(S, d.by), st: lossTag(d), _go: ['loss', { id: d.id }], _key: d.id }; })} nav=${ctx.nav} empty="Nothing here." minw=${900} />
      </${UI.Card}>
      ${mS[0] ? html`<${SCR.MarkLoss} onClose=${function () { mS[1](false); }} />` : null}
    </${R.Fragment}>`;
  };
  SCR.lossPdf = function (S, d) {
    var P = G.PDF, doc = P.doc(), top = function () { return P.head(doc, 'DAMAGE / MISSING NOTE', d.id, 'Reported ' + ERP.d(d.date, true)); }, y = top(), tg = lossTag(d);
    y = P.kv(doc, y, [['Store', ERP.pname(S, d.store)], ['Reported by', ERP.uname(S, d.by)], ['How it was found', SOURCE(d)], ['Status', tg[0], (P.TONE[SCR.toneOf(tg[1])] || P.TONE.none)[1]], ['Checked by (Procurement)', d.checkedBy ? ERP.uname(S, d.checkedBy) + ', ' + ERP.d(d.checkedAt) : '-'], ['Approved by (Management)', d.status === 'approved' ? ERP.uname(S, d.decidedBy) + ', ' + ERP.d(d.decidedAt) : '-']]);
    y = P.table(doc, { y: y + 4, top: top, title: 'Lines', cols: [{ label: 'Item code', w: 70 }, { label: 'Item', w: 160 }, { label: 'What', w: 70 }, { label: 'Qty', w: 60, al: 'r' }, { label: 'For PRN', w: 60 }, { label: 'Photos', w: 40, al: 'r' }, { label: 'Note', w: 63 }],
      rows: d.lines.map(function (l) { return [l.item, ERP.iname(l.item), P.chip(ERP.LOSS[l.kind], l.kind === 'damaged' ? 'bad' : l.kind === 'missing' ? 'warn' : 'good'), ERP.q(l.qty, l.item), l.prn || '-', String((l.photos || []).length || '-'), l.note || '-']; }) });
    P.table(doc, { y: y + 8, top: top, title: 'History', accent: '#6b7785', cols: [{ label: 'Date', w: 70 }, { label: 'What happened', w: 160 }, { label: 'By', w: 120 }, { label: 'Note', w: 173 }], rows: (d.chain.events || []).map(function (e) { return [ERP.d(e.at, true), e.act, ERP.uname(S, e.by), e.note || '-']; }) });
    doc.footer(P.pageFoot('AJ Power Solutions · ' + d.id + ' · photos are kept in the ERP'));
    return doc.blob();
  };
  SCR.Loss = function (p) {
    var ctx = UI.use(), S = ctx.S, d = findBy(S.dmgs, p.id); if (!d) return html`<${UI.Empty} title="No such note" />`;
    var tg = lossTag(d), can = ERP.canSign(S, ctx.uid, 'DAMAGE', d);
    return html`<${R.Fragment}>
      <div className="gap"><${UI.Tag} tone=${tg[1]}>${tg[0]}</${UI.Tag}><span style=${{ flex: 1 }}></span>
        <${UI.Btn} icon="down" onClick=${function () { SCR.saveDoc(ctx, 'Damage-missing note ' + d.id.replace('/', '-'), SCR.lossPdf(S, d)); }}>Download PDF</${UI.Btn}>
        ${can ? html`<${UI.Btn} kind="pri" onClick=${function () { ctx.openAp('DAMAGE:' + d.id); }}>${d.chain.level === 1 ? 'Check it' : 'Approve or refuse'}</${UI.Btn}>` : null}</div>
      <${UI.KV} items=${[['Store', ERP.pname(S, d.store)], ['Reported by', ERP.uname(S, d.by), ERP.d(d.date)], ['How it was found', SOURCE(d)]].concat(d.status === 'refused' ? [['Refused', d.note || '—', ERP.uname(S, d.decidedBy)]] : [])} />
      <${SCR.LossLines} doc=${d} />
      <${UI.Card} title="Signatures" sub="Procurement checks, then Management approves; the stock changes after both"><${UI.ChainView} S=${S} type="DAMAGE" doc=${d} /></${UI.Card}>
    </${R.Fragment}>`;
  };

  /* ================================================================ stock audit */
  SCR.Audit = function () {
    var ctx = UI.use(), S = ctx.S, g = gate(ctx);
    var draft = (S.audits || []).filter(function (a) { return a.status === 'draft' && a.by === ctx.uid; })[0];
    var lS = useState(function () { var o = {}; if (draft) draft.lines.forEach(function (l) { o[l.item] = { counted: String(l.counted), damaged: l.damaged ? String(l.damaged) : '', missing: l.missing ? String(l.missing) : '', photos: l.photos || [], note: l.note || '' }; }); return o; });
    var tS = useState('count'), qS = useState(''), allS = useState(false), doneS = useState(null);
    if (g) return g;
    var L = lS[0], setL = function (it, o) { var n = Object.assign({}, L); n[it] = Object.assign({ counted: '', damaged: '', missing: '', photos: [], note: '' }, n[it] || {}, o); lS[1](n); };
    var sys = function (it) { return Math.max(0, r3((S.store.on[it] || 0) - ERP.underReview(S, it))); };
    var words = qS[0].trim().toLowerCase().split(/\s+/).filter(Boolean);
    var items = Object.keys(ERP.ITEMS).filter(function (it) { return (allS[0] || sys(it) > 0 || L[it]) && words.every(function (w) { return (it + ' ' + ERP.iname(it)).toLowerCase().indexOf(w) >= 0; }); }).sort(function (a, b) { return ERP.iname(a) < ERP.iname(b) ? -1 : 1; });
    var info = function (it) {
      var v = L[it]; if (!v || v.counted === '') return { k: 'todo' };
      var c = Number(v.counted) || 0, diff = r3(c - sys(it));
      if (Math.abs(diff) < 0.0005) return { k: 'match', diff: 0 };
      if (diff > 0) return { k: 'extra', diff: diff };
      var dm = Number(v.damaged) || 0, ms = v.missing === '' ? r3(-diff - dm) : Number(v.missing) || 0;
      if (dm < 0 || ms < 0 || Math.abs(dm + ms + diff) > 0.0005) return { k: 'bad', diff: diff, why: 'Damaged and missing must add up to ' + ERP.q(-diff, it) };
      if (dm > 0.0005 && !(v.photos || []).length) return { k: 'bad', diff: diff, why: 'Add a photo of the damage' };
      return { k: 'short', diff: diff, dm: dm, ms: ms };
    };
    var counted = Object.keys(L).filter(function (it) { return L[it].counted !== ''; }), diffs = counted.filter(function (it) { var k = info(it).k; return k !== 'match'; }), bad = counted.filter(function (it) { return info(it).k === 'bad'; });
    var save = function (submit) { var res = null; var r = ctx.act(function (N) { var a = ERP.saveAudit(N, ctx.uid, { id: draft ? draft.id : null, store: ctx.store || 'STORE', lines: L }, submit); res = { id: a.id, dm: a.dm }; return submit ? a.id + ' submitted.' + (a.dm ? ' ' + a.dm + ' sent to Procurement for the differences.' : ' Everything matched.') : a.id + ' saved. Carry on later.'; }); if (r !== undefined && submit) { doneS[1](res); lS[1]({}); } };
    var past = (S.audits || []).filter(function (a) { return a.status !== 'draft'; });
    if (doneS[0]) { var dm = doneS[0].dm ? findBy(S.dmgs, doneS[0].dm) : null; return html`<div className="pack-done"><div className="pd-ic"><${UI.Icon} name="check" size=${34} /></div><h2>${doneS[0].id + ' is done'}</h2><p className="muted">${dm ? dm.id + ' carries the differences to Procurement, then Management. Nothing changes on the books until they approve.' : 'Every count matched the books.'}</p><div className="gap" style=${{ justifyContent: 'center' }}>${dm ? html`<${UI.Btn} kind="pri" onClick=${function () { ctx.nav('loss', { id: dm.id }); }}>Open ${dm.id}</${UI.Btn}>` : null}<${UI.Btn} onClick=${function () { doneS[1](null); tS[1]('past'); }}>See past audits</${UI.Btn}></div></div>`; }
    return html`<${R.Fragment}>
      <${UI.Chips} items=${[{ label: draft ? 'Count · ' + draft.id + ' in progress' : 'Count', on: tS[0] === 'count', go: function () { tS[1]('count'); } }, { label: 'Past audits', n: past.length, on: tS[0] === 'past', go: function () { tS[1]('past'); } }]} />
      ${tS[0] === 'past' ? html`<${UI.Card} flush=${true}><${UI.Table} cols=${[{ k: 'id', label: 'Audit', kind: 'code', sub: 'd' }, { k: 'by', label: 'Counted by' }, { k: 'n', label: 'Items counted', al: 'r' }, { k: 'm', label: 'Matched', al: 'r' }, { k: 'x', label: 'Differences' }, { k: 'dm', label: 'Note', kind: 'tag' }]}
          rows=${past.map(function (a) { var dm = a.dm ? findBy(S.dmgs, a.dm) : null, dl = a.lines.filter(function (l) { return l.damaged || l.missing || l.extra; }); return { id: a.id, d: ERP.d(a.date), by: ERP.uname(S, a.by), n: a.lines.length, m: a.lines.length - dl.length, x: dl.map(function (l) { return [l.damaged ? num(l.damaged) + ' damaged' : '', l.missing ? num(l.missing) + ' missing' : '', l.extra ? num(l.extra) + ' extra' : ''].filter(Boolean).join(', ') + ' ' + ERP.iname(l.item); }).join(' · ') || 'Everything matched', dm: dm ? [dm.id + ' · ' + lossTag(dm)[0], lossTag(dm)[1]] : ['—', 'neutral'], _go: dm ? ['loss', { id: dm.id }] : null, _key: a.id }; })} nav=${ctx.nav} empty="No audit yet." minw=${860} /></${UI.Card}>`
      : html`<${R.Fragment}>
        <div className="st-tools"><label className="tb-s" style=${{ flex: '1 1 240px', maxWidth: '420px' }}><${UI.Icon} name="search" /><input type="search" value=${qS[0]} placeholder="Find an item" aria-label="Find an item" onChange=${function (e) { qS[1](e.target.value); }} /></label>
          <label className=${'check ' + (allS[0] ? 'on' : '')}><input type="checkbox" checked=${allS[0]} onChange=${function () { allS[1](!allS[0]); }} /><span>Include items with nothing on the books</span></label></div>
        <div className="au-list">${items.map(function (it) { var v = L[it] || {}, s = info(it), sq = sys(it);
          return html`<div key=${it} className=${'au-row ' + s.k}>
            <div className="au-top">${avatar(it)}<span className="t"><b>${ERP.iname(it)}</b><small>${it + ' · on the books ' + ERP.q(sq, it)}</small></span>
              <span className="au-in"><label><span>Counted</span><input className="inp num" inputMode="decimal" placeholder="—" aria-label=${'Counted ' + ERP.iname(it)} value=${v.counted || ''} onChange=${function (e) { setL(it, { counted: numOnly(e.target.value), missing: '' }); }} /></label>
              <${UI.Btn} kind=${s.k === 'match' ? 'sm pri' : 'sm'} icon="check" onClick=${function () { setL(it, { counted: String(sq), damaged: '', missing: '' }); }}>Matches</${UI.Btn}></span></div>
            ${s.k === 'match' ? html`<small className="au-st ok">Matches the books</small>` : s.k === 'extra' ? html`<div className="au-more"><small className="au-st">${ERP.q(s.diff, it) + ' more than the books — goes for approval as found extra'}</small><input className="inp" placeholder="Note · where it was found" value=${v.note || ''} onChange=${function (e) { setL(it, { note: e.target.value }); }} /></div>`
              : s.k === 'short' || s.k === 'bad' ? html`<div className="au-more"><small className=${'au-st ' + (s.k === 'bad' ? 'bad' : 'warn')}>${ERP.q(-s.diff, it) + ' short of the books — split it'}</small>
                <div className="pl-split"><label><span>Damaged</span><input className="inp num" inputMode="decimal" placeholder="0" aria-label=${'Damaged ' + ERP.iname(it)} value=${v.damaged || ''} onChange=${function (e) { setL(it, { damaged: numOnly(e.target.value), missing: '' }); }} /></label>
                  <label><span>Missing</span><input className="inp num" inputMode="decimal" aria-label=${'Missing ' + ERP.iname(it)} value=${v.missing !== '' && v.missing != null ? v.missing : s.ms != null ? String(s.ms) : ''} onChange=${function (e) { setL(it, { missing: numOnly(e.target.value) }); }} /></label></div>
                ${Number(v.damaged) > 0 ? html`<div className="ph-field"><span className="lbl">Photo of the damage<b className="req">Required</b></span><${SCR.PhotoPick} value=${v.photos || []} onChange=${function (ph) { setL(it, { photos: ph }); }} /></div>` : null}
                <input className="inp" placeholder="Note" value=${v.note || ''} onChange=${function (e) { setL(it, { note: e.target.value }); }} />
                ${s.why ? html`<small className="bad-t">${s.why}</small>` : null}</div>` : null}
          </div>`; })}${!items.length ? html`<${UI.Empty} title="No item matches" />` : null}</div>
        <div className="au-bar"><span><b>${counted.length}</b>${' of ' + items.length + ' counted'}${diffs.length ? ' · ' + diffs.length + (diffs.length === 1 ? ' difference' : ' differences') : ''}</span><span className="sp"></span>
          <${UI.Btn} disabled=${!counted.length} onClick=${function () { save(false); }}>Save for later</${UI.Btn}><${UI.Btn} kind="pri" disabled=${!counted.length || bad.length > 0} onClick=${function () { save(true); }}>${diffs.length ? 'Submit · send differences for approval' : 'Submit audit'}</${UI.Btn}></div>
      </${R.Fragment}>`}
    </${R.Fragment}>`;
  };
})(window);
