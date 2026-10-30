/* AJ Power ERP prototype — Procurement, the way an online order works.
   PRNs: decide each approved line — the store sends it from stock, or it goes to the cart — with a suggestion
   that takes free stock first, and follow every decided PRN to the site, split by store and bought.
   Cart: what to buy, item by item, across PRNs and store requests. Checkout: compare quotes (Excel in and out),
   choose where each site's share goes (the rest to the central store), review and send for approval.
   Orders: every order from the moment it is sent, with its approvals and deliveries.
   The store asks Procurement for stock with a store request. */
(function (G) {
  var R = G.React, ERP = G.ERP, UI = G.UI, html = UI.html, SCR = G.SCR;
  var useState = R.useState;
  var num = function (n) { return ERP.num(n); };
  var unit = function (it) { return ERP.ITEMS[it] ? ERP.ITEMS[it].unit : ''; };
  var numOnly = function (v) { return String(v).replace(/[^0-9.]/g, ''); };
  var r3 = function (n) { return Math.round(n * 1000) / 1000; };
  var findBy = function (arr, id) { return (arr || []).filter(function (x) { return x.id === id; })[0]; };
  var avatar = function (it, s) { return SCR.avatar ? SCR.avatar(it, s) : null; };
  var z = function (v, it) { return v > 0.0005 ? ERP.q(v, it) : '—'; };
  var plural = function (n, one, many) { return n + ' ' + (n === 1 ? one : many || one + 's'); };
  var needTag = function (need) { var late = need < ERP.TODAY; return html`<${UI.Tag} tone=${late ? 'stopped' : 'neutral'}>${(late ? 'late · ' : '') + 'needed ' + ERP.d(need)}</${UI.Tag}>`; };
  var match = function (words, hay) { hay = hay.toLowerCase(); return words.every(function (w) { return hay.indexOf(w) >= 0; }); };
  var searchBox = function (qS, ph) { return html`<label className="tb-s" style=${{ flex: '1 1 240px', maxWidth: '420px' }}><${UI.Icon} name="search" /><input type="search" value=${qS[0]} placeholder=${ph} aria-label=${ph} onChange=${function (e) { qS[1](e.target.value); }} /></label>`; };

  /* ================================================================ PRNs */
  /* the stacked bar: what reached the site from the store and from buying, what is still coming, what is in the cart */
  var FILL = [['dStock', 'f-st', 'From store · at site'], ['pStock', 'f-st2', 'From store · on its way'], ['dBought', 'f-by', 'Bought · at site'], ['pBought', 'f-by2', 'Bought · on its way'], ['dXfer', 'f-xf', 'From a site · at site'], ['pXfer', 'f-xf2', 'From a site · on its way'], ['cart', 'f-ct', 'In the cart'], ['toDecide', 'f-td', 'Not decided']];
  SCR.FillBar = function (p) {
    var t = p.fill.pct, v = { dStock: t.dStock, pStock: t.stock - t.dStock, dBought: t.dBought, pBought: t.bought - t.dBought, dXfer: t.dXfer, pXfer: t.xfer - t.dXfer, cart: t.cart, toDecide: t.toDecide };
    return html`<div className="fill">
      <div className="fill-bar" role="img" aria-label=${Math.round(t.got) + '% at site'}>${FILL.map(function (f) { var w = Math.max(0, v[f[0]]); return w > 0.2 ? html`<i key=${f[0]} className=${f[1]} style=${{ width: w + '%' }} title=${f[2] + ' · ' + Math.round(w) + '%'}></i>` : null; })}</div>
      <div className="fill-leg">
        <span><i className="f-st"></i><b>${'From store ' + Math.round(t.stock) + '%'}</b>${t.stock > 0.5 ? ' · ' + Math.round(t.stock ? t.dStock / t.stock * 100 : 0) + '% of it at site' : ''}</span>
        <span><i className="f-by"></i><b>${'Bought ' + Math.round(t.bought) + '%'}</b>${t.bought > 0.5 ? ' · ' + Math.round(t.bought ? t.dBought / t.bought * 100 : 0) + '% of it at site' : ''}</span>
        ${t.xfer > 0.5 ? html`<span><i className="f-xf"></i><b>${'From a site ' + Math.round(t.xfer) + '%'}</b></span>` : null}
        ${t.cart > 0.5 ? html`<span><i className="f-ct"></i><b>${'In the cart ' + Math.round(t.cart) + '%'}</b></span>` : null}
        ${t.toDecide > 0.5 ? html`<span><i className="f-td"></i><b>${'Not decided ' + Math.round(t.toDecide) + '%'}</b></span>` : null}
      </div></div>`;
  };
  var sugChips = function (x) {
    return html`<span className="pc-sug">${x.store > 0.0005 ? html`<span className="sg sg-st">${num(x.store) + ' from store'}</span>` : null}${x.buy > 0.0005 ? html`<span className="sg sg-by">${num(x.buy) + ' to buy'}</span>` : null}</span>`;
  };
  SCR.Decide = function (p) {
    var ctx = UI.use(), S = ctx.S, tS = useState(p.tab || 'todo'), qS = useState(''), clS = useState(null);
    var words = qS[0].trim().toLowerCase().split(/\s+/).filter(Boolean), sg = ERP.suggestions(S), fold = UI.useFold(qS[0]);
    var ctl = function (id) { return 'ln-' + id.replace(/\W/g, ''); };
    var todo = S.prns.filter(function (r) { return sg[r.id]; }).sort(function (a, b) { return a.need < b.need ? -1 : a.need > b.need ? 1 : a.id < b.id ? -1 : 1; });
    var srs = (S.sreqs || []).filter(function (q) { var k = ERP.srState(q).k; return k !== 'closed' && k !== 'done'; });
    var prog = S.prns.filter(function (r) { return r.status === 'approved' && !sg[r.id]; }).map(function (r) { return { r: r, f: ERP.prnFill(S, r) }; }).filter(function (x) { return !x.f.atSite; })
      .sort(function (a, b) { return a.r.need < b.r.need ? -1 : 1; });
    var srOpen = srs.filter(function (q) { return q.lines.some(function (l) { return ERP.srLeft(l) > 0.0005; }); }).length;
    var hay = function (r) { return r.id + ' ' + ERP.pname(S, r.project) + ' ' + ERP.uname(S, r.by) + ' ' + r.lines.map(function (l) { return l.item + ' ' + ERP.iname(l.item); }).join(' '); };
    var tab = tS[0], chip = function (k, l, n) { return { label: l, n: n, on: tab === k, go: function () { tS[1](k); } }; };
    var useSug = function (r) { ctx.act(function (N) { return ERP.decideSuggested(N, ctx.uid, r.id); }); };
    var todoCard = function (r) {
      var lines = sg[r.id], open = lines.map(function (x) { return x.idx; }), done = r.lines.length - open.length, ns = lines.filter(function (x) { return x.store > 0.0005; }).length, nb = lines.filter(function (x) { return x.buy > 0.0005; }).length;
      var op = fold.is(r.id);
      return html`<article key=${r.id} className=${'pc-card' + (r.need < ERP.TODAY ? ' late' : '') + (op ? ' open' : '')}>
        <header className="pc-h"><${UI.FoldHead} open=${op} ctl=${ctl(r.id)} id=${r.id} site=${ERP.pname(S, r.project)} count=${plural(lines.length, 'item') + ' to decide'} onClick=${function () { fold.flip(r.id); }} />${needTag(r.need)}<span className="sp"></span><small className="muted">${'Raised ' + ERP.d(r.raised) + ' by ' + ERP.uname(S, r.by)}</small></header>
        ${op ? html`<div className="pc-t" id=${ctl(r.id)}>
          <div className="pc-r pc-hd" aria-hidden="true"><span>Item</span><span>To decide</span><span>Free in store</span><span>Suggested</span></div>
          ${lines.map(function (x) { var fr = Math.max(0, ERP.storeRow(S, x.item).free); return html`<div key=${x.idx} className="pc-r">
            <span className="fp-i">${avatar(x.item, 34)}<span><b>${ERP.iname(x.item)}</b><small>${x.item + ' · ' + unit(x.item)}</small></span></span>
            <span data-l="To decide" className="fp-send">${num(x.toDecide)}</span>
            <span data-l="Free in store" className=${fr > 0.0005 ? 'good-t' : 'muted'}>${fr > 0.0005 ? num(fr) : 'none'}</span>
            <span data-l="Suggested">${sugChips(x)}</span></div>`; })}
        </div>` : null}
        <footer className="pc-f"><span className="muted">${'Suggested: ' + [ns ? plural(ns, 'line') + ' from the store' : '', nb ? plural(nb, 'line') + ' to the cart' : ''].filter(Boolean).join(', ') + (done ? ' · ' + plural(done, 'line') + ' already decided' : '')}</span><span className="sp"></span>
          <${UI.Btn} onClick=${function () { ctx.nav('decidePrn', { id: r.id }); }}>Decide line by line</${UI.Btn}><${UI.Btn} kind="pri" icon="check" onClick=${function () { useSug(r); }}>Use suggestion</${UI.Btn}></footer>
      </article>`;
    };
    var srCard = function (q) {
      var st = ERP.srState(q), left = q.lines.filter(function (l) { return ERP.srLeft(l) > 0.0005; }).length, ordered = q.lines.some(function (l) { return (l.ord || 0) > 0.0005; });
      var op = fold.is(q.id);
      return html`<article key=${q.id} className=${'pc-card sr' + (op ? ' open' : '')}>
        <header className="pc-h"><${UI.FoldHead} open=${op} ctl=${ctl(q.id)} id=${q.id} site="Central store" count=${plural(q.lines.length, 'item')} onClick=${function () { fold.flip(q.id); }} /><${UI.Tag} tone=${st.tone}>${st.label}</${UI.Tag}>${needTag(q.need)}<span className="sp"></span><small className="muted">${'Asked ' + ERP.d(q.date) + ' by ' + ERP.uname(S, q.by)}</small></header>
        <div className="pc-for"><span className="lbl">For</span><b>${q.forWhom}</b>${q.note ? html`<span className="muted">${'“' + q.note + '”'}</span>` : null}</div>
        ${op ? html`<div className="pc-t" id=${ctl(q.id)}>
          <div className="pc-r pc-hd" aria-hidden="true"><span>Item</span><span>Asked</span><span>In store now</span><span>Where it is</span></div>
          ${q.lines.map(function (l, i) { var row = ERP.storeRow(S, l.item); return html`<div key=${i} className="pc-r">
            <span className="fp-i">${avatar(l.item, 34)}<span><b>${ERP.iname(l.item)}</b><small>${l.item + ' · ' + unit(l.item)}</small></span></span>
            <span data-l="Asked" className="fp-send">${num(l.qty)}</span>
            <span data-l="In store now">${num(row.on) + (row.free > 0.0005 && row.free < row.on ? ' · ' + num(row.free) + ' free' : '')}</span>
            <span data-l="Where it is" className="pc-sug">${(l.rcv || 0) > 0.0005 ? html`<span className="sg sg-ok">${num(l.rcv) + ' received'}</span>` : null}${(l.ord || 0) > 0.0005 ? html`<span className="sg sg-by">${num(l.ord) + ' ordered'}</span>` : null}${(l.cart || 0) > 0.0005 ? html`<span className="sg sg-ct">${num(l.cart) + ' in the cart'}</span>` : null}${ERP.srLeft(l) > 0.0005 ? html`<span className="sg sg-td">${num(ERP.srLeft(l)) + ' to decide'}</span>` : null}</span></div>`; })}
        </div>` : null}
        <footer className="pc-f"><span className="muted">It is bought for the central store’s own stock and delivered there.</span><span className="sp"></span>
          ${!ordered ? html`<${UI.Btn} onClick=${function () { clS[1]({ id: q.id, note: '' }); }}>Close…</${UI.Btn}>` : null}
          ${left ? html`<${UI.Btn} kind="pri" icon="cart" onClick=${function () { ctx.act(function (N) { return ERP.srToCart(N, ctx.uid, q.id); }); }}>Add to cart</${UI.Btn}>` : html`<${UI.Btn} onClick=${function () { ctx.nav('cart'); }}>Open the cart</${UI.Btn}>`}</footer>
      </article>`;
    };
    var progCard = function (x) {
      var r = x.r, f = x.f, op = fold.is(r.id);
      return html`<article key=${r.id} className=${'pc-card' + (r.need < ERP.TODAY ? ' late' : '') + (op ? ' open' : '')}>
        <header className="pc-h"><${UI.FoldHead} open=${op} ctl=${ctl(r.id)} id=${r.id} site=${ERP.pname(S, r.project)} count=${plural(f.lines.length, 'item')} onClick=${function () { fold.flip(r.id); }} />${needTag(r.need)}<span className="sp"></span><span className="pc-pct"><b>${Math.round(f.pct.got) + '%'}</b> at site</span></header>
        <div className="pc-fill"><${SCR.FillBar} fill=${f} /></div>
        ${op ? html`<div className="pc-t" id=${ctl(r.id)}>
          <div className="pc-r pc-hd pc-r5" aria-hidden="true"><span>Item</span><span>Asked</span><span>From store</span><span>Bought</span><span>At site</span></div>
          ${f.lines.map(function (l) { return html`<div key=${l.idx} className="pc-r pc-r5">
            <span className="fp-i">${avatar(l.item, 30)}<span><b>${ERP.iname(l.item)}</b><small>${l.item + ' · ' + unit(l.item)}${l.xfer > 0.0005 ? ' · ' + num(l.xfer) + ' from a site' : ''}${l.cart > 0.0005 ? ' · ' + num(l.cart) + ' in the cart' : ''}</small></span></span>
            <span data-l="Asked">${num(l.asked)}</span><span data-l="From store">${z(l.stock)}</span><span data-l="Bought">${z(l.bought)}</span>
            <span data-l="At site" className=${l.got >= l.asked - 0.0005 ? 'good-t' : ''}>${z(l.got)}</span></div>`; })}
          <div className="pc-open"><button type="button" className="btn link" onClick=${function () { ctx.nav('prn', { id: r.id }); }}>${'Open ' + r.id + ' in full'}</button></div>
        </div>` : null}
      </article>`;
    };
    var shown = tab === 'todo' ? todo.filter(function (r) { return match(words, hay(r)); }) : tab === 'sr' ? srs.filter(function (q) { return match(words, q.id + ' ' + q.forWhom + ' ' + q.lines.map(function (l) { return l.item + ' ' + ERP.iname(l.item); }).join(' ')); }) : prog.filter(function (x) { return match(words, hay(x.r)); });
    return html`<${R.Fragment}>
      <div className="st-tools">${searchBox(qS, 'Find a PRN, site or item')}${fold.btn(shown.map(function (x) { return x.r ? x.r.id : x.id; }))}<span className="sp" style=${{ flex: 1 }}></span>
        ${todo.length > 1 && tab === 'todo' ? html`<${UI.Btn} onClick=${function () { var n = 0; var r = ctx.act(function (N) { todo.forEach(function (x) { if (ERP.suggestions(N)[x.id]) { ERP.decideSuggested(N, ctx.uid, x.id); n++; } }); return n + ' PRNs decided as suggested.'; }); }}>Use every suggestion</${UI.Btn}>` : null}
        <${UI.Btn} icon="cart" onClick=${function () { ctx.nav('cart'); }}>Cart</${UI.Btn}></div>
      <${UI.Chips} items=${[chip('todo', 'To decide', todo.length), chip('sr', 'Store requests', srOpen || srs.length), chip('prog', 'Decided · on the way', prog.length)]} />
      ${tab === 'todo' ? html`<div className="dp-tip"><span className="n">✓</span><span><b>For each line: the store sends it, or you buy it.</b><span>The suggestion takes free stock first, for the PRN needed soonest. Use it as it is, or decide line by line.</span></span></div>` : null}
      ${tab === 'prog' ? html`<div className="dp-tip"><span className="n">%</span><span><b>Everything decided, until it reaches the site.</b><span>Green is what the store sent from its own stock, blue is what was bought. Dark is at site; light is still on its way. A PRN leaves this list once all of it is at site.</span></span></div>` : null}
      <div className="fp-list">${tab === 'todo' ? shown.map(todoCard) : tab === 'sr' ? shown.map(srCard) : shown.map(progCard)}
        ${!shown.length ? html`<${UI.Card}><${UI.Empty} title=${words.length ? 'Nothing matches “' + qS[0] + '”' : tab === 'todo' ? 'Every approved PRN is decided' : tab === 'sr' ? 'No store requests' : 'Nothing on the way'}>${tab === 'todo' ? 'New PRNs show here once their approval is done.' : tab === 'sr' ? 'When the store asks for stock it shows here.' : 'Decided PRNs show here until all of it is at site.'}</${UI.Empty}></${UI.Card}>` : null}</div>
      ${clS[0] ? html`<${UI.Modal} title=${'Close ' + clS[0].id} sub="The store sees your reason" onClose=${function () { clS[1](null); }}
          foot=${html`<span className="sp"></span><${UI.Btn} onClick=${function () { clS[1](null); }}>Go back</${UI.Btn}><${UI.Btn} kind="bad" onClick=${function () { var r = ctx.act(function (N) { return ERP.closeStoreReq(N, ctx.uid, clS[0].id, clS[0].note); }); if (r !== undefined) clS[1](null); }}>Close the request</${UI.Btn}>`}>
          <${UI.Field} label="Why it is not being bought"><${UI.Area} value=${clS[0].note} onChange=${function (v) { clS[1](Object.assign({}, clS[0], { note: v })); }} /></${UI.Field}>
        </${UI.Modal}>` : null}
    </${R.Fragment}>`;
  };

  /* one PRN, line by line: from the store, buy, split — or ask a site that holds spare */
  SCR.DecidePrn = function (p) {
    var ctx = UI.use(), S = ctx.S, r = findBy(S.prns, p.id), whS = useState(null);
    var sg = (ERP.suggestions(S)[p.id] || []);
    var dS = useState(function () { var d = {}; sg.forEach(function (x) { d[x.idx] = { mode: x.buy < 0.0005 ? 'store' : x.store < 0.0005 ? 'buy' : 'split', store: String(x.store), buy: String(x.buy), xferFrom: '', xferQty: '' }; }); return d; });
    if (!r) return html`<${UI.Empty} title="No such PRN" />`;
    if (!sg.length) return html`<${UI.Card}><${UI.Empty} title="Nothing left to decide on this PRN">Every line is from the store, in the cart, ordered or asked of a site.</${UI.Empty}><div className="gap" style=${{ justifyContent: 'center' }}><${UI.Btn} onClick=${function () { ctx.nav('prn', { id: r.id }); }}>Open the PRN</${UI.Btn}><${UI.Btn} kind="pri" onClick=${function () { ctx.nav('decide'); }}>Back to PRNs</${UI.Btn}></div></${UI.Card}>`;
    var set = function (i, o) { var n = Object.assign({}, dS[0]); n[i] = Object.assign({}, n[i], o); dS[1](n); };
    var calc = function (x) { var d = dS[0][x.idx], fr = Math.max(0, ERP.storeRow(S, x.item).free);
      if (d.mode === 'store') return { st: x.toDecide, by: 0, xq: 0, fr: fr };
      if (d.mode === 'buy') return { st: 0, by: x.toDecide, xq: 0, fr: fr };
      return { st: Number(d.store) || 0, by: Number(d.buy) || 0, xq: d.xferFrom ? Number(d.xferQty) || 0 : 0, fr: fr }; };
    var rows = sg.map(function (x) { var c = calc(x), sum = r3(c.st + c.by + c.xq); c.bad = c.st > c.fr + 0.0005 ? 'Only ' + ERP.q(c.fr, x.item) + ' is free in the store' : sum > x.toDecide + 0.0005 ? 'That is more than the ' + ERP.q(x.toDecide, x.item) + ' still to decide' : ''; c.rest = r3(x.toDecide - sum); return { x: x, c: c }; });
    var tot = { st: rows.filter(function (y) { return y.c.st > 0.0005; }).length, by: rows.filter(function (y) { return y.c.by > 0.0005; }).length, xq: rows.filter(function (y) { return y.c.xq > 0.0005; }).length };
    var bad = rows.filter(function (y) { return y.c.bad; }).length, none = !rows.some(function (y) { return y.c.st + y.c.by + y.c.xq > 0.0005; });
    var confirm = function () { ctx.act(function (N) { var m = ERP.decidePrn(N, ctx.uid, r.id, rows.map(function (y) { var d = dS[0][y.x.idx]; return { idx: y.x.idx, store: y.c.st, buy: y.c.by, xferFrom: y.c.xq ? d.xferFrom : '', xferQty: y.c.xq }; })); ctx.later(function () { ctx.nav('decide'); }); return m; }); };
    return html`<${R.Fragment}>
      <${UI.KV} items=${[['Site', ERP.pname(S, r.project)], ['Needed by', ERP.d(r.need, true), r.need < ERP.TODAY ? 'late' : ''], ['Raised by', ERP.uname(S, r.by), ERP.d(r.raised)], ['Approved by', r.chain && r.chain.signed.length ? r.chain.signed.map(function (x) { return ERP.uname(S, x.by); }).join(', ') : '—']]} />
      <div className="dp-tip"><span className="n">✓</span><span><b>Choose for each item: from the store, buy it, or split.</b><span>It starts on the suggestion — free stock first. Anything you leave undecided stays here for later.</span></span></div>
      <div className="dc-lines">${rows.map(function (y) { var x = y.x, c = y.c, d = dS[0][x.idx], it = ERP.ITEMS[x.item];
        var sites = Object.keys(S.projects).filter(function (q) { return q !== r.project && ERP.siteHand(S, q, x.item) > 0; });
        var mode = function (m, l, dis, tip) { return html`<button type="button" className=${'seg-b' + (d.mode === m ? ' on' : '')} aria-pressed=${d.mode === m ? 'true' : 'false'} disabled=${dis} title=${tip || null} onClick=${function () { set(x.idx, { mode: m }); }}>${l}</button>`; };
        var result = c.bad ? html`<span className="bad-t">${c.bad}</span>` : html`<span className="dc-res">${[c.st > 0.0005 ? html`<span key="s" className="sg sg-st">${num(c.st) + ' from the store'}</span>` : null, c.by > 0.0005 ? html`<span key="b" className="sg sg-by">${num(c.by) + ' to the cart'}</span>` : null, c.xq > 0.0005 ? html`<span key="x" className="sg sg-xf">${num(c.xq) + ' asked of ' + ERP.pname(S, d.xferFrom)}</span>` : null, c.rest > 0.0005 ? html`<span key="r" className="sg sg-td">${num(c.rest) + ' left to decide'}</span>` : null]}</span>`;
        return html`<section key=${x.idx} className=${'dc-line' + (c.bad ? ' bad' : '')}>
          <div className="dc-top">${avatar(x.item, 42)}<span className="t"><b>${ERP.iname(x.item)}</b><small>${x.item + ' · ' + unit(x.item) + ' · free in store ' + num(c.fr) + ' · last paid ' + (ctx.money('purchase') ? ERP.inr(it.last) + '/' + unit(x.item) : '—')}</small><button type="button" className="btn link sw-wl" onClick=${function () { whS[1](x.item); }}>Where it lies</button></span>
            <span className="dp-ready"><small>To decide</small><b>${num(x.toDecide)}</b></span></div>
          <div className="dc-modes"><span className="seg" role="group" aria-label=${'How to fulfil ' + ERP.iname(x.item)}>${mode('store', 'From the store', c.fr < x.toDecide - 0.0005, c.fr < x.toDecide - 0.0005 ? 'Only ' + ERP.q(c.fr, x.item) + ' is free — split it' : '')}${mode('buy', 'Buy it')}${mode('split', sites.length ? 'Split or ask a site' : 'Split')}</span>${result}</div>
          ${d.mode === 'split' ? html`<div className="dc-split">
            <label><span>From the store</span><input className="inp num" inputMode="decimal" value=${d.store} aria-label=${'From the store, ' + ERP.iname(x.item)} onChange=${function (e) { set(x.idx, { store: numOnly(e.target.value) }); }} /></label>
            <label><span>Buy</span><input className="inp num" inputMode="decimal" value=${d.buy} aria-label=${'Buy, ' + ERP.iname(x.item)} onChange=${function (e) { set(x.idx, { buy: numOnly(e.target.value) }); }} /></label>
            ${sites.length ? html`<label className="w"><span>Ask a site that holds spare</span><span className="gap" style=${{ flexWrap: 'nowrap', gap: '6px' }}><${UI.Sel} label=${'Site to ask, ' + ERP.iname(x.item)} blank="No site" value=${d.xferFrom} onChange=${function (v) { set(x.idx, { xferFrom: v }); }} options=${sites.map(function (q) { return [q, S.projects[q].name + ' · holds ' + ERP.q(ERP.siteHand(S, q, x.item), x.item)]; })} /><input className="inp num" style=${{ width: '90px' }} inputMode="decimal" placeholder="0" value=${d.xferQty} aria-label=${'Quantity to ask, ' + ERP.iname(x.item)} onChange=${function (e) { set(x.idx, { xferQty: numOnly(e.target.value) }); }} /></span></label>` : null}
          </div>` : null}
        </section>`; })}</div>
      <div className="pk-bar"><span className=${bad ? 'warn-t' : 'muted'}>${bad ? 'Fix ' + plural(bad, 'line') + ' first' : [tot.st ? plural(tot.st, 'line') + ' from the store' : '', tot.by ? plural(tot.by, 'line') + ' to the cart' : '', tot.xq ? plural(tot.xq, 'line') + ' asked of a site' : ''].filter(Boolean).join(' · ') || 'Nothing chosen yet'}</span><span className="sp"></span>
        <${UI.Btn} onClick=${function () { ctx.back(); }}>Cancel</${UI.Btn}><${UI.Btn} kind="pri" icon="check" disabled=${bad > 0 || none} onClick=${confirm}>Confirm decisions</${UI.Btn}></div>
      ${whS[0] ? html`<${SCR.WhereSheet} item=${whS[0]} onClose=${function () { whS[1](null); }} />` : null}
    </${R.Fragment}>`;
  };


  /* ================================================================ cart */
  var reqStage = function (S, c) {
    if (c.status === 'returned') return ['Sent back · fix and resend', 'stopped'];
    if (c.status === 'approved') return ['Rates approved · choose delivery and place', 'attention'];
    if (c.status === 'draft') return ['Not sent yet', 'neutral'];
    return ['Rates with ' + ERP.desk(S, 'COMPARISON', c).who.map(function (u) { return ERP.uname(S, u); }).join(' or '), 'info'];
  };
  var partLabel = function (S, pt) { return pt.sr ? pt.sr + ' · central store' : pt.prn + ' · ' + ERP.pname(S, pt.project); };
  SCR.Cart = function () {
    var ctx = UI.use(), S = ctx.S, money = ctx.money('purchase'), cart = ERP.cart(S), lock = ERP.cartLocked(S);
    var offS = useState({}), openS = useState({}), eS = useState({}), whS = useState(null);
    var rows = cart.map(function (g) { var lk = lock[g.item] ? lock[g.item].qty : 0; return { g: g, lk: Math.min(lk, g.total), avail: r3(Math.max(0, g.total - lk)), by: lock[g.item] ? lock[g.item].by : [] }; })
      .sort(function (a, b) { return (b.avail > 0) - (a.avail > 0) || (a.g.parts[0].need < b.g.parts[0].need ? -1 : 1); });
    var orderable = rows.filter(function (x) { return x.avail > 0.0005; }), sel = orderable.filter(function (x) { return !offS[0][x.g.item]; });
    var est = ERP.sum(sel, function (x) { return x.avail * ERP.ITEMS[x.g.item].last; });
    var whoFor = {}; sel.forEach(function (x) { x.g.parts.forEach(function (pt) { whoFor[pt.prn || pt.sr] = 1; }); });
    var nPrn = Object.keys(whoFor).filter(function (k) { return /^PRN/.test(k); }).length, nSr = Object.keys(whoFor).length - nPrn;
    var reqs = S.cmps.filter(function (c) { return !c.po && ['pending', 'approved', 'returned', 'draft'].indexOf(c.status) >= 0; });
    var setPart = function (pt, v) { return ctx.act(function (N) { ERP.cartSet(N, ctx.uid, pt.prn || pt.sr, pt.idx, v); return (pt.prn || pt.sr) + ': ' + (Number(v) ? 'cart quantity changed.' : 'taken out of the cart. It is back with you to decide.'); }); };
    var item = function (x) {
      var g = x.g, it = g.item, off = !!offS[0][it], open = !!openS[0][it], fr = Math.max(0, ERP.storeRow(S, it).free), prnParts = g.parts.filter(function (pt) { return pt.prn; });
      return html`<article key=${it} className=${'ct-item' + (x.avail > 0.0005 && off ? ' off' : '') + (x.avail < 0.0005 ? ' locked' : '')}>
        ${x.avail > 0.0005 ? html`<label className="ct-check"><input type="checkbox" checked=${!off} aria-label=${'Order ' + ERP.iname(it)} onChange=${function () { var n = Object.assign({}, offS[0]); n[it] = !off; offS[1](n); }} /></label>` : html`<span className="ct-check lockic" title="In an order request"><${UI.Icon} name="clock" size=${18} /></span>`}
        ${avatar(it, 46)}
        <div className="ct-main">
          <div className="ct-h"><b>${ERP.iname(it)}</b><small className="muted">${it + ' · ' + unit(it) + (money ? ' · last paid ' + ERP.inr(ERP.ITEMS[it].last) + '/' + unit(it) : '')}</small></div>
          <div className="ct-for">${g.parts.map(function (pt) { return html`<span key=${(pt.prn || pt.sr) + pt.idx} className=${'ct-pt' + (pt.sr ? ' sr' : '')} title=${pt.forWhom || ''}><b>${num(pt.qty)}</b>${' for ' + partLabel(S, pt)}</span>`; })}</div>
          ${x.lk > 0.0005 ? html`<div className="ct-lock"><${UI.Icon} name="clock" size=${14} />${ERP.q(x.lk, it) + ' is in ' + x.by.map(function (c) { return c.id; }).join(', ') + ' — ' + reqStage(S, x.by[0])[0] + '.' + (x.avail > 0.0005 ? ' The other ' + ERP.q(x.avail, it) + ' can be ordered now.' : '')}</div>` : null}
          ${fr > 0.0005 && prnParts.length && !x.lk ? html`<div className="ct-hint">${ERP.q(fr, it) + ' is free in the store now. '}<button type="button" className="btn link" onClick=${function () { ctx.act(function (N) { return ERP.cartToStore(N, ctx.uid, prnParts[0].prn, prnParts[0].idx); }); }}>${'Send from the store instead for ' + prnParts[0].prn}</button></div>` : null}
          <div className="ct-acts">${!x.lk ? html`<${R.Fragment}><button type="button" className="btn link" aria-expanded=${open ? 'true' : 'false'} onClick=${function () { var n = Object.assign({}, openS[0]); n[it] = !open; openS[1](n); }}>${open ? 'Done changing' : 'Change quantities'}</button><button type="button" className="btn link bad-t" onClick=${function () { ctx.act(function (N) { g.parts.forEach(function (pt) { ERP.cartSet(N, ctx.uid, pt.prn || pt.sr, pt.idx, 0); }); return ERP.iname(it) + ' taken out of the cart. Each PRN is back with you to decide.'; }); }}>Remove</button></${R.Fragment}>` : null}<button type="button" className="btn link" onClick=${function () { whS[1](it); }}>Where it lies</button></div>
          ${open ? html`<div className="ct-parts">${g.parts.map(function (pt) { var k = (pt.prn || pt.sr) + ':' + pt.idx, v = eS[0][k] != null ? eS[0][k] : String(pt.qty);
            return html`<div key=${k} className="ct-part"><span className="t"><b>${partLabel(S, pt)}</b><small className="muted">${'needed ' + ERP.d(pt.need) + (pt.forWhom ? ' · for ' + pt.forWhom : '')}</small></span>
              <input className="inp num" style=${{ width: '96px' }} inputMode="decimal" value=${v} aria-label=${'Quantity for ' + (pt.prn || pt.sr)} onChange=${function (e) { var n = Object.assign({}, eS[0]); n[k] = numOnly(e.target.value); eS[1](n); }} />
              <${UI.Btn} kind="sm" disabled=${eS[0][k] == null} onClick=${function () { if (setPart(pt, v) !== undefined) { var n = Object.assign({}, eS[0]); delete n[k]; eS[1](n); } }}>Set</${UI.Btn}>
              ${pt.prn ? html`<${UI.Btn} kind="sm" disabled=${!(fr > 0.0005)} title=${fr > 0.0005 ? '' : 'Nothing free in the store'} onClick=${function () { ctx.act(function (N) { return ERP.cartToStore(N, ctx.uid, pt.prn, pt.idx); }); }}>From store</${UI.Btn}>` : null}
              <${UI.Btn} kind="sm bad" onClick=${function () { setPart(pt, 0); }}>Remove</${UI.Btn}></div>`; })}</div>` : null}
        </div>
        <div className="ct-q"><b>${num(x.avail > 0.0005 ? x.avail : g.total)}</b><small>${unit(it) + (x.avail > 0.0005 ? ' to order' : ' in approval')}</small>${money && x.avail > 0.0005 ? html`<small className="muted">${'≈ ' + ERP.money(x.avail * ERP.ITEMS[it].last)}</small>` : null}</div>
      </article>`;
    };
    var reqRow = function (c) { var st = reqStage(S, c); return html`<div key=${c.id} className=${'ct-req ' + st[1]}>
          <span className="t"><b>${c.id + (c.chosen ? ' · ' + ERP.SUPPLIERS[c.chosen].name : '')}</b><small>${c.items.map(function (x) { return ERP.q(x.qty, x.item) + ' ' + ERP.iname(x.item); }).join(', ')}</small></span><${UI.Tag} tone=${st[1]}>${st[0]}</${UI.Tag}>
          ${c.status === 'returned' ? html`<${UI.Btn} kind="sm pri" onClick=${function () { ctx.nav('checkout', { cmp: c.id }); }}>Fix and resend</${UI.Btn}>` : c.status === 'approved' ? html`<${UI.Btn} kind="sm pri" onClick=${function () { ctx.nav('checkout', { cmp: c.id }); }}>Choose delivery and place</${UI.Btn}>` : html`<${UI.Btn} kind="sm" onClick=${function () { ctx.nav('pos'); }}>Track</${UI.Btn}>`}</div>`; };
    var actReqs = reqs.filter(function (c) { return c.status === 'returned' || c.status === 'approved'; }), waitReqs = reqs.filter(function (c) { return actReqs.indexOf(c) < 0; });
    var lockedRows = rows.filter(function (x) { return x.avail < 0.0005; });
    if (!cart.length && !reqs.length) return html`<${UI.Card}><${UI.Empty} title="The cart is empty">Lines you decide to buy, and store requests you add, collect here.</${UI.Empty}><div className="gap" style=${{ justifyContent: 'center' }}><${UI.Btn} kind="pri" onClick=${function () { ctx.nav('decide'); }}>Go to PRNs</${UI.Btn}></div></${UI.Card}>`;
    return html`<${R.Fragment}>
      ${actReqs.length ? html`<section className="ct-reqs">${actReqs.map(reqRow)}</section>` : null}
      <div className="ct-wrap">
        <div className="ct-list">
          ${orderable.length > 1 ? html`<div className="gap ct-bar"><span className="muted">${plural(orderable.length, 'item')} to order</span><span className="sp" style=${{ flex: 1 }}></span><button type="button" className="btn link" onClick=${function () { offS[1]({}); }}>Select all</button><button type="button" className="btn link" onClick=${function () { var n = {}; orderable.forEach(function (x) { n[x.g.item] = true; }); offS[1](n); }}>Clear</button></div>` : null}
          ${orderable.map(item)}
          ${!orderable.length ? html`<div className="empty" style=${{ textAlign: 'left' }}>Nothing new to order. Everything in the cart is already in an order request.</div>` : null}
          ${waitReqs.length || lockedRows.length ? html`<details className="ct-wait"><summary><${UI.Icon} name="clock" size=${15} /><b>In approval</b><span className="muted">${[waitReqs.length ? plural(waitReqs.length, 'order request') : '', lockedRows.length ? plural(lockedRows.length, 'item') + ' waiting in them' : ''].filter(Boolean).join(' · ')}</span><span className="sp" style=${{ flex: 1 }}></span><small className="muted">Nothing to do until they are signed</small></summary>
            <div className="ct-wait-b">${waitReqs.map(reqRow)}${lockedRows.map(item)}</div></details>` : null}
        </div>
        <aside className="ct-sum">
          <h3>Order summary</h3>
          <div className="ck-row"><span>Items to order</span><b>${sel.length + ' of ' + orderable.length}</b></div>
          <div className="ck-row"><span>For</span><b>${[nPrn ? plural(nPrn, 'PRN') : '', nSr ? plural(nSr, 'store request') : ''].filter(Boolean).join(' · ') || '—'}</b></div>
          ${money ? html`<div className="ck-row big"><span>Estimate</span><b>${ERP.money(est)}</b></div><small className="muted">At last paid rates, before GST. The real price comes from the quotes.</small>` : null}
          <${UI.Btn} kind="pri" icon="cart" disabled=${!sel.length} onClick=${function () { ctx.nav('checkout', { items: sel.map(function (x) { return x.g.item; }) }); }}>Compare quotes and order</${UI.Btn}>
          <ol className="ct-how"><li>Compare quotes — type them or use Excel</li><li>Choose where it goes</li><li>Review and send for approval</li></ol>
        </aside>
      </div>
      ${whS[0] ? html`<${SCR.WhereSheet} item=${whS[0]} onClose=${function () { whS[1](null); }} />` : null}
    </${R.Fragment}>`;
  };

  /* ================================================================ checkout: compare, deliver, review */
  var TERMS = [['disc', 'Discount %'], ['freight', 'Freight (₹)'], ['credit', 'Credit days'], ['days', 'Delivery days']];
  SCR.Checkout = function (p) {
    var ctx = UI.use(), S = ctx.S, money = ctx.money('purchase');
    var old = p.cmp ? findBy(S.cmps, p.cmp) : null, legacy = !!(old && old.status === 'approved' && !old.po);
    var fS = useState(function () {
      var lock = ERP.cartLocked(S), items = old ? old.items.map(function (x) { return { item: x.item, qty: x.qty }; })
        : ERP.cart(S).filter(function (g) { return (p.items || []).indexOf(g.item) >= 0; }).map(function (g) { return { item: g.item, qty: r3(Math.max(0, g.total - (lock[g.item] ? lock[g.item].qty : 0))) }; }).filter(function (x) { return x.qty > 0.0005; });
      var quotes = {}, terms = {}, qty = {}, gst = {};
      Object.keys(ERP.SUPPLIERS).forEach(function (s) {
        quotes[s] = {}; items.forEach(function (x) { var v = old && old.quotes[s] ? old.quotes[s][x.item] : null; quotes[s][x.item] = v != null ? String(v) : ''; });
        var t = old && old.terms[s] ? old.terms[s] : {}; terms[s] = { disc: String(t.disc || 0), freight: String(t.freight || 0), credit: String(t.credit != null ? t.credit : ERP.SUPPLIERS[s].credit || 30), days: String(t.days || 7) };
      });
      items.forEach(function (x) { qty[x.item] = String(x.qty); gst[x.item] = String(old && old.plan && old.plan.gst && old.plan.gst[x.item] != null ? old.plan.gst[x.item] : 18); });
      var direct = old && old.plan ? Object.assign({}, old.plan.direct) : {};
      /* a comparison approved before delivery plans existed said 'direct to site' as a supplier term */
      if (legacy && old.terms[old.chosen] && old.terms[old.chosen].dest === 'SITE') ERP.cart(S).forEach(function (g) { if (qty[g.item]) g.parts.forEach(function (pt) { if (pt.prn) direct[pt.project] = true; }); });
      return { items: items.map(function (x) { return x.item; }), qty: qty, sups: old ? old.sups.slice() : ['DEC', 'SBC'], quotes: quotes, terms: terms, chosen: old ? old.chosen || '' : '', reason: old ? old.reason || '' : '', direct: direct, gst: gst, notes: old && old.plan ? old.plan.notes || '' : '' };
    });
    var steps = legacy ? [['del', 'Delivery'], ['rev', 'Review and place']] : [['cmp', 'Compare quotes'], ['del', 'Delivery'], ['rev', 'Review and send']];
    var stepS = useState(steps[0][0]), doneS = useState(null), f = fS[0];
    var setF = function (o) { fS[1](Object.assign({}, f, o)); };
    var go = function (st) { stepS[1](st); try { G.scrollTo(0, 0); } catch (e) { /* ignore */ } };
    if (doneS[0]) return html`<div className="pack-done">
      <div className="pd-ic"><${UI.Icon} name="check" size=${34} /></div>
      <h2>${doneS[0].po ? doneS[0].id + ' is placed' : doneS[0].id + ' is sent for approval'}</h2>
      <p className="muted">${doneS[0].po ? 'It is with ' + doneS[0].who + ' to sign. Once signed, ' + ERP.SUPPLIERS[f.chosen].name + ' can deliver.' : 'Management checks the rates first — two different people. When both have signed, the order to ' + ERP.SUPPLIERS[f.chosen].name + ' is placed on its own and goes to the GM of the project it serves, then Management.'}</p>
      <div className="gap" style=${{ justifyContent: 'center' }}><${UI.Btn} kind="pri" onClick=${function () { ctx.nav('pos'); }}>Track it in Orders</${UI.Btn}><${UI.Btn} onClick=${function () { ctx.nav('cart'); }}>Back to the cart</${UI.Btn}></div></div>`;
    if (!f.items.length) return html`<${UI.Card}><${UI.Empty} title="Nothing to order">Pick items in the cart first.</${UI.Empty}><div className="gap" style=${{ justifyContent: 'center' }}><${UI.Btn} kind="pri" onClick=${function () { ctx.nav('cart'); }}>Open the cart</${UI.Btn}></div></${UI.Card}>`;
    var N = function (v) { return Number(v) || 0; };
    var tmp = { items: f.items.map(function (it) { return { item: it, qty: N(f.qty[it]) }; }), sups: f.sups, quotes: {}, terms: {} };
    f.sups.forEach(function (s) { tmp.quotes[s] = {}; f.items.forEach(function (it) { if (N(f.quotes[s][it]) > 0) tmp.quotes[s][it] = N(f.quotes[s][it]); }); tmp.terms[s] = { disc: N(f.terms[s].disc), freight: N(f.terms[s].freight) }; });
    var best = ERP.cmpBest(tmp), land = function (s) { return ERP.cmpLanded(tmp, s); };
    var chosenOk = f.chosen && f.sups.indexOf(f.chosen) >= 0, chosenFull = chosenOk && land(f.chosen).complete;
    var needWhy = chosenFull && best && best !== f.chosen && !f.reason.trim();
    var cmpBlock = !f.items.some(function (it) { return N(f.qty[it]) > 0; }) ? 'Every quantity is 0' : !chosenOk ? 'Choose the supplier to order from' : !chosenFull ? 'Type every rate for ' + ERP.SUPPLIERS[f.chosen].name : needWhy ? 'Say why ' + ERP.SUPPLIERS[f.chosen].name + ' and not ' + ERP.SUPPLIERS[best].name : '';
    var qty = {}; f.items.forEach(function (it) { if (N(f.qty[it]) > 0) qty[it] = N(f.qty[it]); });
    var split = ERP.planSplit(S, qty, f.direct), places = Object.keys(split).sort(function (a, b) { return a === 'STORE' ? 1 : b === 'STORE' ? -1 : 0; });
    var sitesIn = []; ERP.cart(S).forEach(function (g) { if (qty[g.item]) g.parts.forEach(function (pt) { if (pt.prn && sitesIn.indexOf(pt.project) < 0) sitesIn.push(pt.project); }); });
    var t = chosenOk ? f.terms[f.chosen] : { disc: 0, freight: 0 }, rateOf = function (it) { return Math.round(N(f.quotes[f.chosen] && f.quotes[f.chosen][it]) * (1 - N(t.disc) / 100) * 100) / 100; };
    var basic = ERP.sum(Object.keys(qty), function (it) { return qty[it] * rateOf(it); }), gstAmt = ERP.sum(Object.keys(qty), function (it) { return qty[it] * rateOf(it) * N(f.gst[it]) / 100; }), total = basic + gstAmt + N(t.freight);
    var stepper = html`<div className="pk-steps" role="list" aria-label="Steps">${steps.map(function (x, i) { var at = steps.map(function (y) { return y[0]; }).indexOf(stepS[0]), on = i === at, past = i < at; return html`<button key=${x[0]} type="button" role="listitem" className=${'pk-step' + (on ? ' on' : past ? ' past' : '')} disabled=${!past} aria-current=${on ? 'step' : null} onClick=${function () { if (past) go(x[0]); }}><span>${past ? '✓' : i + 1}</span>${x[1]}</button>`; })}</div>`;
    var tip = function (n, title, sub) { return html`<div className="dp-tip"><span className="n">${n}</span><span><b>${title}</b>${sub ? html`<span>${sub}</span>` : null}</span></div>`; };

    /* ---- the comparison sheet, out to Excel and back */
    var download = async function () {
      var all = Object.keys(ERP.SUPPLIERS), cols = f.sups.concat(all.filter(function (s) { return f.sups.indexOf(s) < 0; }));
      var rows = [[{ v: 'Rate comparison', s: 'title' }], [{ v: 'AJ Power Solutions · ' + ERP.d(ERP.TODAY, true) + ' · type each supplier’s rate per unit, before GST. Leave a supplier blank if it did not quote.', s: 'sub' }], [],
        ['Sl', 'Item code', 'Item', 'Unit', 'Qty'].concat(cols.map(function (s) { return ERP.SUPPLIERS[s].name; }))];
      f.items.forEach(function (it, i) { rows.push([i + 1, it, ERP.iname(it), unit(it), N(f.qty[it])].concat(cols.map(function (s) { var v = N(f.quotes[s][it]); return v > 0 ? v : ''; }))); });
      rows.push([]);
      TERMS.forEach(function (tm) { rows.push(['', '', { v: tm[1], s: 'bold' }, '', ''].concat(cols.map(function (s) { return N(f.terms[s][tm[0]]); }))); });
      var blob = G.XL.write([{ name: 'Comparison', headAt: 3, widths: [6, 14, 40, 8, 10].concat(cols.map(function () { return 24; })), rows: rows },
        { name: 'How to fill', wrap: true, widths: [100], rows: [['How to fill the rate comparison'], ['One column per supplier. Type the rate per unit, before GST, against each item. Leave it blank if the supplier did not quote.'], ['Under the items: discount %, freight in rupees, credit days and delivery days for each supplier.'], ['Keep the item codes and the supplier names in the heading row as they are. Save the file and upload it on the same screen.']] }]);
      try { var r = await G.XL.save('Rate comparison ' + ERP.TODAY + '.xlsx', blob); if (r === 'saved') ctx.toast('Comparison sheet downloaded. Fill it in and upload it back here.'); } catch (e) { ctx.toast(e.message || 'The download did not go through', 'bad'); }
    };
    var upload = async function (e) {
      var file = e.target.files && e.target.files[0]; e.target.value = ''; if (!file) return;
      try {
        var grid = await G.XL.readFile(file), head = -1, cells = [];
        for (var r = 0; r < Math.min(grid.length, 12) && head < 0; r++) { cells = grid[r].map(function (c) { return String(c == null ? '' : c).trim().toLowerCase(); }); if (cells.indexOf('item code') >= 0) head = r; }
        if (head < 0) throw new Error('This is not the comparison sheet: the “Item code” heading was not found. Download the sheet from this screen and fill that.');
        var codeC = cells.indexOf('item code'), labC = cells.indexOf('item'), supC = {};
        cells.forEach(function (c, i) { Object.keys(ERP.SUPPLIERS).forEach(function (s) { if (c && (c === ERP.SUPPLIERS[s].name.toLowerCase() || c === s.toLowerCase())) supC[s] = i; }); });
        if (!Object.keys(supC).length) throw new Error('No supplier names were found in the heading row.');
        var quotes = JSON.parse(JSON.stringify(f.quotes)), terms = JSON.parse(JSON.stringify(f.terms)), got = {}, items = 0;
        grid.slice(head + 1).forEach(function (row) {
          var code = String(row[codeC] == null ? '' : row[codeC]).trim().toUpperCase(), lab = String(labC >= 0 && row[labC] != null ? row[labC] : '').trim().toLowerCase();
          if (code && f.items.indexOf(code) >= 0) { items++; Object.keys(supC).forEach(function (s) { var v = Number(String(row[supC[s]] == null ? '' : row[supC[s]]).replace(/[^0-9.]/g, '')); if (v > 0) { quotes[s][code] = String(v); got[s] = 1; } }); return; }
          var key = /discount/.test(lab) ? 'disc' : /freight/.test(lab) ? 'freight' : /credit/.test(lab) ? 'credit' : /delivery/.test(lab) ? 'days' : null;
          if (key) Object.keys(supC).forEach(function (s) { var raw = row[supC[s]]; if (raw == null || raw === '') return; var v = Number(String(raw).replace(/[^0-9.]/g, '')); if (isFinite(v)) terms[s][key] = String(v); });
        });
        var sups = f.sups.slice(); Object.keys(got).forEach(function (s) { if (sups.indexOf(s) < 0) sups.push(s); });
        if (!Object.keys(got).length) throw new Error('No rates were found against the items on this order.');
        setF({ quotes: quotes, terms: terms, sups: sups });
        ctx.toast('Read the rates of ' + plural(Object.keys(got).length, 'supplier') + ' for ' + plural(items, 'item') + ' from ' + file.name + '.');
      } catch (err) { ctx.toast(err.message || 'That file could not be read', 'bad'); }
    };

    var cmpStep = function () {
      var lowOf = function (it) { var vs = f.sups.map(function (s) { return N(f.quotes[s][it]); }).filter(function (v) { return v > 0; }); return vs.length ? Math.min.apply(null, vs) : 0; };
      var addable = Object.keys(ERP.SUPPLIERS).filter(function (s) { return f.sups.indexOf(s) < 0; });
      var setQ = function (s, it, v) { var q = Object.assign({}, f.quotes); q[s] = Object.assign({}, q[s]); q[s][it] = numOnly(v); setF({ quotes: q }); };
      var setT = function (s, k, v) { var q = Object.assign({}, f.terms); q[s] = Object.assign({}, q[s]); q[s][k] = numOnly(v); setF({ terms: q }); };
      return html`<${R.Fragment}>
        ${tip(1, 'Compare the suppliers’ quotes', 'Type each rate per unit, before GST — or download the sheet, fill it in Excel and upload it back. The lowest landed cost is marked; choose who to order from.')}
        ${old && old.status === 'returned' ? html`<${UI.Banner} tone="bad"><b>${'Sent back by ' + ERP.uname(S, (old.chain.events.filter(function (e) { return e.act === 'Sent back'; }).pop() || {}).by) + ':'}</b> ${old.returnNote || ''}</${UI.Banner}>` : null}
        <div className="gap ck-tools">
          <${UI.Btn} icon="down" onClick=${download}>Download comparison sheet</${UI.Btn}>
          <label className="btn"><${UI.Icon} name="up" />Upload filled sheet<input type="file" accept=".xlsx,.csv" style=${{ display: 'none' }} aria-label="Upload the filled comparison sheet" onChange=${upload} /></label>
          <span className="sp" style=${{ flex: 1 }}></span>
          ${addable.map(function (s) { return html`<${UI.Btn} key=${s} kind="sm" icon="plus" onClick=${function () { setF({ sups: f.sups.concat([s]) }); }}>${ERP.SUPPLIERS[s].name}</${UI.Btn}>`; })}
        </div>
        <div className="card ck-card"><div className="ck-scroll"><table className="ck-mx">
          <thead><tr><th className="it">Item</th><th className="q">Qty</th>${f.sups.map(function (s) { var on = f.chosen === s; return html`<th key=${s} className=${'sup' + (on ? ' on' : '')}><span className="sh"><b>${ERP.SUPPLIERS[s].name}</b><small>${ERP.SUPPLIERS[s].city}${s === best ? ' · lowest' : ''}</small></span>${f.sups.length > 1 ? html`<button type="button" className="ck-x" aria-label=${'Remove ' + ERP.SUPPLIERS[s].name} onClick=${function () { setF({ sups: f.sups.filter(function (x) { return x !== s; }), chosen: f.chosen === s ? '' : f.chosen }); }}>×</button>` : null}</th>`; })}</tr></thead>
          <tbody>
            ${f.items.map(function (it) { var lo = lowOf(it); return html`<tr key=${it}><td className="it"><span className="fp-i">${avatar(it, 30)}<span><b>${ERP.iname(it)}</b><small>${it + (money ? ' · last paid ' + ERP.inr(ERP.ITEMS[it].last) : '')}</small></span></span></td>
              <td className="q"><span className="ck-qty"><input className="inp num" inputMode="decimal" value=${f.qty[it]} aria-label=${'Order quantity, ' + ERP.iname(it)} onChange=${function (e) { var q = Object.assign({}, f.qty); q[it] = numOnly(e.target.value); setF({ qty: q }); }} /><small>${unit(it)}</small></span></td>
              ${f.sups.map(function (s) { var v = f.quotes[s][it], n = N(v); return html`<td key=${s} className=${'r' + (n > 0 && n === lo && f.sups.length > 1 ? ' lo' : '') + (f.chosen === s ? ' on' : '')}><input className="inp num" inputMode="decimal" placeholder=${money ? String(ERP.ITEMS[it].last) : ''} value=${v} aria-label=${ERP.SUPPLIERS[s].name + ' rate for ' + ERP.iname(it)} onChange=${function (e) { setQ(s, it, e.target.value); }} /></td>`; })}</tr>`; })}
            ${TERMS.map(function (tm) { return html`<tr key=${tm[0]} className="ck-tm"><td className="it" colSpan="2">${tm[1]}</td>${f.sups.map(function (s) { return html`<td key=${s} className=${'r' + (f.chosen === s ? ' on' : '')}><input className="inp num" inputMode="decimal" value=${f.terms[s][tm[0]]} aria-label=${tm[1] + ', ' + ERP.SUPPLIERS[s].name} onChange=${function (e) { setT(s, tm[0], e.target.value); }} /></td>`; })}</tr>`; })}
            <tr className="ck-totr"><td className="it" colSpan="2">Landed cost<small>quoted − discount + freight</small></td>${f.sups.map(function (s) { var l = land(s); return html`<td key=${s} className=${'r' + (s === best ? ' lo' : '') + (f.chosen === s ? ' on' : '')}><b>${l.complete ? (money ? ERP.money(l.landed) : 'all quoted') : l.quoted + ' of ' + f.items.length + ' quoted'}</b>${s === best ? html`<small className="good-t">lowest</small>` : null}</td>`; })}</tr>
            <tr className="ck-pickr"><td className="it" colSpan="2">Order from</td>${f.sups.map(function (s) { var on = f.chosen === s; return html`<td key=${s} className=${on ? 'on' : ''}><button type="button" className=${'ck-pick' + (on ? ' on' : '')} aria-pressed=${on ? 'true' : 'false'} onClick=${function () { setF({ chosen: s }); }}><span className="box" aria-hidden="true">${on ? '✓' : ''}</span>${on ? 'Chosen' : 'Choose'}</button></td>`; })}</tr>
          </tbody></table></div></div>
        ${chosenFull && best && best !== f.chosen ? html`<${UI.Field} label=${'Why ' + ERP.SUPPLIERS[f.chosen].name + ' and not ' + ERP.SUPPLIERS[best].name + (money ? ', which lands ' + ERP.money(land(f.chosen).landed - land(best).landed) + ' cheaper?' : '?') + ' Management reads this.'}><${UI.Area} value=${f.reason} onChange=${function (v) { setF({ reason: v }); }} /></${UI.Field}>` : null}
        <small className="muted">Ordering more than the cart holds? The extra comes to the central store as stock. Ordering less leaves the rest in the cart.</small>
        <div className="pk-bar"><${UI.Btn} onClick=${function () { ctx.nav('cart'); }}>Back to the cart</${UI.Btn}><span className="sp"></span><span className=${cmpBlock ? 'warn-t' : 'good-t'}>${cmpBlock || ERP.SUPPLIERS[f.chosen].name + ' chosen'}</span><${UI.Btn} kind="pri" disabled=${!!cmpBlock} onClick=${function () { go('del'); }}>Next: delivery</${UI.Btn}></div>
      </${R.Fragment}>`;
    };
    var delStep = function () {
      var whatFor = function (pl) { var o = split[pl]; return o ? Object.keys(o.items).map(function (it) { return ERP.q(o.items[it], it) + ' ' + ERP.iname(it); }).join(', ') : 'nothing'; };
      var toggle = function (site, on) { var d = Object.assign({}, f.direct); if (on) d[site] = true; else delete d[site]; setF({ direct: d }); };
      return html`<${R.Fragment}>
        ${tip(legacy ? 1 : 2, 'Choose where it goes', 'Like choosing a delivery address. Send a site’s share straight to the site, or let it come to the central store. Anything not sent straight to a site comes to the central store.')}
        ${legacy ? html`<${UI.Banner} tone="ok">${old.id + ' was approved with ' + ERP.SUPPLIERS[old.chosen].name + '. Choose the delivery, check the order and place it.'}</${UI.Banner}>` : null}
        <div className="ad-grid">
          ${sitesIn.map(function (site) { var on = !!f.direct[site], x = S.projects[site]; return html`<section key=${site} className=${'ad-card' + (on ? ' on' : '')}>
            <div className="ad-h"><span className="ic"><${UI.Icon} name="building" size=${20} /></span><span className="t"><b>${x.name}</b><small>${x.location || ''}</small></span></div>
            <div className="ad-for"><span className="lbl">This site’s share</span>${(function () { var mine = []; ERP.cart(S).forEach(function (g) { if (qty[g.item]) g.parts.forEach(function (pt) { if (pt.project === site && pt.prn) mine.push(ERP.q(pt.qty, g.item) + ' ' + ERP.iname(g.item) + ' · ' + pt.prn); }); }); return mine.join(', '); })()}</div>
            <div className="seg" role="group" aria-label=${'Deliver ' + x.name + '’s share to'}><button type="button" className=${on ? '' : 'on'} aria-pressed=${on ? 'false' : 'true'} onClick=${function () { toggle(site, false); }}>Central store</button><button type="button" className=${on ? 'on' : ''} aria-pressed=${on ? 'true' : 'false'} onClick=${function () { toggle(site, true); }}>Straight to site</button></div>
            <small className="muted">${on ? 'The supplier delivers to the site; the site receives it and the GRN is made there.' : 'It comes to the central store first, then goes to the site on a challan.'}</small>
          </section>`; })}
          <section className="ad-card store">
            <div className="ad-h"><span className="ic"><${UI.Icon} name="store" size=${20} /></span><span className="t"><b>Central Store — Hyderabad</b><small>${(S.stores.STORE && S.stores.STORE.location) || 'Hyderabad'}</small></span></div>
            <div className="ad-for"><span className="lbl">Gets</span>${whatFor('STORE')}</div>
            <small className="muted">Everything not sent straight to a site: store requests, extra stock, and the sites’ shares you keep at the store. The store receives it (GRN) and sends PRN material on to its site.</small>
          </section>
        </div>
        <div className="card ad-sum"><b>Deliveries on this order</b>${places.map(function (pl) { return html`<div key=${pl} className="ck-row"><span>${ERP.pname(S, pl)}</span><span className="muted">${whatFor(pl)}</span></div>`; })}</div>
        <div className="pk-bar"><${UI.Btn} onClick=${function () { if (legacy) ctx.nav('cart'); else go('cmp'); }}>Back</${UI.Btn}><span className="sp"></span><span className="muted">${plural(places.length, 'delivery address', 'delivery addresses')}</span><${UI.Btn} kind="pri" onClick=${function () { go('rev'); }}>Next: review</${UI.Btn}></div>
      </${R.Fragment}>`;
    };
    var revStep = function () {
      var sup = ERP.SUPPLIERS[f.chosen] || {}, gms = places.filter(function (pl) { return pl !== 'STORE'; }).concat(Object.keys(split.STORE ? split.STORE.for : {}).filter(function (k) { return /^PRN/.test(k); }).map(function (k) { var r = findBy(S.prns, k); return r ? r.project : null; })).filter(Boolean);
      var gm = gms.map(function (pp) { return S.projects[pp] && S.projects[pp].gm; }).filter(function (g, i, a) { return g && a.indexOf(g) === i; });
      var poWho = gm.length === 1 ? ERP.uname(S, gm[0]) + ' (GM of the project it serves), then Management' : 'Management, then a second Management signer';
      var send = function () {
        var res = null;
        var r = ctx.act(function (N0) {
          if (legacy) { var po = ERP.orderFromCmp(N0, ctx.uid, old.id, { direct: f.direct, gst: f.gst, notes: f.notes }); res = { id: po.id, po: true, who: ERP.desk(N0, 'PO', po).who.map(function (u) { return ERP.uname(N0, u); }).join(' or ') }; return po.id + ' placed with ' + ERP.SUPPLIERS[po.sup].name + '.'; }
          var quotes = {}, terms = {}; f.sups.forEach(function (s) { quotes[s] = {}; f.items.forEach(function (it) { if (N(f.quotes[s][it]) > 0) quotes[s][it] = N(f.quotes[s][it]); }); terms[s] = { disc: N(f.terms[s].disc), freight: N(f.terms[s].freight), credit: N(f.terms[s].credit), days: N(f.terms[s].days) }; });
          var gst = {}; f.items.forEach(function (it) { gst[it] = N(f.gst[it]); });
          var c = ERP.placeOrder(N0, ctx.uid, { cmp: old ? old.id : '', items: f.items.map(function (it) { return { item: it, qty: f.qty[it] }; }), sups: f.sups, quotes: quotes, terms: terms, chosen: f.chosen, reason: f.reason, direct: f.direct, gst: gst, notes: f.notes });
          res = { id: c.id }; return c.id + ' sent for approval with ' + ERP.SUPPLIERS[c.chosen].name + ' chosen.';
        });
        if (r !== undefined && res) doneS[1](res);
      };
      return html`<${R.Fragment}>
        ${tip(legacy ? 2 : 3, legacy ? 'Check the order and place it' : 'Check the order and send it for approval', legacy ? 'The rates are already approved. The order goes to ' + poWho + '.' : 'Management signs the rates; the order then places itself and goes to ' + poWho + '.')}
        <div className="ck-rev">
          <div className="ck-main">
            <${UI.Card} title=${sup.name || '—'} sub=${(sup.city || '') + (sup.gstin ? ' · GSTIN ' + sup.gstin : '')}>
              <div className="kv">${[['Credit', N(t.credit) + ' days'], ['Delivers in', N(t.days) + ' days after the order is approved'], ['Discount', N(t.disc) + '%'], ['Freight', money ? ERP.inr(N(t.freight)) : '—']].map(function (k) { return html`<div key=${k[0]}><span className="lbl">${k[0]}</span><b>${k[1]}</b></div>`; })}</div>
              ${f.reason ? html`<p className="muted" style=${{ margin: '10px 0 0' }}>${'Why this supplier: “' + f.reason + '”'}</p>` : best && best === f.chosen ? html`<p className="good-t" style=${{ margin: '10px 0 0', fontSize: '13px' }}>The lowest landed cost of ${plural(f.sups.length, 'quote')}.</p>` : null}
            </${UI.Card}>
            <${UI.Card} title="Items" flush=${true}>
              <${UI.Table} tools=${false} cols=${[{ k: 'i', label: 'Item', sub: 'c' }, { k: 'q', label: 'Qty', al: 'r' }].concat(money ? [{ k: 'r', label: 'Rate', al: 'r' }] : []).concat([{ k: 'g', label: 'GST', render: function (r) { return html`<select className="inp" style=${{ width: '84px' }} aria-label=${'GST on ' + r.i} value=${f.gst[r._it]} onChange=${function (e) { var gx = Object.assign({}, f.gst); gx[r._it] = e.target.value; setF({ gst: gx }); }}>${['0', '5', '12', '18', '28'].map(function (v) { return html`<option key=${v} value=${v}>${v + '%'}</option>`; })}</select>`; } }]).concat(money ? [{ k: 'a', label: 'Amount', al: 'r' }] : [])}
                rows=${Object.keys(qty).map(function (it) { return { i: ERP.iname(it), c: it, q: ERP.q(qty[it], it), r: ERP.inr(rateOf(it)), a: ERP.inr(qty[it] * rateOf(it) * (1 + N(f.gst[it]) / 100)), _it: it, _key: it }; })} />
              ${money ? html`<div className="ck-tot"><div><span>Basic</span><b>${ERP.inr(basic)}</b></div><div><span>GST</span><b>${ERP.inr(gstAmt)}</b></div>${N(t.freight) ? html`<div><span>Freight</span><b>${ERP.inr(N(t.freight))}</b></div>` : null}<div className="big"><span>Total</span><b>${ERP.inr(total)}</b></div></div>` : null}
            </${UI.Card}>
            <${UI.Card} title="Deliveries">${places.map(function (pl) { var o = split[pl]; return html`<div key=${pl} className="ck-del"><span className="ic"><${UI.Icon} name=${pl === 'STORE' ? 'store' : 'building'} size=${18} /></span><span className="t"><b>${ERP.pname(S, pl)}</b><small>${Object.keys(o.items).map(function (it) { return ERP.q(o.items[it], it) + ' ' + ERP.iname(it); }).join(', ')}</small><small className="muted">${'For ' + Object.keys(o.for).map(function (k) { return k === 'stock' ? 'store stock' : k; }).join(', ') + ' · received by ' + (pl === 'STORE' ? 'the central store' : 'the site')}</small></span></div>`; })}</${UI.Card}>
            <${UI.Field} label="Note to the supplier · optional"><${UI.Area} value=${f.notes} onChange=${function (v) { setF({ notes: v }); }} /></${UI.Field}>
          </div>
          <aside className="ct-sum">
            <h3>${legacy ? 'Place the order' : 'Send for approval'}</h3>
            ${money ? html`<div className="ck-row big"><span>Total incl. GST</span><b>${ERP.inr(total)}</b></div>` : null}
            <div className="ck-row"><span>Supplier</span><b>${sup.name}</b></div>
            <div className="ck-row"><span>Deliveries</span><b>${places.length}</b></div>
            <${UI.Btn} kind="pri" icon="send" onClick=${send}>${legacy ? 'Place the order' : 'Send for approval'}</${UI.Btn}>
            <ol className="ck-next">${legacy ? null : html`<li><b>Management checks the rates</b><small>two different people sign</small></li>`}<li><b>The order is placed</b><small>${'and goes to ' + poWho}</small></li><li><b>${sup.name + ' delivers'}</b><small>the store and the sites receive it</small></li></ol>
          </aside>
        </div>
        <div className="pk-bar"><${UI.Btn} onClick=${function () { go('del'); }}>Back</${UI.Btn}><span className="sp"></span><${UI.Btn} kind="pri" icon="send" onClick=${send}>${legacy ? 'Place the order' : 'Send for approval'}</${UI.Btn}></div>
      </${R.Fragment}>`;
    };
    return html`<${R.Fragment}>${stepper}${stepS[0] === 'cmp' ? cmpStep() : stepS[0] === 'del' ? delStep() : revStep()}</${R.Fragment}>`;
  };


  /* ================================================================ orders: from the moment it is sent */
  var STAGE = {
    rates: ['Rates with Management', 'info'], back: ['Sent back', 'stopped'], toorder: ['Rates approved · to place', 'attention'], draft: ['Draft · not sent', 'neutral'],
    order: ['Order waiting for signature', 'info'], placed: ['Placed · nothing delivered yet', 'info'], part: ['Partly delivered', 'attention'], done: ['Delivered', 'done']
  };
  var GROUP = { wait: ['rates', 'order'], you: ['back', 'toorder', 'draft'], way: ['placed', 'part'], done: ['done'] };
  var stepsOf = function (S, o) {
    var c = o.cmp, po = o.po, ev = function (chain, act) { var e = chain ? chain.events.filter(function (x) { return x.act === act; }).pop() : null; return e ? ERP.d(e.at) : ''; };
    var out = [{ k: 'sent', l: 'Sent', at: ERP.d(c ? c.on : po.date), st: 'done' }];
    if (c) out.push({ k: 'rates', l: 'Rates approved', at: c.status === 'approved' ? ev(c.chain, 'Approved') : '', st: c.status === 'approved' ? 'done' : c.status === 'returned' ? 'bad' : 'now', who: c.status === 'pending' ? ERP.desk(S, 'COMPARISON', c).who.map(function (u) { return ERP.uname(S, u); }).join(' or ') : c.status === 'returned' ? 'sent back' : '' });
    var ordSt = po ? (po.status === 'approved' ? 'done' : po.status === 'returned' ? 'bad' : po.status === 'pending' ? 'now' : 'todo') : c && c.status === 'approved' ? 'now' : 'todo';
    out.push({ k: 'order', l: 'Order approved', at: po && po.status === 'approved' ? ev(po.chain, 'Approved') : '', st: ordSt, who: po && po.status === 'pending' ? ERP.desk(S, 'PO', po).who.map(function (u) { return ERP.uname(S, u); }).join(' or ') : !po && c && c.status === 'approved' ? 'you place it' : '' });
    var rv = po ? ERP.poRecv(po) : null;
    out.push({ k: 'del', l: rv && !rv.full && !rv.none ? 'Delivered ' + rv.pct + '%' : 'Delivered', at: rv && rv.full ? ERP.d(po.rcpts.map(function (g) { return g.date; }).sort().pop()) : '', st: rv && rv.full ? 'done' : po && po.status === 'approved' ? 'now' : 'todo', who: po && po.status === 'approved' && !rv.full ? (po.expected < ERP.TODAY ? ERP.days(po.expected, ERP.TODAY) + ' days late' : 'due ' + ERP.d(po.expected)) : '' });
    return out;
  };
  /* ---------------------------------------------------------------- order status, to download
     The list: every order from the moment it is sent, where it stands, who has it and what has arrived. One order in
     full: its approvals, each location, every item ordered, received and still to come, and every delivery (GRN). */
  var gOf = function (o) { return Object.keys(GROUP).filter(function (k) { return GROUP[k].indexOf(o.stage) >= 0; })[0]; };
  var whoTxt = function (S, us) { return us.map(function (u) { return ERP.uname(S, u); }).join(' or ') || 'nobody active'; };
  var withWhom = function (S, o) {
    var c = o.cmp, po = o.po;
    if (o.stage === 'rates') return 'With ' + whoTxt(S, ERP.desk(S, 'COMPARISON', c).who) + ' to approve the rates';
    if (o.stage === 'order') return 'With ' + whoTxt(S, ERP.desk(S, 'PO', po).who) + ' to sign · level ' + po.chain.level + ' of ' + po.chain.levels;
    if (o.stage === 'back') { var d = po || c; return 'Sent back' + (d.returnNote ? ': ' + d.returnNote : '') + ' · with Procurement'; }
    if (o.stage === 'toorder') return 'Rates approved · Procurement chooses delivery and places it';
    if (o.stage === 'draft') return 'Not sent yet';
    var rv = ERP.poRecv(po);
    if (rv.full) return 'Delivered in full ' + ERP.d((po.rcpts || []).map(function (g) { return g.date; }).sort().pop());
    return (rv.none ? 'With the supplier · nothing delivered yet' : 'With the supplier · ' + rv.pct + '% delivered') + (po.expected < ERP.TODAY ? ' · ' + ERP.days(po.expected, ERP.TODAY) + ' days late' : ' · due ' + ERP.d(po.expected));
  };
  var ordersFor = function (S, uid, sc) {
    var role = ERP.role(S, uid), mine = ['GM', 'PM', 'SITE'].indexOf(role) >= 0;
    return ERP.orders(S).filter(function (o) { return o.po ? !mine || ERP.poProjects(S, o.po).some(function (x) { return sc.indexOf(x) >= 0; }) : !mine; });
  };
  var oValue = function (o) { return o.po ? ERP.poValue(o.po) + (o.po.freight || 0) : o.cmp && o.cmp.chosen ? ERP.cmpLanded(o.cmp, o.cmp.chosen).landed : 0; };
  var oTo = function (S, o) {
    if (o.po) return o.po.locs.map(function (l) { return ERP.pname(S, l.place); }).join(' + ');
    var c = o.cmp; return c && c.plan ? Object.keys(ERP.planSplit(S, c.items.reduce(function (m, x) { m[x.item] = x.qty; return m; }, {}), c.plan.direct)).map(function (pl) { return ERP.pname(S, pl); }).join(' + ') : '—';
  };
  ERP.REPORTS.push({ id: 'orderstatus', area: 'Procurement', title: 'Order status', desc: 'Every order from the moment it is sent: where it stands, who has it now, how much has arrived and what is late.', roles: ['MGMT', 'GM', 'PROC', 'STORE'], filters: ['kind', 'dates'],
    kinds: [['ALL', 'Every order'], ['you', 'Needs Procurement'], ['wait', 'Waiting for approval'], ['way', 'On the way'], ['done', 'Delivered']],
    run: function (S, uid, f) {
      var list = ordersFor(S, uid, ERP.scope(S, uid)).filter(function (o) { return (!f.kind || f.kind === 'ALL' || gOf(o) === f.kind) && (!f.from || o.date >= f.from) && (!f.to || o.date <= f.to); });
      var n = function (g) { return list.filter(function (o) { return gOf(o) === g; }).length; }, late = list.filter(function (o) { return o.po && o.po.status === 'approved' && !ERP.poRecv(o.po).full && o.po.expected < ERP.TODAY; }).length;
      return { tiles: [{ label: 'Orders', value: list.length }, { label: 'Waiting for approval', value: n('wait') }, { label: 'Needs Procurement', value: n('you'), tone: n('you') ? 'attention' : '' }, { label: 'On the way', value: n('way') }, { label: 'Late', value: late, tone: late ? 'stopped' : '' }, { label: 'Delivered', value: n('done'), tone: 'done' }],
        cols: [{ k: 'id', label: 'Order', kind: 'code', sub: 'from' }, { k: 'sup', label: 'Supplier' }, { k: 'sent', label: 'Sent' }, { k: 'st', label: 'Stage', kind: 'tag' }, { k: 'who', label: 'Where it stands' }, { k: 'to', label: 'Delivers to' }, { k: 'rcv', label: 'Received', kind: 'bar' }, { k: 'due', label: 'Due' }, { k: 'late', label: 'Late by', al: 'r' }, { k: 'val', label: 'Value', al: 'r', money: 'purchase' }],
        rows: list.map(function (o) { var po = o.po, st = STAGE[o.stage] || ['', 'neutral'], rv = po ? ERP.poRecv(po) : null, lt = po && po.status === 'approved' && !rv.full && po.expected < ERP.TODAY ? ERP.days(po.expected, ERP.TODAY) : 0;
          return { id: po ? po.id : o.cmp.id, from: po ? (o.cmp ? 'from ' + o.cmp.id : 'direct order') : 'order request', sup: o.sup ? ERP.SUPPLIERS[o.sup].name : '—', sent: ERP.d(o.date), _s_sent: o.date, st: [st[0], st[1]], who: withWhom(S, o), to: oTo(S, o),
            rcv: po && po.status === 'approved' ? [rv.pct, rv.pct + '%'] : [0, '—'], due: po ? ERP.d(po.expected) : '—', late: lt ? lt + ' days' : '—', lateTone: lt ? 'bad' : '', val: oValue(o) ? ERP.money(oValue(o)) : '—', _s_val: oValue(o), _go: po ? ['po', { id: po.id }] : ['cmp', { id: o.cmp.id }], _key: o.key }; }),
        foot: 'Newest first. Click an order for its approvals, each location and every delivery; the order page downloads its full status.' };
    } });

  /* one order in full, as a PDF and as an Excel workbook */
  var poDetail = function (S, po) {
    var I = ERP.ITEMS, rec = ERP.poRecv(po), approved = po.status === 'approved';
    var locs = po.locs.map(function (lc) {
      var items = Object.keys(lc.items).map(function (it) { var o = lc.items[it], r = lc.rcv[it] || 0; return { it: it, o: o, r: r, left: Math.max(0, o - r) }; });
      var ov = ERP.sum(items, function (x) { return x.o * I[x.it].rate; }), rv = ERP.sum(items, function (x) { return Math.min(x.r, x.o) * I[x.it].rate; }), done = items.filter(function (x) { return x.left < 0.0005; }).length;
      return { lc: lc, items: items, pct: ERP.pct(rv, ov), done: done, n: items.length, state: !approved ? ['Not approved yet', 'none'] : done === items.length ? ['Fully received', 'good'] : rv > 0 ? ['Partly received', 'warn'] : ['Not received yet', 'none'] };
    });
    var lt = approved && !rec.full && po.expected < ERP.TODAY ? ERP.days(po.expected, ERP.TODAY) : 0;
    var c = po.chain, apv = [];
    if (c) for (var lv = 1; lv <= c.levels; lv++) { var sg = c.signed.filter(function (x) { return x.lv === lv; })[0], d = ERP.deskAt(S, 'PO', po, lv);
      apv.push({ lv: lv, role: d.role, who: sg ? ERP.uname(S, sg.by) : whoTxt(S, d.who), at: sg ? ERP.d(sg.at, true) : c.status === 'pending' && c.level === lv ? 'waiting since ' + ERP.d(c.since, true) : '—', st: sg || c.status === 'approved' ? ['Signed', 'good'] : c.status === 'returned' && c.level === lv ? ['Sent back', 'bad'] : c.status === 'pending' && c.level === lv ? ['Waiting', 'info'] : ['After level ' + (lv - 1), 'none'] }); }
    var grns = (po.rcpts || []).slice().sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    return { rec: rec, st: ERP.poState(S, po), late: lt, locs: locs, apv: apv, grns: grns, lines: ERP.sum(locs, function (l) { return l.n; }), done: ERP.sum(locs, function (l) { return l.done; }) };
  };
  var PT = { done: 'good', attention: 'warn', stopped: 'bad', info: 'info', neutral: 'none' };
  SCR.poStatusPdf = function (S, po, money) {
    var P = G.PDF, doc = P.doc(), x = poDetail(S, po), top = function () { return P.head(doc, 'PURCHASE ORDER STATUS', po.id, 'As on ' + ERP.d(ERP.TODAY, true)); }, y = top();
    y = P.kv(doc, y, [['Supplier', ERP.SUPPLIERS[po.sup].name], ['Placed', ERP.d(po.date, true) + ' · ' + ERP.uname(S, po.by)], ['Status', x.st.label, P.TONE[PT[x.st.tone] || 'none'][1]],
      ['Expected', ERP.d(po.expected, true) + (x.late ? ' · ' + x.late + ' days late' : '')], ['Against', po.cmp ? 'Rate comparison ' + po.cmp : 'Direct order'], money ? ['Value incl. GST', ERP.inr(ERP.poValue(po)) + (po.freight ? ' + freight ' + ERP.inr(po.freight) : '')] : ['Delivers to', plural(po.locs.length, 'location')]]);
    y = P.tiles(doc, y, [{ label: 'Received', value: x.rec.pct + '%', tone: x.rec.full ? 'good' : x.rec.none ? 'none' : 'warn' }, { label: 'Lines complete', value: x.done + ' of ' + x.lines, tone: x.done === x.lines ? 'good' : 'none' }, { label: 'Locations', value: po.locs.length, tone: 'info' }, { label: 'Deliveries (GRNs)', value: x.grns.length, tone: 'info' }, { label: 'Late', value: x.late ? x.late + ' days' : 'No', tone: x.late ? 'bad' : 'good' }]);
    y = P.table(doc, { y: y, top: top, title: 'Approvals', cols: [{ label: 'Level', w: 38 }, { label: 'Who signs', w: 200 }, { label: 'Signed by / with', w: 120 }, { label: 'When', w: 100 }, { label: 'State', w: 65 }],
      rows: x.apv.map(function (a) { return [String(a.lv), a.role, a.who, a.at, P.chip(a.st[0], a.st[1])]; }), empty: 'Not sent for approval yet.' });
    y = P.table(doc, { y: y + 8, top: top, title: 'By location', accent: '#1f4e9c', cols: [{ label: 'Location', w: 160 }, { label: 'How it goes', w: 150 }, { label: 'Lines complete', w: 70, al: 'r' }, { label: 'Received', w: 60, al: 'r' }, { label: 'State', w: 83 }],
      rows: x.locs.map(function (l) { return [ERP.pname(S, l.lc.place), l.lc.place === 'STORE' ? 'To the central store, then to sites' : 'Straight to site', l.done + ' of ' + l.n, l.pct + '%', P.chip(l.state[0], l.state[1])]; }) });
    var rows = []; x.locs.forEach(function (l) { l.items.forEach(function (it) { rows.push([ERP.pname(S, l.lc.place), it.it, ERP.iname(it.it), ERP.ITEMS[it.it].unit, ERP.num(it.o), it.r > 0.0005 ? { t: ERP.num(it.r), c: '#1e7b3a', b: true } : '-', it.left > 0.0005 ? { t: ERP.num(it.left), c: '#8a5a00', b: true } : '-', it.left < 0.0005 ? P.chip('Received', 'good') : it.r > 0.0005 ? P.chip('Part', 'warn') : P.chip('Not yet', 'none')]); }); });
    y = P.table(doc, { y: y + 8, top: top, title: 'Items, location by location', cols: [{ label: 'Location', w: 96 }, { label: 'Item code', w: 62 }, { label: 'Item', w: 140 }, { label: 'Unit', w: 28 }, { label: 'Ordered', w: 48, al: 'r' }, { label: 'Received', w: 50, al: 'r' }, { label: 'To come', w: 44, al: 'r' }, { label: 'State', w: 55 }], rows: rows });
    y = P.table(doc, { y: y + 8, top: top, title: 'Deliveries received', accent: '#1e7b3a', cols: [{ label: 'GRN', w: 70 }, { label: 'Received on', w: 66 }, { label: 'Where', w: 110 }, { label: 'What came', w: 207 }, { label: 'Received by', w: 70 }],
      rows: x.grns.map(function (g) { return [g.doc, ERP.d(g.date, true), ERP.pname(S, g.place), Object.keys(g.items).map(function (it) { return ERP.q(g.items[it], it) + ' ' + ERP.iname(it); }).join(', '), ERP.uname(S, g.by)]; }), empty: 'Nothing has been delivered against this order yet.' });
    doc.footer(P.pageFoot('AJ Power Solutions · Status of purchase order ' + po.id + (money ? '' : ' · quantities only')));
    return doc.blob();
  };
  SCR.poStatusXlsx = function (S, po, money) {
    var x = poDetail(S, po), T = function (v, s) { return { v: v, s: s || 'data' }; }, tn = function (t) { return { good: 'good', warn: 'warn', bad: 'bad', info: 'info' }[t] || 'data'; };
    var sum = [[T('AJ Power Solutions — status of purchase order ' + po.id, 'title')], [T('As on ' + ERP.d(ERP.TODAY, true), 'sub')], [],
      [T('Supplier', 'bold'), T(ERP.SUPPLIERS[po.sup].name)], [T('Placed', 'bold'), T(ERP.d(po.date, true) + ' · ' + ERP.uname(S, po.by))], [T('Status', 'bold'), T(x.st.label, tn(PT[x.st.tone]))],
      [T('Expected', 'bold'), T(ERP.d(po.expected, true) + (x.late ? ' · ' + x.late + ' days late' : ''), x.late ? 'bad' : 'data')], [T('Against', 'bold'), T(po.cmp ? 'Rate comparison ' + po.cmp : 'Direct order')]]
      .concat(money ? [[T('Value incl. GST', 'bold'), T(Math.round(ERP.poValue(po)))]] : [])
      .concat([[T('Received', 'bold'), { v: x.rec.pct / 100, s: x.rec.full ? 'goodpct' : 'pct' }], [T('Lines complete', 'bold'), T(x.done + ' of ' + x.lines)], [], [T('Approvals', 'bold')], ['Level', 'Who signs', 'Signed by / with', 'When', 'State'].map(function (h) { return T(h, 'head'); })])
      .concat(x.apv.map(function (a) { return [T(a.lv), T(a.role), T(a.who), T(a.at), T(a.st[0], tn(a.st[1]))]; }))
      .concat([[], [T('By location', 'bold')], ['Location', 'How it goes', 'Lines complete', 'Received', 'State'].map(function (h) { return T(h, 'head'); })])
      .concat(x.locs.map(function (l) { return [T(ERP.pname(S, l.lc.place)), T(l.lc.place === 'STORE' ? 'To the central store, then to sites' : 'Straight to site'), T(l.done + ' of ' + l.n), { v: l.pct / 100, s: l.pct >= 100 ? 'goodpct' : 'pct' }, T(l.state[0], tn(l.state[1]))]; }));
    var ih = [[T('Items on ' + po.id + ', location by location', 'title')], []], ihead = ih.length, items = [];
    x.locs.forEach(function (l) { l.items.forEach(function (it, i) { var z = items.length % 2 ? 'zebra' : 'data'; items.push([T(ERP.pname(S, l.lc.place), z), T(it.it, z), T(ERP.iname(it.it), z), T(ERP.ITEMS[it.it].unit, z), T(it.o, z), T(it.r, it.r > 0.0005 ? 'good' : z), T(it.left, it.left > 0.0005 ? 'warn' : z), T(it.left < 0.0005 ? 'Received' : it.r > 0.0005 ? 'Part received' : 'Not received yet', it.left < 0.0005 ? 'good' : it.r > 0.0005 ? 'warn' : z)]); }); });
    var gh = [[T('Deliveries received against ' + po.id, 'title')], []], ghead = gh.length;
    var gr = x.grns.map(function (g, i) { var z = i % 2 ? 'zebra' : 'data'; return [T(g.doc, z), T(ERP.d(g.date, true), z), T(ERP.pname(S, g.place), z), T(Object.keys(g.items).map(function (it) { return ERP.q(g.items[it], it) + ' ' + ERP.iname(it); }).join(', '), z), T(ERP.uname(S, g.by), z)]; });
    return G.XL.write([
      { name: 'Status', widths: [22, 40, 26, 22, 18], rows: sum },
      { name: 'Items', headAt: ihead, filter: items.length ? { from: ihead, to: ihead + items.length } : null, widths: [26, 14, 40, 8, 12, 12, 12, 20], rows: ih.concat([['Location', 'Item code', 'Item', 'Unit', 'Ordered', 'Received', 'To come', 'State'].map(function (h) { return T(h, 'head'); })], items) },
      { name: 'Deliveries', headAt: ghead, widths: [14, 16, 26, 60, 20], rows: gh.concat([['GRN', 'Received on', 'Where', 'What came', 'Received by'].map(function (h) { return T(h, 'head'); })], gr.length ? gr : [[T('Nothing has been delivered against this order yet.', 'sub')]]) }
    ]);
  };
  SCR.saveFile = async function (ctx, name, blob, ext) { try { var r = await G.XL.save(name.replace(/[\\/:*?"<>|]/g, '-') + ext, blob); if (r === 'saved') ctx.toast(name + ' downloaded.'); } catch (e) { ctx.toast(e.message || 'The download did not go through', 'bad'); } };
  SCR.poStatusDocs = function (ctx, po) {
    var money = ctx.money('purchase');
    return [['Order status · PDF', function () { SCR.saveFile(ctx, 'Order status ' + po.id, SCR.poStatusPdf(ctx.S, po, money), '.pdf'); }], ['Order status · Excel', function () { SCR.saveFile(ctx, 'Order status ' + po.id, SCR.poStatusXlsx(ctx.S, po, money), '.xlsx'); }]];
  };
  SCR.Pos = function () {
    var ctx = UI.use(), S = ctx.S, money = ctx.money('purchase'), proc = ctx.role === 'PROC', qS = useState('');
    var all = ERP.orders(S).filter(function (o) { return !o.po || ['GM', 'PM', 'SITE'].indexOf(ctx.role) < 0 || ERP.poProjects(S, o.po).some(function (x) { return ctx.sc.indexOf(x) >= 0; }); });
    if (['GM', 'PM', 'SITE'].indexOf(ctx.role) >= 0) all = all.filter(function (o) { return o.po; });
    var n = { wait: 0, you: 0, way: 0, done: 0 }; all.forEach(function (o) { n[gOf(o)]++; });
    var fS = useState(n.you && proc ? 'you' : n.wait ? 'wait' : 'way'), words = qS[0].trim().toLowerCase().split(/\s+/).filter(Boolean), fold = UI.useFold(qS[0]);
    var items = function (o) { return o.po ? o.po.lines.map(function (l) { return { item: l.item, qty: l.qty }; }) : o.cmp.items; };
    var list = all.filter(function (o) { return (fS[0] === 'all' || gOf(o) === fS[0]) && match(words, o.key + ' ' + (o.cmp ? o.cmp.id : '') + ' ' + (o.sup ? ERP.SUPPLIERS[o.sup].name : '') + ' ' + items(o).map(function (x) { return x.item + ' ' + ERP.iname(x.item); }).join(' ')); });
    var chip = function (k, l) { return { label: l, n: k === 'all' ? all.length : n[k], on: fS[0] === k, go: function () { fS[1](k); } }; };
    var TAB = { you: 'Needs you', wait: 'Waiting for approval', way: 'On the way', done: 'Delivered', all: 'All orders' };
    /* the list as it is on screen — this tab, and the search if one is typed — in the Order status report's shape */
    var dlList = function (kind) {
      var out = ERP.runReport(S, ctx.uid, 'orderstatus', {}), keys = list.map(function (o) { return o.key; });
      out.rows = out.rows.filter(function (r) { return keys.indexOf(r._key) >= 0; });
      var shown = list, cnt = function (g) { return shown.filter(function (o) { return gOf(o) === g; }).length; };
      out.tiles = [{ label: 'Orders', value: shown.length }, { label: 'Waiting for approval', value: cnt('wait') }, { label: 'On the way', value: cnt('way') }, { label: 'Delivered', value: cnt('done'), tone: 'done' }];
      var fl = ['Showing: ' + TAB[fS[0]]].concat(words.length ? ['Search: ' + qS[0].trim()] : []), title = 'Order status';
      SCR.saveFile(ctx, title + ' - ' + TAB[fS[0]] + ' - ' + ERP.TODAY, kind === 'pdf' ? SCR.reportPdf(S, title, TAB[fS[0]], out, fl) : SCR.reportXlsx(title, out, TAB[fS[0]], fl), kind === 'pdf' ? '.pdf' : '.xlsx');
    };
    var value = function (o) { return o.po ? ERP.poValue(o.po) + (o.po.freight || 0) : o.cmp && o.cmp.chosen ? ERP.cmpLanded(o.cmp, o.cmp.chosen).landed : 0; };
    var card = function (o) {
      var st = STAGE[o.stage] || ['', 'neutral'], its = items(o), steps = stepsOf(S, o), c = o.cmp, po = o.po, op = fold.is(o.key);
      var now = steps.filter(function (x) { return x.st === 'now' || x.st === 'bad'; })[0], rv = po && po.status === 'approved' ? ERP.poRecv(po) : null;
      var acts = proc && !po && c.status === 'returned' ? html`<${UI.Btn} kind="sm" onClick=${function () { ctx.act(function (N) { return ERP.cancelOrderReq(N, ctx.uid, c.id); }); }}>Cancel the request</${UI.Btn}><${UI.Btn} kind="sm pri" onClick=${function () { ctx.nav('checkout', { cmp: c.id }); }}>Fix and resend</${UI.Btn}>`
        : proc && !po && c.status === 'approved' ? html`<${UI.Btn} kind="sm pri" onClick=${function () { ctx.nav('checkout', { cmp: c.id }); }}>Choose delivery and place</${UI.Btn}>` : null;
      return html`<article key=${o.key} className=${'od-card' + (op ? ' open' : '')}>
        <header className="od-h"><button type="button" className="od-tg" aria-expanded=${op ? 'true' : 'false'} onClick=${function () { fold.flip(o.key); }}><span className="pc-chev" aria-hidden="true"><${UI.Icon} name="chevr" size=${16} /></span>
          <span className="t"><b>${(po ? po.id : c.id + ' · order request') + (o.sup ? ' · ' + ERP.SUPPLIERS[o.sup].name : '')}</b><small>${'Sent ' + ERP.d(o.date) + ' · ' + plural(its.length, 'item') + (po && c ? ' · from ' + c.id : '')}</small></span></button>
          ${money && value(o) ? html`<span className="od-v">${ERP.money(value(o))}</span>` : null}<${UI.Tag} tone=${st[1]}>${st[0]}</${UI.Tag}></header>
        ${!op ? html`<div className="od-sum">${rv ? html`<span className="od-rv"><span className="bar"><i style=${{ width: rv.pct + '%' }}></i></span><small>${rv.pct + '% received'}</small></span>` : null}
          <span className="od-now">${now ? (now.st === 'bad' ? html`<b className="bad-t">Sent back</b>` : html`<${R.Fragment}>${'Next: '}<b>${now.l.replace(/ approved$/, ' approval').replace(/^Delivered$/, 'delivery')}</b>${now.who ? ' · with ' + now.who : ''}</${R.Fragment}>`) : rv && rv.full ? 'Everything has arrived' : ''}</span>
          ${acts ? html`<span className="od-acts">${acts}</span>` : null}</div>` : null}
        ${op ? html`<${R.Fragment}><ol className="od-steps">${steps.map(function (x) { return html`<li key=${x.k} className=${x.st}><i aria-hidden="true">${x.st === 'done' ? '✓' : x.st === 'bad' ? '!' : ''}</i><b>${x.l}</b><small>${x.at || x.who || ''}</small></li>`; })}</ol>
        ${(c && c.status === 'returned' && !po) || (po && po.status === 'returned') ? html`<div className="od-back"><b>${'Sent back: '}</b>${(po || c).returnNote || ''}</div>` : null}
        <div className="od-its">${its.slice(0, 4).map(function (x) { return html`<span key=${x.item}>${avatar(x.item, 26)}<span>${ERP.q(x.qty, x.item) + ' ' + ERP.iname(x.item)}</span></span>`; })}${its.length > 4 ? html`<span className="muted">${'+ ' + (its.length - 4) + ' more'}</span>` : null}</div>
        ${po ? html`<div className="od-locs">${po.locs.map(function (lc) { var o2 = 0, r2 = 0; Object.keys(lc.items).forEach(function (it) { o2 += lc.items[it]; r2 += Math.min(lc.rcv[it] || 0, lc.items[it]); }); var pc = o2 ? Math.round(r2 / o2 * 100) : 0; return html`<div key=${lc.place} className="od-loc"><span>${ERP.pname(S, lc.place)}</span><span className="bar"><i style=${{ width: pc + '%' }}></i></span><small>${pc + '%'}</small></div>`; })}</div>`
          : c && c.plan ? html`<div className="od-locs muted" style=${{ fontSize: '13px' }}>${'Delivers to ' + Object.keys(ERP.planSplit(S, c.items.reduce(function (m, x) { m[x.item] = x.qty; return m; }, {}), c.plan.direct)).map(function (pl) { return ERP.pname(S, pl); }).join(' and ')}</div>` : null}
        <footer className="od-f"><span className="sp"></span>
          ${c ? html`<${UI.Btn} kind="sm" onClick=${function () { ctx.nav('cmp', { id: c.id }); }}>Rate comparison</${UI.Btn}>` : null}
          ${po ? html`<${SCR.DocMenu} label="Download status" items=${SCR.poStatusDocs(ctx, po)} />` : null}
          ${po ? html`<${UI.Btn} kind="sm" onClick=${function () { ctx.nav('po', { id: po.id }); }}>Open the order</${UI.Btn}>` : null}
          ${acts}
        </footer></${R.Fragment}>` : null}
      </article>`;
    };
    return html`<${R.Fragment}>
      <div className="st-tools">${searchBox(qS, 'Find an order, supplier or item')}<span className="sp" style=${{ flex: 1 }}></span>
        ${['MGMT', 'GM', 'PROC', 'STORE'].indexOf(ctx.role) >= 0 ? html`<${SCR.DocMenu} kind="" label=${'Download ' + (fS[0] === 'all' ? 'all orders' : 'this list')} items=${[['Order status · PDF', function () { dlList('pdf'); }], ['Order status · Excel', function () { dlList('xlsx'); }]]} />` : null}
        ${list.length > 1 ? fold.btn(list.map(function (o) { return o.key; })) : null}
        ${proc ? html`<${UI.Btn} icon="cart" onClick=${function () { ctx.nav('cart'); }}>Cart</${UI.Btn}>` : null}</div>
      <${UI.Chips} items=${(proc ? [chip('you', 'Needs you')] : []).concat([chip('wait', 'Waiting for approval'), chip('way', 'On the way'), chip('done', 'Delivered'), chip('all', 'All')])} />
      <div className="fp-list">${list.map(card)}${!list.length ? html`<${UI.Card}><${UI.Empty} title=${words.length ? 'Nothing matches “' + qS[0] + '”' : 'Nothing here'}>${fS[0] === 'you' ? 'Nothing is waiting on you.' : 'Orders show here from the moment they are sent.'}</${UI.Empty}></${UI.Card}>` : null}</div>
    </${R.Fragment}>`;
  };

  /* ================================================================ the store asks Procurement for stock */
  SCR.StoreReqForm = function (p) {
    var ctx = UI.use(), S = ctx.S;
    var fS = useState(function () { return { lines: p.item ? [{ item: p.item, qty: '' }] : [], need: ERP.addDays(ERP.TODAY, 10), forWhom: '', note: '' }; }), qS = useState(''), f = fS[0];
    var setF = function (o) { fS[1](Object.assign({}, f, o)); };
    var words = qS[0].trim().toLowerCase().split(/\s+/).filter(Boolean), have = f.lines.map(function (l) { return l.item; });
    var found = words.length ? Object.keys(ERP.ITEMS).filter(function (it) { return have.indexOf(it) < 0 && match(words, it + ' ' + ERP.ITEMS[it].name + ' ' + (ERP.ITEMS[it].cat || '')); }).slice(0, 6) : [];
    var send = function () { var r = ctx.act(function (N) { var q = ERP.raiseStoreReq(N, ctx.uid, f); return q.id + ' sent to Procurement.'; }); if (r !== undefined) p.onClose(true); };
    return html`<${UI.Modal} wide=${true} title="Request material from Procurement" sub="For the central store’s own stock — say who or what it is for" onClose=${function () { p.onClose(false); }}
      foot=${html`<span className="muted" style=${{ fontSize: '13px' }}>${plural(f.lines.filter(function (l) { return Number(l.qty) > 0; }).length, 'item')}</span><span className="sp"></span><${UI.Btn} onClick=${function () { p.onClose(false); }}>Cancel</${UI.Btn}><${UI.Btn} kind="pri" icon="send" onClick=${send}>Send to Procurement</${UI.Btn}>`}>
      <div className="form">
        <${UI.Field} label="For · who or what it is for"><${UI.Inp} value=${f.forWhom} placeholder="e.g. Buffer stock for the November jobs · asked by Meera Iyer" onChange=${function (v) { setF({ forWhom: v }); }} /></${UI.Field}>
        <${UI.Field} label="Needed by"><${UI.Inp} type="date" value=${f.need} onChange=${function (v) { setF({ need: v }); }} /></${UI.Field}>
      </div>
      <div className="sr-pick"><label className="tb-s" style=${{ maxWidth: 'none' }}><${UI.Icon} name="search" /><input type="search" value=${qS[0]} placeholder="Add an item — type its name or code" aria-label="Find an item to add" onChange=${function (e) { qS[1](e.target.value); }} /></label>
        ${found.length ? html`<div className="sr-found">${found.map(function (it) { var row = ERP.storeRow(S, it); return html`<button key=${it} type="button" onClick=${function () { setF({ lines: f.lines.concat([{ item: it, qty: '' }]) }); qS[1](''); }}>${avatar(it, 28)}<span className="t"><b>${ERP.iname(it)}</b><small>${it + ' · ' + num(row.on) + ' ' + unit(it) + ' in store · ' + num(Math.max(0, row.free)) + ' free'}</small></span><${UI.Icon} name="plus" /></button>`; })}</div>` : null}</div>
      ${f.lines.length ? html`<div className="sr-lines">${f.lines.map(function (l, i) { var row = ERP.storeRow(S, l.item); return html`<div key=${l.item} className="sr-line">${avatar(l.item, 34)}<span className="t"><b>${ERP.iname(l.item)}</b><small>${l.item + ' · in store ' + num(row.on) + ' · free ' + num(Math.max(0, row.free)) + (row.order ? ' · ' + num(row.order) + ' on order' : '')}</small></span>
        <span className="ck-qty"><input className="inp num" inputMode="decimal" placeholder="0" value=${l.qty} aria-label=${'Quantity of ' + ERP.iname(l.item)} onChange=${function (e) { var ls = f.lines.slice(); ls[i] = Object.assign({}, l, { qty: numOnly(e.target.value) }); setF({ lines: ls }); }} /><small>${unit(l.item)}</small></span>
        <button type="button" className="ck-x" aria-label=${'Remove ' + ERP.iname(l.item)} onClick=${function () { setF({ lines: f.lines.filter(function (_, j) { return j !== i; }) }); }}>×</button></div>`; })}</div>` : html`<div className="empty" style=${{ textAlign: 'left' }}>Add the items the store needs.</div>`}
      <${UI.Field} label="Note · optional"><${UI.Area} value=${f.note} onChange=${function (v) { setF({ note: v }); }} /></${UI.Field}>
    </${UI.Modal}>`;
  };
  SCR.StoreReqs = function (p) {
    var ctx = UI.use(), S = ctx.S, nS = useState(!!p.item), fS = useState('open');
    var all = (S.sreqs || []).filter(function (q) { return q.store === (ctx.store || 'STORE'); });
    var gOf = function (q) { var k = ERP.srState(q).k; return k === 'closed' ? 'closed' : k === 'done' ? 'done' : 'open'; };
    var n = { open: 0, done: 0, closed: 0 }; all.forEach(function (q) { n[gOf(q)]++; });
    var list = all.filter(function (q) { return gOf(q) === fS[0]; });
    var chip = function (k, l) { return { label: l, n: n[k], on: fS[0] === k, go: function () { fS[1](k); } }; };
    return html`<${R.Fragment}>
      <div className="st-tools"><${UI.Chips} items=${[chip('open', 'Open'), chip('done', 'Received'), chip('closed', 'Closed')]} /><span className="sp" style=${{ flex: 1 }}></span><${UI.Btn} kind="pri" icon="plus" onClick=${function () { nS[1](true); }}>New request</${UI.Btn}></div>
      <div className="fp-list">${list.map(function (q) { var st = ERP.srState(q), ordered = q.lines.some(function (l) { return (l.ord || 0) > 0.0005; });
        return html`<article key=${q.id} className="pc-card sr">
          <header className="pc-h"><span className="fp-id"><b>${q.id}</b><span>${'asked ' + ERP.d(q.date)}</span></span><${UI.Tag} tone=${st.tone}>${st.label}</${UI.Tag}>${st.k !== 'done' && st.k !== 'closed' ? needTag(q.need) : null}</header>
          <div className="pc-for"><span className="lbl">For</span><b>${q.forWhom}</b>${q.note ? html`<span className="muted">${'“' + q.note + '”'}</span>` : null}</div>
          <div className="pc-t">
            <div className="pc-r pc-hd" aria-hidden="true"><span>Item</span><span>Asked</span><span>Ordered</span><span>Received</span></div>
            ${q.lines.map(function (l, i) { return html`<div key=${i} className="pc-r"><span className="fp-i">${avatar(l.item, 32)}<span><b>${ERP.iname(l.item)}</b><small>${l.item + ' · ' + unit(l.item)}</small></span></span>
              <span data-l="Asked" className="fp-send">${num(l.qty)}</span><span data-l="Ordered">${(l.ord || 0) + (l.rcv || 0) > 0.0005 ? num((l.ord || 0) + (l.rcv || 0)) : (l.cart || 0) > 0.0005 ? 'in the cart' : '—'}</span><span data-l="Received" className=${(l.rcv || 0) >= l.qty - 0.0005 ? 'good-t' : ''}>${z(l.rcv)}</span></div>`; })}
          </div>
          ${st.k !== 'closed' && st.k !== 'done' && !ordered ? html`<footer className="pc-f"><span className="muted">Procurement decides; it is delivered to the store and received here (GRN).</span><span className="sp"></span><${UI.Btn} kind="sm" onClick=${function () { ctx.act(function (N) { return ERP.closeStoreReq(N, ctx.uid, q.id, ''); }); }}>Withdraw</${UI.Btn}></footer>` : null}
        </article>`; })}
        ${!list.length ? html`<${UI.Card}><${UI.Empty} title=${fS[0] === 'open' ? 'No open requests' : 'Nothing here'}>${fS[0] === 'open' ? 'Ask Procurement for stock the store needs — from here, or from an item’s page under Stock.' : ''}</${UI.Empty}></${UI.Card}>` : null}</div>
      ${nS[0] ? html`<${SCR.StoreReqForm} item=${p.item} onClose=${function (sent) { nS[1](false); if (sent) fS[1]('open'); }} />` : null}
    </${R.Fragment}>`;
  };

  /* ================================================================ stock everywhere
     Procurement sees, for every item, where it lies right now — at each store, each site and on the road — and how
     much. Quantities only: what the stock is worth, place by place, is the Stock everywhere report in the Report
     center. One colour per kind of place — stores blue, sites aqua, on the road a light aqua (still on its way to a
     site) — checked for colour blindness in light and dark; thin marks; every number written beside its mark. */
  var KIND = { store: { cls: 'k-store', title: 'Stores', one: 'Store', icon: 'store' }, site: { cls: 'k-site', title: 'Sites', one: 'Site', icon: 'building' }, road: { cls: 'k-road', title: 'On the road', one: 'On the road', icon: 'truck' } };
  var pctTxt = function (p) { return p <= 0.0005 ? '0%' : p < 1 ? '<1%' : Math.round(p) + '%'; };
  var names = function (xs) { return xs.length <= 2 ? xs.join(' and ') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]; };
  SCR.pctTxt = pctTxt;

  /* A ring for part-to-whole at a glance: three parts at most (stores, sites, on the road), a 2px gap between them and
     the total in the middle. A big ring answers on hover and keyboard focus; the legend beside it has every number. */
  SCR.Donut = function (p) {
    var size = p.size || 168, th = p.thick || 18, c = size / 2, r = (size - th) / 2, C = 2 * Math.PI * r, tS = useState(null), tip = tS[0], at = 0;
    var parts = p.segs.filter(function (s) { return s.pct > 0.0005; }).map(function (s) { var len = s.pct / 100 * C, o = { s: s, off: at, len: len }; at += len; return o; });
    var gap = parts.length > 1 ? 2 : 0, live = !p.small;
    var show = function (x, e) {
      var box = e.currentTarget.ownerSVGElement.getBoundingClientRect(), px, py;
      if (e.type === 'focus' || e.clientX == null) { var mid = (x.off + x.len / 2) / C * 2 * Math.PI - Math.PI / 2; px = c + r * Math.cos(mid); py = c + r * Math.sin(mid); } else { px = e.clientX - box.left; py = e.clientY - box.top; }
      tS[1]({ s: x.s, x: px, y: py });
    };
    return html`<div className=${'dn' + (p.small ? ' sm' : '')} style=${{ width: size + 'px', height: size + 'px' }}>
      <svg viewBox=${'0 0 ' + size + ' ' + size} width=${size} height=${size} role=${live ? 'group' : 'img'} aria-label=${p.label}>
        <circle cx=${c} cy=${c} r=${r} fill="none" className="dn-track" strokeWidth=${th} />
        <g transform=${'rotate(-90 ' + c + ' ' + c + ')'}>${parts.map(function (x) {
          return html`<circle key=${x.s.key} cx=${c} cy=${c} r=${r} fill="none" className=${'dn-seg ' + KIND[x.s.kind].cls + (tip && tip.s.key === x.s.key ? ' on' : '')} strokeWidth=${th}
            strokeDasharray=${Math.max(0.8, x.len - gap) + ' ' + C} strokeDashoffset=${-x.off} tabIndex=${live ? 0 : null} aria-label=${live ? x.s.name + ': ' + x.s.val + ', ' + pctTxt(x.s.pct) : null}
            onPointerMove=${live ? function (e) { show(x, e); } : null} onPointerLeave=${live ? function () { tS[1](null); } : null} onFocus=${live ? function (e) { show(x, e); } : null} onBlur=${live ? function () { tS[1](null); } : null} />`;
        })}</g>
      </svg>
      ${p.center ? html`<div className="dn-c" aria-hidden="true"><b style=${{ fontSize: Math.max(13, Math.min(24, (size - 2 * th) / Math.max(5, String(p.center[0]).length) * 1.55)) + 'px' }}>${p.center[0]}</b><small>${p.center[1]}</small></div>` : null}
      ${tip ? html`<div className="sw-tip dn-tip" role="tooltip" style=${{ left: tip.x + 'px', top: tip.y + 'px' }}><i className=${KIND[tip.s.kind].cls}></i><b>${tip.s.val}</b><span>${tip.s.name + ' · ' + pctTxt(tip.s.pct)}</span></div>` : null}
    </div>`;
  };
  SCR.KindLegend = function (p) {
    return html`<div className="dn-leg">${p.items.filter(function (x) { return x.show !== false; }).map(function (x) {
      return html`<div key=${x.kind} className=${x.pct > 0.0005 ? '' : 'zero'}><i className=${KIND[x.kind].cls}></i><span>${x.title || KIND[x.kind].title}</span><b>${x.pct > 0.0005 ? x.val : '—'}</b><small>${x.pct > 0.0005 ? pctTxt(x.pct) : ''}</small></div>`;
    })}</div>`;
  };
  /* Place by place, grouped: a thin bar for each place's share of the whole, the amount and the share beside it. */
  SCR.WhereRows = function (p) {
    return html`<div className="sw-rows">${p.groups.map(function (g) {
      return html`<section key=${g.kind} className="sw-grp">
        <header className="sw-gh"><span className=${'sw-gi ' + KIND[g.kind].cls} aria-hidden="true"><${UI.Icon} name=${KIND[g.kind].icon} size=${13} /></span><b>${g.title || KIND[g.kind].title}</b><span className="sp"></span><span className="sw-gv"><b>${g.val}</b><small>${pctTxt(g.pct)}</small></span></header>
        ${g.rows.map(function (r) {
          var has = r.q > 0.0005, on = p.picked === r.key;
          var inner = [html`<span key="n" className="sw-n"><b>${r.name}</b>${r.sub ? html`<small>${r.sub}</small>` : null}</span>`,
            html`<span key="t" className="sw-track" aria-hidden="true">${has ? html`<i className=${KIND[g.kind].cls} style=${{ width: Math.max(1, r.pct) + '%' }}></i>` : null}</span>`,
            html`<span key="v" className="sw-v">${has ? html`<b>${r.val}</b>` : html`<span className="muted">nothing here</span>`}${has ? html`<small>${pctTxt(r.pct)}</small>` : null}</span>`];
          return p.onPick && has ? html`<button key=${r.key} type="button" className=${'sw-row' + (on ? ' on' : '') + (p.picked && !on ? ' dim' : '')} aria-pressed=${on ? 'true' : 'false'} title=${on ? 'Click again to show everything' : 'Show only ' + r.name} onClick=${function () { p.onPick(on ? null : r.key); }}>${inner}</button>`
            : html`<div key=${r.key} className=${'sw-row' + (has ? '' : ' zero')}>${inner}</div>`;
        })}
        ${g.none ? html`<p className="sw-none">${g.none}</p>` : null}
      </section>`;
    })}${p.total ? html`<div className="sw-row tot"><span className="sw-n"><b>${p.total.label}</b>${p.total.sub ? html`<small>${p.total.sub}</small>` : null}</span><span className="sw-v"><b>${p.total.val}</b><small>100%</small></span></div>` : null}</div>`;
  };
  /* the ring, its legend and the rows together: the item page, the quick look and the value report */
  SCR.ShareCard = function (p) {
    var s = p.share;
    return html`<${UI.Card} title=${s.title} sub=${s.sub} flush=${true} foot=${s.foot}>
      ${s.hasAny ? html`<div className="wl-top"><${SCR.Donut} size=${176} thick=${20} segs=${s.kinds.filter(function (k) { return k.pct > 0.0005; }).map(function (k) { return { key: k.kind, kind: k.kind, name: k.title || KIND[k.kind].title, val: k.val, pct: k.pct }; })} center=${s.center} label=${s.label} />
        <div className="wl-side"><span className="wl-h">${s.legendTitle || 'How it splits'}</span><${SCR.KindLegend} items=${s.kinds} />${s.note ? html`<p className="wl-note">${s.note}</p>` : null}</div></div>` : null}
      <${SCR.WhereRows} groups=${s.groups} total=${s.total} picked=${p.picked} onPick=${p.onPick} />
    </${UI.Card}>`;
  };

  /* Procurement › Stock: the places, then every item and where it lies — a heat grid, or a card per item */
  var heat = function (pct) { return pct <= 0.0005 ? 0 : pct < 10 ? 1 : pct < 25 ? 2 : pct < 50 ? 3 : pct < 75 ? 4 : 5; };
  var HEAT = ['', 'under 10%', '10–25%', '25–50%', '50–75%', '75% or more'];
  SCR.StockEverywhere = function (p) {
    var ctx = UI.use(), S = ctx.S, map = ERP.stockMap(S, { sites: ctx.sc, branch: ctx.branch });
    var qS = useState(''), cS = useState('All'), fS = useState(p.flt || 'all'), plS = useState(p.place || null);
    var vS = useState(function () { try { return localStorage.getItem('ajp.stockview.proc2') || (G.innerWidth && G.innerWidth < 760 ? 'cards' : 'grid'); } catch (e) { return 'grid'; } });
    var setView = function (v) { vS[1](v); try { localStorage.setItem('ajp.stockview.proc2', v); } catch (e) { /* only a convenience */ } };
    var st = {}; ERP.storeRows(S).forEach(function (r) { st[r.item] = r; });
    var at = {}; map.places.forEach(function (pl, i) { at[pl.key] = i; });
    var N = map.items.length, nIn = map.items.filter(function (w) { return w.total > 0.0005; }).length, rd = map.road.dcs;
    var qAt = function (w, key) { return key === 'ROAD' ? w.road : w.rows[at[key]].q; };
    var held = map.places.filter(function (pl) { return pl.n > 0; }), empty = map.places.filter(function (pl) { return !pl.n; });
    var cols = held.concat(map.road.n ? [{ key: 'ROAD', kind: 'road', name: 'On the road', title: plural(rd.length, 'challan'), short: plural(rd.length, 'challan'), sub: rd.map(function (d) { return d.id; }).join(' · '), n: map.road.n }] : []);
    var pick = plS[0] && cols.some(function (c) { return c.key === plS[0]; }) ? plS[0] : null, pickCol = pick ? cols.filter(function (c) { return c.key === pick; })[0] : null;

    var words = qS[0].trim().toLowerCase().split(/\s+/).filter(Boolean);
    var test = { all: function () { return true; }, store: function (w) { return w.store > 0.0005; }, sites: function (w) { return w.store < 0.0005 && w.site > 0.0005; }, road: function (w) { return w.road > 0.0005; }, none: function (w) { return w.total < 0.0005; }, short: function (w) { return st[w.item].st.k === 'short'; } };
    var flt = test[fS[0]] ? fS[0] : 'all';
    var atPick = function (w) { return !pick || qAt(w, pick) > 0.0005; };
    var list = map.items.filter(function (w) { var it = ERP.ITEMS[w.item]; return (cS[0] === 'All' || it.cat === cS[0]) && test[flt](w) && atPick(w) && match(words, w.item + ' ' + it.name + ' ' + (it.make || '')); })
      .sort(function (a, b) { return (b.total > 0.0005) - (a.total > 0.0005) || (st[b.item].st.k === 'short') - (st[a.item].st.k === 'short') || (ERP.iname(a.item) < ERP.iname(b.item) ? -1 : 1); });
    var cnt = function (k) { return map.items.filter(function (w) { return test[k](w) && atPick(w); }).length; };
    var chip = function (k, l) { return { label: l, n: cnt(k), on: flt === k, go: function () { fS[1](k); } }; };
    var kindsOf = function (w) { var T = w.total || 1; return [{ key: 'store', kind: 'store', name: 'In the stores', val: ERP.q(w.store, w.item), pct: w.store / T * 100 }, { key: 'site', kind: 'site', name: 'At sites', val: ERP.q(w.site, w.item), pct: w.site / T * 100 }, { key: 'road', kind: 'road', name: 'On the road', val: ERP.q(w.road, w.item), pct: w.road / T * 100 }]; };

    /* the places: every store and site holding something, and the road; click one to see only what it holds */
    var placeCard = function (c) {
      var on = pick === c.key, sub = c.kind === 'road' ? c.sub : c.sub;
      return html`<button key=${c.key} type="button" className=${'pl-card' + (on ? ' on' : '')} aria-pressed=${on ? 'true' : 'false'} onClick=${function () { plS[1](on ? null : c.key); }}>
        <span className="pl-top"><span className=${'pl-ic ' + KIND[c.kind].cls} aria-hidden="true"><${UI.Icon} name=${KIND[c.kind].icon} size=${15} /></span><span className="pl-kind">${KIND[c.kind].one}</span></span>
        <b className="pl-n">${c.title || c.name}</b><small className="pl-s" title=${sub}>${sub}</small>
        <span className="pl-q"><b>${c.n}</b>${c.n === 1 ? ' item' : ' items'}<small>${'of ' + N}</small></span>
        <span className="pl-meter" aria-hidden="true"><i className=${KIND[c.kind].cls} style=${{ width: c.n / N * 100 + '%' }}></i></span>
      </button>`;
    };
    /* the heat grid: an item a row, a place a column; the darker the cell, the more of that item's stock lies there */
    var grid = function () {
      return html`<div className="hm-card"><div className="hm-wrap"><table className="hm">
        <thead><tr><th scope="col" className="hm-i">Item</th>${cols.map(function (c) { return html`<th key=${c.key} scope="col" className=${'hm-h' + (pick === c.key ? ' on' : '')}><span className="hm-k"><i className=${KIND[c.kind].cls}></i>${KIND[c.kind].one}</span><b>${c.short}</b></th>`; })}<th scope="col" className="hm-t">Everywhere</th></tr></thead>
        <tbody>${list.map(function (w) { var it = ERP.ITEMS[w.item], go = function () { ctx.nav('stockItem', { item: w.item }); };
          return html`<tr key=${w.item} tabIndex="0" onClick=${go} onKeyDown=${function (e) { if (e.key === 'Enter') go(); }} aria-label=${it.name + ', ' + (w.total > 0.0005 ? ERP.q(w.total, w.item) + ' everywhere' : 'nothing anywhere') + '. Open where it lies.'}>
            <th scope="row" className="hm-i"><b>${it.name}</b><small>${w.item + ' · ' + it.unit}${st[w.item].st.k === 'short' ? html` · <span className="bad-t">short for open PRNs</span>` : null}</small></th>
            ${cols.map(function (c) { var q = qAt(w, c.key), pc = w.total > 0.0005 ? q / w.total * 100 : 0, h = heat(pc);
              return html`<td key=${c.key} className=${'hm-c h' + h + (pick === c.key ? ' on' : '')} title=${q > 0.0005 ? c.name + ': ' + ERP.q(q, w.item) + ' · ' + pctTxt(pc) + ' of it' : c.name + ': none'}>${q > 0.0005 ? html`<b>${num(q)}</b><small>${pctTxt(pc)}</small>` : html`<span className="hm-0">—</span>`}</td>`; })}
            <td className="hm-t">${w.total > 0.0005 ? html`<b>${num(w.total)}</b><small>${it.unit}</small>` : html`<span className="muted">nothing</span>`}</td>
          </tr>`; })}</tbody>
      </table></div>
      <div className="hm-leg"><span>Share of each item’s stock at that place</span>${[1, 2, 3, 4, 5].map(function (h) { return html`<span key=${h}><i className=${'hm-sw h' + h}></i>${HEAT[h]}</span>`; })}<span className="sp"></span><span className="muted">Click a row for where it lies</span></div></div>`;
    };
    var card = function (w) {
      var it = ERP.ITEMS[w.item], short = st[w.item].st.k === 'short', ord = { store: 0, site: 1, road: 2 };
      var hs = w.rows.filter(function (r) { return r.q > 0.0005; }).map(function (r) { return { key: r.key, kind: r.kind, short: r.short, name: r.name, q: r.q, pct: r.pct }; });
      if (w.road > 0.0005) hs.push({ key: 'ROAD', kind: 'road', short: 'On the road', name: 'On the road', q: w.road, pct: w.road / w.total * 100 });
      hs.sort(function (a, b) { return (b.key === pick) - (a.key === pick) || ord[a.kind] - ord[b.kind] || b.q - a.q; });
      var shown = hs.slice(0, 4), more = hs.length - shown.length;
      return html`<button key=${w.item} type="button" className=${'icard sw-card' + (short ? ' short' : '')} onClick=${function () { ctx.nav('stockItem', { item: w.item }); }}>
        <span className="ic-top">${avatar(w.item)}${short ? html`<${UI.Tag} tone="stopped">Short for open PRNs</${UI.Tag}>` : null}</span>
        <b className="ic-n">${it.name}</b><small className="muted">${w.item + (it.make ? ' · ' + it.make : '')}</small>
        ${w.total > 0.0005 ? html`<${R.Fragment}>
          <span className="sw-cq"><span className="ic-q"><b>${num(w.total)}</b><small>${it.unit + ' everywhere'}</small></span><${SCR.Donut} small=${true} size=${54} thick=${8} segs=${kindsOf(w)} label=${'Split: ' + kindsOf(w).filter(function (k) { return k.pct > 0.0005; }).map(function (k) { return k.name + ' ' + pctTxt(k.pct); }).join(', ')} /></span>
          <span className="sw-mini">${shown.map(function (h) { return html`<span key=${h.key} className=${pick === h.key ? 'on' : ''} title=${h.name}><i className=${KIND[h.kind].cls}></i><span className="nm">${h.short}</span><b>${num(h.q)}</b><small>${pctTxt(h.pct)}</small></span>`; })}${more > 0 ? html`<span className="more">${'+ ' + plural(more, 'more place')}</span>` : null}</span>
        </${R.Fragment}>` : html`<span className="sw-nil">Nothing in any store or site</span>`}
      </button>`;
    };
    return html`<${R.Fragment}>
      <section className="pl-sec" aria-label="Places">
        <div className="pl-head"><h3>Where the stock is</h3><span className="muted">${nIn + ' of ' + N + ' items are in stock somewhere' + (pick ? '' : ' · click a place to see only what it holds')}</span>${pick ? html`<button type="button" className="btn link" onClick=${function () { plS[1](null); }}>Show every place</button>` : null}</div>
        <div className="pl-cards">${cols.map(placeCard)}</div>
        ${empty.length ? html`<p className="pl-empty">${'Nothing at ' + names(empty.map(function (pl) { return pl.name; })) + '.'}</p>` : null}
      </section>
      <div className="st-tools">
        ${searchBox(qS, 'Find an item, code or make')}
        <select className=${'inp tb-f ' + (cS[0] !== 'All' ? 'set' : '')} aria-label="Category" value=${cS[0]} onChange=${function (e) { cS[1](e.target.value); }}><option value="All">Category: all</option>${(ERP.CATS || []).map(function (c) { return html`<option key=${c} value=${c}>${c}</option>`; })}</select>
        <span className="sp" style=${{ flex: 1 }}></span>
        <span className="seg" role="group" aria-label="View"><button type="button" className=${vS[0] === 'grid' ? 'on' : ''} aria-pressed=${vS[0] === 'grid' ? 'true' : 'false'} onClick=${function () { setView('grid'); }}>Grid</button><button type="button" className=${vS[0] === 'cards' ? 'on' : ''} aria-pressed=${vS[0] === 'cards' ? 'true' : 'false'} onClick=${function () { setView('cards'); }}>Cards</button></span>
      </div>
      <${UI.Chips} items=${[chip('all', 'All'), chip('store', 'In a store'), chip('sites', 'Only at sites'), chip('road', 'On the road'), chip('short', 'Short for open PRNs'), chip('none', 'Nothing anywhere')]} />
      ${pickCol ? html`<div className="sw-pick"><span>${'Only what ' + (pickCol.kind === 'road' ? 'is on the road' : pickCol.name + ' holds')}</span><button type="button" className="btn link" onClick=${function () { plS[1](null); }}>Show every place</button></div>` : null}
      ${!list.length ? html`<${UI.Card}><${UI.Empty} title="No item matches" /></${UI.Card}>` : vS[0] === 'grid' ? grid() : html`<div className="sw-cards">${list.map(card)}</div>`}
    </${R.Fragment}>`;
  };

  /* One item, everywhere: the ring, the split and the place-by-place rows, for the item page and the quick look */
  var PRN_ST = { short: 'Short for open PRNs', enough: 'Enough for open PRNs', coming: 'Open PRNs covered by orders', idle: 'No open PRN needs it' };
  var WHERE_FOOT = 'Store: on the shelf, including what is set aside for PRNs. Site: what reached it less what was issued to the people working. On the road: dispatched on a challan, not received yet.';
  var whereItem = function (ctx, it) {
    var S = ctx.S, I1 = ERP.ITEMS[it], w = ERP.stockWhere(S, it, { sites: ctx.sc, branch: ctx.branch }), r = ERP.storeRow(S, it), u = function (n) { return ERP.q(n, it); };
    var T = w.total, share = function (q) { return T > 0 ? q / T * 100 : 0; };
    var stores = w.rows.filter(function (x) { return x.kind === 'store'; }), sites = w.rows.filter(function (x) { return x.kind === 'site'; });
    var held = sites.filter(function (x) { return x.q > 0.0005; }).sort(function (a, b) { return b.q - a.q; }), none = sites.filter(function (x) { return x.q <= 0.0005; });
    var storeSub = function (x) {
      if (x.key !== 'STORE' || x.q < 0.0005) return x.sub;
      return [x.sub, num(Math.max(0, r.free)) + ' free to send', r.aside > 0.0005 ? num(r.aside) + ' set aside for PRNs' : '', r.rev > 0.0005 ? num(r.rev) + ' under review' : ''].filter(Boolean).join(' · ');
    };
    var groups = [
      { kind: 'store', val: u(w.store), pct: share(w.store), rows: stores.map(function (x) { return { key: x.key, name: x.name, sub: storeSub(x), q: x.q, pct: x.pct, val: u(x.q) }; }) },
      { kind: 'site', val: u(w.site), pct: share(w.site), rows: held.map(function (x) { return { key: x.key, name: x.name, sub: x.sub, q: x.q, pct: x.pct, val: u(x.q) }; }),
        none: !held.length ? 'Nothing at any site.' : none.length ? 'Nothing at ' + names(none.map(function (x) { return x.name; })) + '.' : '' }
    ].concat(w.road > 0.0005 ? [{ kind: 'road', val: u(w.road), pct: share(w.road), rows: w.dcs.map(function (x) { return { key: x.dc.id, name: x.dc.id + ' · to ' + ERP.pname(S, x.dc.to), sub: 'from ' + ERP.pname(S, x.dc.from) + ' · dispatched ' + ERP.d(x.dc.date) + (x.dc.status === 'part' ? ' · part received, the rest not yet' : ''), q: x.q, pct: x.pct, val: u(x.q) }; }) }] : []);
    var places = w.held - (w.road > 0.0005 ? 1 : 0);
    var share0 = { title: 'Where it lies', sub: 'Every store and site, in ' + I1.unit + (T > 0.0005 ? ' · point at the ring for its numbers' : ''), foot: WHERE_FOOT, hasAny: T > 0.0005,
      kinds: [{ kind: 'store', title: 'In the stores', val: u(w.store), pct: share(w.store) }, { kind: 'site', title: 'At sites', val: u(w.site), pct: share(w.site) }, { kind: 'road', title: 'On the road', val: u(w.road), pct: share(w.road), show: w.road > 0.0005 }],
      center: [num(T), I1.unit + ' everywhere'], label: 'How ' + I1.name + ' splits: in the stores ' + pctTxt(share(w.store)) + ', at sites ' + pctTxt(share(w.site)) + (w.road > 0.0005 ? ', on the road ' + pctTxt(share(w.road)) : ''),
      note: T > 0.0005 ? num(Math.max(0, r.free)) + ' ' + I1.unit + ' is free to send from the store now' + (held.length ? '; the most at a site is ' + num(held[0].q) + ' at ' + held[0].name : '') + '.' : '',
      groups: groups, total: { label: 'Total everywhere', sub: T > 0.0005 ? plural(places, 'place') + (places === 1 ? ' holds' : ' hold') + ' it' + (w.road > 0.0005 ? ', and ' + plural(w.dcs.length, 'challan') + ' on the road' : '') : 'Nothing in stock anywhere', val: u(T) } };
    return { w: w, r: r, u: u, T: T, share: share, held: held, places: places, card: share0, tag: [PRN_ST[r.st.k] || r.st.label, r.st.tone] };
  };

  /* Procurement › one item: how much lies where — each store, each site, what is on the road — and the total */
  SCR.ProcStockItem = function (p) {
    var ctx = UI.use(), it = p.item, I1 = ERP.ITEMS[it], d = whereItem(ctx, it), w = d.w, u = d.u, T = d.T;
    return html`<${R.Fragment}>
      <div className="si-head">${avatar(it, 48)}<span className="t"><small className="muted">Category</small><b style=${{ fontSize: '15px' }}>${(I1.cat || '—') + (I1.make ? ' · ' + I1.make : '')}</b></span><${UI.Tag} tone=${d.tag[1]}>${d.tag[0]}</${UI.Tag}></div>
      <${UI.Tiles} items=${[
        { label: 'Everywhere', value: T > 0.0005 ? u(T) : '—', sub: T > 0.0005 ? 'at ' + plural(d.places, 'place') + (w.road > 0.0005 ? ' and on the road' : '') : 'nothing in any store or site' },
        { label: 'In the stores', value: u(w.store), sub: pctTxt(d.share(w.store)) + ' of it · ' + num(Math.max(0, d.r.free)) + ' free to send' },
        { label: 'At sites', value: u(w.site), sub: pctTxt(d.share(w.site)) + ' of it · on ' + plural(d.held.length, 'site') },
        { label: 'On the road', value: w.road > 0.0005 ? u(w.road) : '—', sub: w.road > 0.0005 ? pctTxt(d.share(w.road)) + ' · on ' + plural(w.dcs.length, 'challan') : 'nothing in transit' }]} />
      <${SCR.ShareCard} share=${d.card} />
    </${R.Fragment}>`;
  };
  /* The same, without leaving the page: from a PRN line being decided, or an item in the cart */
  SCR.WhereSheet = function (p) {
    var ctx = UI.use(), it = p.item, d = whereItem(ctx, it), w = d.w;
    var sub = d.T > 0.0005 ? ERP.q(d.T, it) + ' everywhere · ' + ERP.q(Math.max(0, d.r.free), it) + ' free to send from the store' + (w.site > 0.0005 ? ' · ' + ERP.q(w.site, it) + ' at ' + plural(d.held.length, 'site') : '') : 'Nothing in any store or site';
    return html`<${UI.Modal} wide=${true} title=${ERP.iname(it)} sub=${it + ' · where it lies right now · ' + sub} onClose=${p.onClose}
        foot=${html`<span className="sp"></span><${UI.Btn} onClick=${function () { p.onClose(); ctx.nav('stockItem', { item: it }); }}>Open the item</${UI.Btn}><${UI.Btn} kind="pri" onClick=${p.onClose}>Done</${UI.Btn}>`}>
      <div className="sw-in"><${SCR.ShareCard} share=${Object.assign({}, d.card, { title: null, sub: null })} /></div>
    </${UI.Modal}>`;
  };

})(typeof window !== 'undefined' ? window : globalThis);
