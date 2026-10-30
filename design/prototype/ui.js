/* AJ Power ERP prototype — shared UI parts (React 18 + htm, no build step). */
(function (G) {
  var R = G.React, ERP = G.ERP;
  var html = G.htm.bind(R.createElement);
  var UI = G.UI = { html: html };
  UI.Ctx = R.createContext(null);
  UI.use = function () { return R.useContext(UI.Ctx); };
  var clamp = function (p) { return Math.max(0, Math.min(100, Number(p) || 0)); };

  var IC = {
    home: 'M3 11 12 4l9 7M5 10v10h14V10', building: 'M4 21V5l8-3 8 3v16M9 21v-4h6v4M8 8h2M14 8h2M8 12h2M14 12h2',
    grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', inbox: 'M3 13h5l2 3h4l2-3h5M5 5h14l2 8v6H3v-6z',
    alert: 'M12 3 2 20h20zM12 10v4M12 17v.5', chart: 'M4 4v16h16M8 16v-5M12 16V8M16 16v-3',
    users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M2.5 20c.8-3.4 3.4-5 6.5-5s5.7 1.6 6.5 5M16 4.5a3.5 3.5 0 0 1 0 6.5M18 15c1.8.6 3 2.2 3.5 5',
    clip: 'M7.5 4h-2v17h13V4h-2M9 2.8h6V5H9zM9 10h6M9 14h6M9 18h3', truck: 'M2 6h11v10H2zM13 9h4l4 4v3h-8M6 19a2 2 0 1 0 0-.1M17 19a2 2 0 1 0 0-.1',
    box: 'M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10', wallet: 'M3 6h15a2 2 0 0 1 2 2v10H3zM3 6l12-3v3M16 13h2',
    swap: 'M7 7h12l-3-3M17 17H5l3 3', person: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 21c1-4 4-6 8-6s7 2 8 6',
    undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3', panelOpen: 'M4 4h16v16H4zM9 4v16M16 10l-2 2 2 2', panelShut: 'M4 4h16v16H4zM9 4v16M14 10l2 2-2 2', up: 'M12 19V5M5 12l7-7 7 7', edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5Z', print: 'M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v7H6z', sent: 'M5 12h14M13 6l6 6-6 6M5 6v12', list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
    store: 'M3 21V9l9-5 9 5v12M7 21v-8h10v8M7 17h10', send: 'M22 2 11 13M22 2l-7 20-4-9-9-4z',
    down: 'M12 3v12M7 10l5 5 5-5M4 21h16', receipt: 'M5 3h14v18l-2.5-1.5L14 21l-2-1.5-2 1.5-2.5-1.5L5 21ZM9 8h6M9 12h6M9 16h4',
    move: 'M20 11a8 8 0 0 0-14.9-3.5M4 4v4h4M4 13a8 8 0 0 0 14.9 3.5M20 20v-4h-4', cube: 'M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5M12 12v10',
    split: 'M6 3v6a6 6 0 0 0 6 6h6M18 15l-3-3M18 15l-3 3M6 21v-4', book: 'M4 4h11a3 3 0 0 1 3 3v13H7a3 3 0 0 1-3-3zM4 17a3 3 0 0 1 3-3h11',
    cart: 'M7.6 20a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0-2.8 0M16.6 20a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0-2.8 0M2.5 3h2.6l2.4 11.2a2 2 0 0 0 2 1.6h8.1a2 2 0 0 0 1.9-1.5L21.5 7H6',
    bell: 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0', menu: 'M4 6h16M4 12h16M4 18h16',
    sun: 'M12 4V2M12 22v-2M4 12H2M22 12h-2M5.6 5.6 4.2 4.2M19.8 19.8l-1.4-1.4M5.6 18.4l-1.4 1.4M19.8 4.2l-1.4 1.4M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10',
    plus: 'M12 5v14M5 12h14', check: 'M20 6 9 17l-5-5', x: 'M18 6 6 18M6 6l12 12', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6',
    gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
    trend: 'M3 17l6-6 4 4 8-8M15 7h6v6', camera: 'M4 8h3.5L9.5 5h5l2 3H20v11H4zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z', clipx: 'M8 12.5l6.2-6.2a2.6 2.6 0 0 1 3.7 3.7L10 17.9a4.2 4.2 0 0 1-6-6L11.6 4.3',
    search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14M21 21l-4.3-4.3', sort: 'M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4', cols: 'M4 4h16v16H4zM10 4v16M16 4v16', star: 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z', clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 7v5l3 2',
    dot: 'M12 12h.01', chevr: 'M9 6l6 6-6 6'
  };
  UI.IC = IC;
  UI.Icon = function (p) { return html`<svg viewBox="0 0 24 24" width=${p.size || 17} height=${p.size || 17} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style=${{ flex: 'none' }}><path d=${IC[p.name] || IC.dot}></path></svg>`; };

  UI.Tag = function (p) { return html`<span className=${'tag ' + (p.tone || '')}>${p.children}</span>`; };
  UI.Btn = function (p) { return html`<button type="button" className=${'btn ' + (p.kind || '')} onClick=${p.onClick} disabled=${p.disabled} title=${p.title}>${p.icon ? html`<${UI.Icon} name=${p.icon} size=${15} />` : null}${p.children}</button>`; };
  UI.Card = function (p) {
    var head = p.title || p.act;
    return html`<section className="card" id=${p.id}>
      ${head ? html`<div className="card-h"><div>${p.title ? html`<h3>${p.title}</h3>` : null}${p.sub ? html`<p>${p.sub}</p>` : null}</div><span className="sp"></span>${p.act || null}</div>` : null}
      ${p.flush ? p.children : html`<div className="card-b">${p.children}</div>`}
      ${p.foot ? html`<div className="card-f">${p.foot}</div>` : null}
    </section>`;
  };
  UI.Tiles = function (p) {
    return html`<div className="tiles">${p.items.map(function (t, i) {
      var inner = [html`<span className="l" key="l">${t.label}</span>`, html`<span className="v" key="v">${t.value}</span>`, t.sub ? html`<span className="s" key="s">${t.sub}</span>` : null];
      return t.go ? html`<button key=${i} type="button" className=${'tile ' + (t.tone || '')} onClick=${t.go}>${inner}</button>` : html`<div key=${i} className=${'tile ' + (t.tone || '')}>${inner}</div>`;
    })}</div>`;
  };
  UI.Bar = function (p) { return html`<span className="barcell"><span className=${'bar ' + (p.cls || '')}><i style=${{ width: clamp(p.pct) + '%' }}></i></span>${p.label ? html`<small>${p.label}</small>` : null}</span>`; };
  UI.Banner = function (p) { return html`<div className=${'banner ' + (p.tone || 'info')}><div>${p.children}</div>${p.act || null}</div>`; };
  UI.Empty = function (p) { return html`<div className="empty"><b>${p.title}</b>${p.children}</div>`; };
  UI.KV = function (p) { return html`<div className="kv">${p.items.filter(Boolean).map(function (x, i) { return html`<div key=${i}><span className="lbl">${x[0]}</span><b>${x[1]}</b>${x[2] ? html`<small className="muted">${x[2]}</small>` : null}</div>`; })}</div>`; };
  UI.Chips = function (p) {
    return html`<div className="chips">${p.label ? html`<span className="muted" style=${{ fontSize: '12.5px' }}>${p.label}</span>` : null}${p.items.map(function (c, i) { return html`<button key=${i} type="button" className="btn toggle" aria-pressed=${c.on ? 'true' : 'false'} onClick=${c.go}>${c.label}${c.n != null ? html` <span className="n">${c.n}</span>` : null}</button>`; })}</div>`;
  };
  UI.Legend = function (p) { return html`<div className="legend">${p.items.map(function (l, i) { return html`<span key=${i}><i className=${l[0]}></i>${l[1]}</span>`; })}</div>`; };

  var toneCls = { bad: 'bad-t', good: 'good-t', warn: 'warn-t' };
  UI.cell = function (c, row) {
    if (c.render) return c.render(row);
    var v = row[c.k];
    if (c.kind === 'tag' && Array.isArray(v)) { var tg = html`<${UI.Tag} tone=${v[1]}>${v[0]}</${UI.Tag}>`; return c.sub && row[c.sub] ? html`<span>${tg}<small>${row[c.sub]}</small></span>` : tg; }
    if (c.kind === 'bar' && Array.isArray(v)) return html`<${UI.Bar} pct=${v[0]} label=${v[1]} cls=${v[0] >= 100 ? 'ok' : ''} />`;
    var t = row[c.k + 'Tone'], main = c.kind === 'code' ? html`<span className="code">${v}</span>` : t ? html`<span className=${toneCls[t] || ''}>${v}</span>` : v;
    return c.sub && row[c.sub] ? html`<span>${main}<small>${row[c.sub]}</small></span>` : main;
  };
  /* ---------------------------------------------------------------- smart table
     Follows the SAP Fiori list report: search and filter fields above the table (live, no Go button),
     a toolbar with the row count, sort and column settings, a chevron on rows that open,
     and an empty state that says what to do. Reports add visual filters: small bar charts
     whose bars set the same filters. */
  var MON = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
  var label = function (c, v) { if (Array.isArray(v)) return c.kind === 'bar' ? String(v[1] == null ? '' : v[1]) : String(v[0] == null ? '' : v[0]); return v == null ? '' : String(v); };
  UI.sortKey = function (c, v) {
    if (Array.isArray(v)) { if (c.kind === 'bar') return Number(v[0]) || 0; v = v[0]; }
    if (v == null) return null; if (typeof v === 'number') return v;
    var s = String(v).trim(); if (!s || s === '—' || s === '-') return null;
    if (/^today\b/i.test(s)) return 0;
    var d = s.match(/^(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)(?: (\d{4}))?/);
    if (d) return Date.UTC(Number(d[3] || 2026), MON[d[2]], Number(d[1])) / 864e5;
    var m = s.match(/^([+−-])?\s?₹?\s?(\d[\d,]*(?:\.\d+)?)\s?(Cr|L|K)?(?![\w/])/);
    if (m) { var n = parseFloat(m[2].replace(/,/g, '')) * (m[3] === 'Cr' ? 1e7 : m[3] === 'L' ? 1e5 : m[3] === 'K' ? 1e3 : 1); return m[1] === '−' || m[1] === '-' ? -n : n; }
    return s.toLowerCase();
  };
  var cmp = function (a, b) { if (a === b) return 0; if (a == null) return 1; if (b == null) return -1; if (typeof a === typeof b) return a < b ? -1 : 1; return typeof a === 'number' ? -1 : 1; };
  var isNumish = function (s) { return /^([+−-])?\s?₹?\s?\d/.test(s) || /^\d{1,2} [A-Z][a-z]{2}/.test(s) || s === '—'; };
  UI.Menu = function (p) {
    return html`<span style=${{ position: 'relative', display: 'inline-flex' }}>
      <${UI.Btn} kind=${'sm ' + (p.on ? 'on' : '')} icon=${p.icon} title=${p.title} onClick=${p.toggle}>${p.label}</${UI.Btn}>
      ${p.open ? html`<${R.Fragment}><div style=${{ position: 'fixed', inset: 0, zIndex: 55 }} onClick=${p.toggle}></div><div className="menu" style=${{ minWidth: '230px' }}>${p.children}</div></${R.Fragment}>` : null}
    </span>`;
  };
  UI.Table = function (p) {
    var all = p.rows || [];
    var ini = p.init || {};
    var qS = R.useState(ini.q || ''), fS = R.useState(ini.flt || {}), sS = R.useState(ini.sort || null), hS = R.useState(ini.hidden || []), mS = R.useState(''), cS = R.useState(''), gS = R.useState(ini.group || ''), moreS = R.useState(false);
    var q = qS[0], flt = fS[0], sort = sS[0], hidden = hS[0], menu = mS[0], group = gS[0];
    R.useEffect(function () { if (p.onState) p.onState({ q: q, flt: flt, sort: sort, hidden: hidden, group: group }); }, [q, JSON.stringify(flt), JSON.stringify(sort), hidden.join('|'), group]);
    var tools = p.tools != null ? p.tools : all.length > 5;
    var cols = p.cols.filter(function (c) { return hidden.indexOf(c.k) < 0; });
    var dataCols = p.cols.filter(function (c) { return !c.render && c.label; });
    // filter fields: status tags and short repeated values (project, site, supplier...), as SAP's filter bar
    var distinct = function (c) { var vals = {}; all.forEach(function (r) { var v = label(c, r[c.k]); if (v) vals[v] = 1; }); return Object.keys(vals).length; };
    var fcols = !tools ? [] : (p.filters ? p.filters.map(function (k) { return p.cols.filter(function (c) { return c.k === k; })[0]; }).filter(function (c) { return c && distinct(c) >= 2; }) : dataCols.filter(function (c) {
      if (c.kind === 'bar' || c.kind === 'code' || c.filter === false) return false;
      var vals = {}, n = 0; all.forEach(function (r) { var v = label(c, r[c.k]); if (v && !vals[v]) { vals[v] = 1; n++; } });
      var ks = Object.keys(vals); if (n < 2 || n > 8 || n >= all.length) return false;
      return c.kind === 'tag' || ks.every(function (v) { return !isNumish(v) && v.length < 36; });
    }).slice(0, 3));
    var hay = function (r) { var h = r._hay; if (h == null) { h = dataCols.map(function (c) { return label(c, r[c.k]) + ' ' + (c.sub && r[c.sub] ? r[c.sub] : ''); }).join(' ').toLowerCase(); r._hay = h; } return h; };
    var pass = function (r, skip) {
      if (p.pick && hay(r).indexOf(String(p.pick).toLowerCase()) < 0) return false;
      if (q && hay(r).indexOf(q.toLowerCase()) < 0) return false;
      for (var k in flt) { if (k === skip || !flt[k]) continue; var c = p.cols.filter(function (x) { return x.k === k; })[0]; if (c && label(c, r[k]) !== flt[k]) return false; }
      return true;
    };
    var rows = all.filter(function (r) { return pass(r); });
    if (sort) { var sc = p.cols.filter(function (c) { return c.k === sort.k; })[0]; if (sc) rows = rows.slice().sort(function (a, b) { var x = a['_s_' + sc.k] != null ? a['_s_' + sc.k] : UI.sortKey(sc, a[sc.k]), y = b['_s_' + sc.k] != null ? b['_s_' + sc.k] : UI.sortKey(sc, b[sc.k]); return cmp(x, y) * (sort.dir === 'desc' ? -1 : 1); }); }
    var nf = Object.keys(flt).filter(function (k) { return flt[k]; }).length + (q ? 1 : 0);
    var GROW = 20, cut = tools && !group && !moreS[0] && rows.length > GROW + 5, shownRows = cut ? rows.slice(0, GROW) : rows;
    var canSort = p.sort !== false && all.length > 1;
    var sortBy = function (k) { sS[1](sort && sort.k === k ? (sort.dir === 'asc' ? { k: k, dir: 'desc' } : null) : { k: k, dir: 'asc' }); };
    var setF = function (k, v) { var n = Object.assign({}, flt); n[k] = v; fS[1](n); };
    var clear = function () { qS[1](''); fS[1]({}); };
    var nav = function (r) { return p.onRow ? function () { p.onRow(r); } : r._go && p.nav ? function () { p.nav(r._go[0], r._go[1]); } : null; };
    var anyGo = rows.some(function (r) { return !!nav(r); });
    var csv = function () {
      var cell = function (s) { return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
      var cs = cols.filter(function (c) { return !c.render && c.label; });
      return [cs.map(function (c) { return cell(c.label); }).join(',')].concat(rows.map(function (r) { return cs.map(function (c) { return cell(label(c, r[c.k])); }).join(','); })).join('\n');
    };
    var copy = function () { var t = csv(); UI.copyText(t, function (ok) { cS[1](ok ? 'Copied ' + rows.length + ' rows — paste into a spreadsheet' : 'blocked'); if (ok) setTimeout(function () { cS[1](''); }, 3500); }); mS[1](''); };
    var toggle = function (m) { return function () { mS[1](menu === m ? '' : m); }; };

    // grouping: any short, repeated text column; totals only where adding up makes sense
    var gcols = !tools ? [] : dataCols.filter(function (c) { if (c.kind === 'bar' || c.al === 'r') return false; var n = distinct(c); return n >= 2 && n < all.length; });
    var total = function (c, rs) {
      if (c.al !== 'r' || c.render || /rate|paid|price|share|%/i.test(c.label)) return '';
      var vs = rs.map(function (r) { return label(c, r[c.k]); }).filter(function (v) { return v && v !== '—'; }); if (!vs.length) return '';
      if (vs.every(function (v) { return /^[−-]?₹/.test(v); })) return ERP.money(vs.reduce(function (a, v) { return a + (Number(UI.sortKey(c, v)) || 0); }, 0));
      var units = {}; var ok = vs.every(function (v) { var m = v.match(/^[+−-]?\s?(\d[\d,]*(?:\.\d+)?)\s?([a-z]*)$/i); if (!m) return false; units[m[2]] = 1; return true; });
      var uk = Object.keys(units); if (!ok || uk.length !== 1 || /^(day|days|%)$/.test(uk[0])) return '';
      var n = vs.reduce(function (a, v) { return a + (Number(UI.sortKey(c, v)) || 0); }, 0);
      return (Math.round(n * 1000) / 1000).toLocaleString('en-IN') + (uk[0] ? ' ' + uk[0] : '');
    };
    // visual filters: one small bar chart per filter field, bars set the filter
    var vcols = p.visual && tools ? fcols.slice(0, 3) : [];
    var visual = vcols.length ? html`<div className="vf">${vcols.map(function (c) {
      var counts = {}; all.filter(function (r) { return pass(r, c.k); }).forEach(function (r) { var v = label(c, r[c.k]) || '—'; counts[v] = (counts[v] || 0) + 1; });
      var ks = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; }).slice(0, 6), max = Math.max.apply(null, ks.map(function (k) { return counts[k]; }).concat([1]));
      return html`<div key=${c.k} className="vf-c"><span className="lbl">${'By ' + c.label.toLowerCase()}</span>
        ${ks.map(function (k) { var on = flt[c.k] === k, dim = flt[c.k] && !on; return html`<button key=${k} type="button" className=${'vf-b ' + (on ? 'on ' : '') + (dim ? 'dim' : '')} aria-pressed=${on ? 'true' : 'false'} title=${on ? 'Click again to show all' : 'Show only ' + k} onClick=${function () { setF(c.k, on ? '' : k); }}>
          <span className="vf-l">${k}</span><span className="vf-t"><i style=${{ width: (counts[k] / max * 100) + '%' }}></i></span><span className="vf-n">${counts[k]}</span></button>`; })}
      </div>`; })}</div>` : null;

    var bar = tools ? html`<div className="tb">
      <label className="tb-s"><${UI.Icon} name="search" size=${15} /><input type="search" value=${q} placeholder=${'Search ' + all.length + ' rows'} aria-label="Search this table" onChange=${function (e) { qS[1](e.target.value); }} /></label>
      ${fcols.map(function (c) { var vals = {}; all.forEach(function (r) { var v = label(c, r[c.k]); if (v) vals[v] = 1; }); return html`<select key=${c.k} className=${'inp tb-f ' + (flt[c.k] ? 'set' : '')} aria-label=${'Filter by ' + c.label} value=${flt[c.k] || ''} onChange=${function (e) { setF(c.k, e.target.value); }}><option value="">${c.label + ': all'}</option>${Object.keys(vals).sort().map(function (v) { return html`<option key=${v} value=${v}>${v}</option>`; })}</select>`; })}
      ${p.pick ? html`<button type="button" className="btn sm on" title="Set by the chart. Click to show all." onClick=${function () { if (p.onPick) p.onPick(null); }}>${'Chart: ' + p.pick + ' ✕'}</button>` : null}
      ${nf ? html`<button type="button" className="btn link" onClick=${clear}>${'Clear ' + (nf === 1 ? 'filter' : nf + ' filters')}</button>` : null}
      <span className="sp"></span>
      <span className="tb-n">${rows.length === all.length ? all.length + (all.length === 1 ? ' row' : ' rows') : rows.length + ' of ' + all.length}</span>
      ${canSort ? html`<${UI.Menu} icon="sort" title="Sort" label=${sort ? (p.cols.filter(function (c) { return c.k === sort.k; })[0] || {}).label + (sort.dir === 'asc' ? ' ↑' : ' ↓') : 'Sort'} on=${!!sort} open=${menu === 'sort'} toggle=${toggle('sort')}>
        <div className="who"><b>Sort by</b>Or click a column heading</div>
        ${dataCols.filter(function (c) { return c.kind !== 'code' || true; }).map(function (c) { return html`<div key=${c.k} className="gap" style=${{ padding: '2px 4px', flexWrap: 'nowrap' }}><span style=${{ flex: 1, fontSize: '13.5px' }}>${c.label}</span><button type="button" className=${'btn sm ' + (sort && sort.k === c.k && sort.dir === 'asc' ? 'on' : '')} style=${{ minHeight: '30px', padding: '3px 9px' }} onClick=${function () { sS[1]({ k: c.k, dir: 'asc' }); mS[1](''); }}>↑ ${c.al === 'r' ? 'Low' : 'A'}</button><button type="button" className=${'btn sm ' + (sort && sort.k === c.k && sort.dir === 'desc' ? 'on' : '')} style=${{ minHeight: '30px', padding: '3px 9px' }} onClick=${function () { sS[1]({ k: c.k, dir: 'desc' }); mS[1](''); }}>↓ ${c.al === 'r' ? 'High' : 'Z'}</button></div>`; })}
        ${sort ? html`<button type="button" onClick=${function () { sS[1](null); mS[1](''); }}>Back to the standard order</button>` : null}
      </${UI.Menu}>` : null}
      ${p.group !== false && gcols.length ? html`<${UI.Menu} icon="list" title="Group rows" label=${group ? 'By ' + (p.cols.filter(function (c) { return c.k === group; })[0] || {}).label : 'Group'} on=${!!group} open=${menu === 'grp'} toggle=${toggle('grp')}>
        <div className="who"><b>Group rows by</b>Each group shows its count and totals</div>
        ${gcols.map(function (c) { return html`<button key=${c.k} type="button" style=${group === c.k ? { fontWeight: 700, color: 'var(--brand-ink)' } : null} onClick=${function () { gS[1](c.k); mS[1](''); }}>${c.label}</button>`; })}
        ${group ? html`<button type="button" onClick=${function () { gS[1](''); mS[1](''); }}>No grouping</button>` : null}
      </${UI.Menu}>` : null}
      <${UI.Menu} icon="cols" title="Columns" label="Columns" on=${hidden.length > 0} open=${menu === 'cols'} toggle=${toggle('cols')}>
        <div className="who"><b>Show columns</b>${hidden.length ? hidden.length + ' hidden' : 'All shown'}</div>
        ${p.cols.filter(function (c) { return c.label; }).map(function (c) { var on = hidden.indexOf(c.k) < 0; return html`<label key=${c.k} className="gap" style=${{ padding: '6px 8px', cursor: 'pointer', flexWrap: 'nowrap' }}><input type="checkbox" checked=${on} disabled=${on && cols.length <= 1} onChange=${function () { hS[1](on ? hidden.concat([c.k]) : hidden.filter(function (x) { return x !== c.k; })); }} style=${{ width: '18px', height: '18px', accentColor: 'var(--brand)' }} /><span style=${{ fontSize: '13.5px' }}>${c.label}</span></label>`; })}
      </${UI.Menu}>
      <${UI.Btn} kind="sm" icon="copy" title="Copy the rows you see, as CSV" onClick=${copy}>Copy</${UI.Btn}>
    </div>` : null;

    var body = html`<div className=${'tw' + (p.maxh ? ' vs' : '')} style=${p.maxh ? { maxHeight: p.maxh + 'px' } : null}><table className="t" style=${p.minw ? { minWidth: p.minw + 'px' } : null}>
      <thead><tr>${cols.map(function (c, i) {
        var sortable = canSort && !c.render && c.label, on = sort && sort.k === c.k;
        return html`<th key=${i} className=${c.al === 'r' ? 'r' : ''} aria-sort=${on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>${sortable ? html`<button type="button" className=${'th-b ' + (on ? 'on' : '')} onClick=${function () { sortBy(c.k); }} title="Sort">${c.label}<span className="th-i">${on ? (sort.dir === 'asc' ? '▲' : '▼') : '↕'}</span></button>` : c.label}</th>`;
      })}${anyGo ? html`<th className="chev-h" aria-label="Opens"></th>` : null}</tr></thead>
      <tbody>${rows.length ? (group ? (function () {
        var gc = p.cols.filter(function (c) { return c.k === group; })[0], order = [], by = {};
        rows.forEach(function (r) { var k = label(gc, r[group]) || '—'; if (!by[k]) { by[k] = []; order.push(k); } by[k].push(r); });
        if (!sort) order.sort();
        var out = [];
        order.forEach(function (k) {
          out.push(html`<tr key=${'g:' + k} className="grp">${cols.map(function (c, j) { return html`<td key=${j} className=${c.al === 'r' ? 'r' : ''} data-l=${c.label}>${j === 0 ? html`<span><b>${k}</b><small>${by[k].length + (by[k].length === 1 ? ' row' : ' rows')}</small></span>` : total(c, by[k])}</td>`; })}${anyGo ? html`<td className="chev"></td>` : null}</tr>`);
          by[k].forEach(function (r, i) { var go = nav(r); out.push(html`<tr key=${(r._key || i) + ':' + k} className=${go ? 'go' : ''} onClick=${go} tabIndex=${go ? 0 : undefined} onKeyDown=${go ? function (e) { if (e.key === 'Enter') go(); } : undefined}>${cols.map(function (c, j) { return html`<td key=${j} className=${c.al === 'r' ? 'r' : ''} data-l=${c.label}>${UI.cell(c, r)}</td>`; })}${anyGo ? html`<td className="chev">${go ? '›' : ''}</td>` : null}</tr>`); });
        });
        out.push(html`<tr key="g:total" className="grp tot">${cols.map(function (c, j) { return html`<td key=${j} className=${c.al === 'r' ? 'r' : ''} data-l=${c.label}>${j === 0 ? html`<b>Total</b>` : total(c, rows)}</td>`; })}${anyGo ? html`<td className="chev"></td>` : null}</tr>`);
        return out;
      })() : shownRows.map(function (r, i) {
        var go = nav(r);
        return html`<tr key=${r._key || i} className=${go ? 'go' : ''} onClick=${go} tabIndex=${go ? 0 : undefined} onKeyDown=${go ? function (e) { if (e.key === 'Enter') go(); } : undefined}>${cols.map(function (c, j) { return html`<td key=${j} className=${c.al === 'r' ? 'r' : ''} data-l=${c.label}>${UI.cell(c, r)}</td>`; })}${anyGo ? html`<td className="chev">${go ? '›' : ''}</td>` : null}</tr>`;
      })) : html`<tr><td colSpan=${cols.length + (anyGo ? 1 : 0)} className="t-empty">${all.length && nf ? html`<span>No rows match. <button type="button" className="btn link" onClick=${clear}>Clear the search and filters</button></span>` : p.empty || 'Nothing here.'}</td></tr>`}</tbody>
    </table>${cut ? html`<div className="grow"><${UI.Btn} kind="sm" onClick=${function () { moreS[1](true); }}>${'Show all ' + rows.length + ' rows'}</${UI.Btn}><span className="muted">${'Showing the first ' + GROW}</span></div>` : null}</div>`;
    return html`<div className="st">${visual}${bar}${cS[0] === 'blocked' ? html`<div style=${{ padding: '8px 20px' }}><${UI.Banner} tone="warn" act=${html`<${UI.Btn} kind="sm" onClick=${function () { cS[1](''); }}>Close</${UI.Btn}>`}>Copying is blocked here. Select the text below and copy it.</${UI.Banner}><textarea className="inp" readOnly=${true} rows="5" value=${csv()} onFocus=${function (e) { e.target.select(); }} aria-label="Rows as CSV"></textarea></div>` : cS[0] ? html`<div className="tb-ok">${cS[0]}</div>` : null}${body}</div>`;
  };
  UI.Stack = function (p) { return html`<span className="stack">${p.segs.map(function (s, i) { return html`<i key=${i} className=${s.cls} style=${{ width: clamp(s.w) + '%' }} title=${s.tip}></i>`; })}</span>`; };
  UI.Bars = function (p) {
    return html`<div>${p.legend ? html`<div style=${{ padding: '0 20px 10px' }}><${UI.Legend} items=${p.legend} /></div>` : null}${p.rows.map(function (r, i) {
      var inner = [html`<span key="a"><b>${r.label}</b>${r.sub ? html`<small>${r.sub}</small>` : null}</span>`, html`<${UI.Stack} key="b" segs=${r.segs} />`, html`<span key="c" className="r"><span className=${toneCls[r.vcls] || ''}>${r.value}</span>${r.vsub ? html`<small>${r.vsub}</small>` : null}</span>`];
      return r.go ? html`<button key=${i} type="button" className="brow" onClick=${r.go}>${inner}</button>` : html`<div key=${i} className="brow">${inner}</div>`;
    })}</div>`;
  };

  var nice = function (m) { if (m <= 0) return 1; var e = Math.pow(10, Math.floor(Math.log10(m))), f = m / e; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * e; };
  var fmtV = function (v) { return Math.abs(v) >= 100 ? Math.round(v).toLocaleString('en-IN') : (Math.round(v * 10) / 10).toLocaleString('en-IN'); };
  UI.Chart = function (p) {
    var groups = p.groups || [], series = p.series || [''], cls = p.cls || ['s1', 's2', 's3', 's4'], fills = cls.map(function (c) { return 'var(--c' + c.slice(1) + ')'; });
    var maxV = p.max || nice(Math.max.apply(null, [0].concat(groups.map(function (g) { return Math.max.apply(null, g.values); }))));
    if (!groups.length) return html`<${UI.Empty} title="Nothing to chart yet" />`;
    if (p.horizontal) {
      groups = groups.slice().sort(function (a, b) { return (b.values[0] || 0) - (a.values[0] || 0); });
      return html`<div className="hc" role=${p.onPick ? undefined : 'img'} aria-label=${p.onPick ? undefined : p.title + ', ' + groups.map(function (g) { return g.label + ' ' + fmtV(g.values[0]); }).join(', ')}>${groups.map(function (g, i) {
        var v = g.values[0] || 0, on = p.picked === g.label, dim = p.picked && !on, inner = [html`<span key="l" className="hc-l" title=${g.label + (g.sub ? ' · ' + g.sub : '')}>${g.label}${g.sub ? html`<small>${g.sub}</small>` : null}</span>`, html`<span key="t" className="hc-t"><i style=${{ width: Math.max(1, v / maxV * 100) + '%' }}></i></span>`, html`<span key="n" className="hc-n">${fmtV(v)}</span>`];
        return p.onPick ? html`<button key=${i} type="button" className=${'hc-r ' + (on ? 'on ' : '') + (dim ? 'dim' : '')} aria-pressed=${on ? 'true' : 'false'} title=${on ? 'Click again to show all' : 'Show only ' + g.label} onClick=${function () { p.onPick(on ? null : g.label); }}>${inner}</button>` : html`<div key=${i} className="hc-r">${inner}</div>`;
      })}${p.unit ? html`<small className="muted">${p.unit}</small>` : null}</div>`;
    }
    var ns = series.length, showV = ns <= 4 && groups.length <= 8;
    return html`<div className="vc" role="img" aria-label=${p.title + ': ' + groups.map(function (g) { return g.label + ' ' + g.values.map(fmtV).join(' / '); }).join('; ')}>
      <div className="vc-plot">${groups.map(function (g, i) {
        return html`<div key=${i} className="vc-g"><div className="vc-bars">${g.values.map(function (v, j) { return html`<span key=${j} className="vc-b" style=${{ height: Math.max(v > 0 ? 1.5 : 0, v / maxV * 100) + '%', background: fills[j] }} title=${series[j] + ': ' + fmtV(v)}>${showV && v > 0 ? html`<em>${fmtV(v)}</em>` : null}</span>`; })}</div><span className="vc-l">${g.label}</span></div>`;
      })}</div>
      <div className="vc-f">${ns > 1 ? html`<${UI.Legend} items=${series.map(function (s, i) { return [cls[i], s]; })} />` : html`<span></span>`}<small className="muted">${(p.unit ? p.unit + ' · ' : '') + 'top of scale ' + fmtV(maxV)}</small></div>
    </div>`;
  };
  UI.Spine = function (p) {
    var top = Math.max(1, p.steps[0] ? p.steps[0].v : 1), fmt = p.fmt || function (v) { return String(Math.round(v)); };
    return html`<div className="spine">${p.steps.map(function (s, i) {
      var pct = Math.round(s.v / top * 100), drop = i ? p.steps[i - 1].v - s.v : 0;
      var inner = [html`<span key="b" className="sp-bar"><i style=${{ '--p': Math.max(2, Math.min(100, pct)) + '%', background: i === p.steps.length - 1 ? 'var(--c3)' : 'var(--c1)' }}></i></span>`, html`<b key="n" className="sp-n">${s.name}</b>`, html`<small key="s" className="muted">${s.sub || ''}</small>`, html`<span key="v" className="sp-v">${fmt(s.v)}</span>`, html`<small key="p" className="sp-p">${i ? pct + '% of indented' + (drop > 0 ? ' · ' + fmt(drop) + ' less than before' : '') : 'where it starts'}</small>`];
      return s.go ? html`<button key=${s.k || i} type="button" className="sp-s" onClick=${s.go}>${inner}</button>` : html`<div key=${s.k || i} className="sp-s">${inner}</div>`;
    })}</div>`;
  };

  UI.Sheet = function (p) {
    R.useEffect(function () { var k = function (e) { if (e.key === 'Escape') p.onClose(); }; document.addEventListener('keydown', k); return function () { document.removeEventListener('keydown', k); }; }, []);
    return html`<div className="scrim" onClick=${function (e) { if (e.target === e.currentTarget) p.onClose(); }}><div className=${'sheet' + (p.wide ? ' wide' : '')} role="dialog" aria-modal="true" aria-label=${p.title}>
      <header className="sh-h"><div>${p.pre || null}<h2>${p.title}</h2>${p.sub ? html`<p>${p.sub}</p>` : null}</div><${UI.Btn} kind="sm" onClick=${p.onClose}>Close</${UI.Btn}></header>
      <div className="sh-b">${p.children}</div>
      ${p.foot ? html`<footer className="sh-f">${p.foot}</footer>` : null}
    </div></div>`;
  };
  UI.Modal = function (p) {
    R.useEffect(function () { var k = function (e) { if (e.key === 'Escape') p.onClose(); }; document.addEventListener('keydown', k); return function () { document.removeEventListener('keydown', k); }; }, []);
    return html`<div className="scrim center" onClick=${function (e) { if (e.target === e.currentTarget) p.onClose(); }}><div className=${'modal ' + (p.wide ? 'wide ' : '') + (p.full ? 'full' : '')} role="dialog" aria-modal="true" aria-label=${p.title}>
      <header className="sh-h"><div><h2>${p.title}</h2>${p.sub ? html`<p>${p.sub}</p>` : null}</div><${UI.Btn} kind="sm" onClick=${p.onClose}>Close</${UI.Btn}></header>
      <div className="sh-b">${p.children}</div>
      ${p.foot ? html`<footer className="sh-f">${p.foot}</footer>` : null}
    </div></div>`;
  };
  var fid = 0;
  UI.Field = function (p) { var id = R.useMemo(function () { return 'f' + (++fid); }, []); return html`<label className="field" htmlFor=${p.id || id}><span>${p.label}</span>${R.cloneElement(p.children, { id: p.id || id })}${p.hint ? html`<small>${p.hint}</small>` : null}</label>`; };
  UI.Inp = function (p) { return html`<input id=${p.id} className=${'inp ' + (p.num ? 'num' : '')} type=${p.type || 'text'} value=${p.value == null ? '' : p.value} placeholder=${p.placeholder} inputMode=${p.num ? 'decimal' : undefined} aria-label=${p.label} min=${p.min} max=${p.max} onChange=${function (e) { p.onChange(e.target.value); }} style=${p.w ? { width: p.w } : null} />`; };
  UI.Area = function (p) { return html`<textarea id=${p.id} className="inp" rows="3" value=${p.value || ''} aria-label=${p.label} onChange=${function (e) { p.onChange(e.target.value); }}></textarea>`; };
  UI.Sel = function (p) {
    return html`<select id=${p.id} className="inp" value=${p.value == null ? '' : p.value} aria-label=${p.label} onChange=${function (e) { p.onChange(e.target.value); }}>
      ${p.blank ? html`<option value="">${p.blank}</option>` : null}
      ${p.options.map(function (o) { return html`<option key=${o[0]} value=${o[0]}>${o[1]}</option>`; })}
    </select>`;
  };
  UI.Steps = function (p) { return html`<div className="journey">${p.steps.map(function (s, i) { return html`<div key=${i} className=${'jstep ' + (s.cls || '')}><b>${s.label}</b><small>${s.sub}</small></div>`; })}</div>`; };
  UI.ChainView = function (p) {
    var S = p.S, type = p.type, doc = p.doc, c = ERP.chainOf(type, doc);
    if (!c) return html`<p className="muted">Not sent for approval yet.</p>`;
    var steps = [];
    for (var lv = 1; lv <= c.levels; lv++) {
      var sg = c.signed.filter(function (x) { return x.lv === lv; })[0], d = ERP.deskAt(S, type, doc, lv);
      var state = sg ? 'Signed ' + ERP.d(sg.at) : c.status === 'returned' && c.level === lv ? 'Sent back' : c.status === 'pending' && c.level === lv ? 'Waiting · ' + ERP.dW(ERP.days(c.since, ERP.TODAY)) : c.status === 'approved' ? 'Signed' : 'After that';
      steps.push(html`<div className="chain" key=${lv}><span className="lvn">${lv}</span><span><b>${d.role}</b><small className="muted" style=${{ display: 'block' }}>${sg ? ERP.uname(S, sg.by) : d.who.map(function (u) { return ERP.uname(S, u); }).join(' or ') || 'Nobody active can sign'}${d.note ? ' · ' + d.note : ''}</small></span><${UI.Tag} tone=${sg ? 'done' : state === 'Sent back' ? 'stopped' : state.indexOf('Waiting') === 0 ? 'attention' : 'neutral'}>${state}</${UI.Tag}></div>`);
    }
    if (!c.levels) steps.push(html`<div className="chain" key="0"><span className="lvn">✓</span><span><b>No approval needed</b><small className="muted" style=${{ display: 'block' }}>Raised by the project manager, who approves the site’s PRNs himself</small></span><${UI.Tag} tone="done">Approved on raising</${UI.Tag}></div>`);
    return html`<div style=${{ display: 'flex', flexDirection: 'column', gap: '8px' }}>${steps}
      ${(c.events || []).length ? html`<details><summary className="muted" style=${{ cursor: 'pointer', fontSize: '13px' }}>History · ${c.events.length} ${c.events.length === 1 ? 'entry' : 'entries'}</summary><div style=${{ marginTop: '8px' }}>${c.events.map(function (e, i) { return html`<div key=${i} style=${{ fontSize: '13px', padding: '4px 0' }}>${ERP.d(e.at)} · <b>${ERP.uname(S, e.by)}</b> · ${e.act}${e.note ? ' — “' + e.note + '”' : ''}</div>`; })}</div></details>` : null}
    </div>`;
  };
  /* A PRN can carry dozens of materials, so a list of PRNs shows each one closed: one line that says what it is and
     how far it has got. Click it to open its lines. While a search is typed, the matching cards open by themselves. */
  UI.useFold = function (q) {
    var s = R.useState({}), st = s[0], searching = !!String(q || '').trim();
    R.useEffect(function () { s[1]({}); }, [String(q || '').trim()]);
    var is = function (id) { return st[id] != null ? st[id] : searching; };
    return { is: is, flip: function (id) { var n = Object.assign({}, st); n[id] = !is(id); s[1](n); },
      all: function (ids, v) { var n = {}; ids.forEach(function (id) { n[id] = v; }); s[1](n); },
      btn: function (ids) { var open = ids.length && ids.every(is); return ids.length > 1 ? html`<${UI.Btn} kind="sm" icon="list" onClick=${function () { var n = {}; ids.forEach(function (id) { n[id] = !open; }); s[1](n); }}>${open ? 'Close all' : 'Open all'}</${UI.Btn}>` : null; } };
  };
  UI.FoldHead = function (p) {
    return html`<button type="button" className="pc-tg" aria-expanded=${p.open ? 'true' : 'false'} aria-controls=${p.ctl} title=${p.open ? 'Close' : 'Open to see every line'} onClick=${p.onClick}>
      <span className="pc-chev" aria-hidden="true"><${UI.Icon} name="chevr" size=${16} /></span><b>${p.id}</b><span className="pc-site">${p.site}</span>${p.count ? html`<span className="pc-cnt">${p.count}</span>` : null}</button>`;
  };
  UI.copyText = function (text, done) {
    try { navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(false); }); } catch (e) { done(false); }
  };
})(window);
