'use strict';
/**
 * The site and site-store reports (design/prototype: site-reports.js).
 *
 * Built the way stock software keeps its books: a stock summary for any
 * period (opening, in, out, closing), an item ledger behind every line
 * of it, a register of every receipt and of everything still coming,
 * PRN reports by document and by item, consumption, and an audit of each
 * person material was issued to. All of it is worked out from the
 * documents; quantities only, no money.
 *
 * Each report is { id, area, title, desc, roles, filters, kinds?,
 * options?, run(req, f, sites) } — the registry in reports.routes.js
 * adds the sites in view and cuts the output to the login.
 */
const { many } = require('../config/db');

const N = (v) => Number(v) || 0;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null);
const D = (d, year) => { const x = iso(d); if (!x) return '—'; const p = x.split('-'); return `${Number(p[2])} ${MON[Number(p[1]) - 1]}${year ? ` ${p[0]}` : ''}`; };
const num = (v) => (Math.round(N(v) * 1000) / 1000).toLocaleString('en-IN');
const pct = (a, b) => (N(b) ? Math.round((N(a) / N(b)) * 100) : 0);
const col = (k, label, o = {}) => ({ k, label, ...o });
const today = () => new Date().toISOString().slice(0, 10);
const ids = (sites) => (sites.length ? sites.map((s) => Number(s.id)) : [0]);
const nameOf = (sites) => { const m = new Map(sites.map((s) => [Number(s.id), s.name])); return (id) => m.get(Number(id)) || '—'; };
const inRange = (d, f) => { const x = iso(d); if (!x) return false; if (f.from && x < f.from) return false; if (f.to && x > f.to) return false; return true; };
const span = (f) => (f.from || f.to ? `${f.from ? D(f.from, true) : 'the start'} to ${f.to ? D(f.to, true) : 'today'}` : 'everything on record');
const itemOk = (f, id) => !f.item || f.item === 'ALL' || Number(f.item) === Number(id);
const kindOk = (f, k) => !f.kind || f.kind === 'ALL' || f.kind === k;
const qs = (o) => Object.entries(o).filter(([, v]) => v != null && v !== '' && v !== 'ALL').map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
const rep = (id, f) => `/report-center/${id}${qs(f) ? `?${qs(f)}` : ''}`;
const plural = (n, one, many2 = `${one}s`) => `${n} ${n === 1 ? one : many2}`;

/* ------------------------------------------------------------ shared reads */

/** The items that have moved at these sites, for the Item filter. */
async function itemOptions(req, sites) {
  const rows = await many(
    `SELECT DISTINCT it.id, it.name FROM stock_movements m JOIN items it ON it.id = m.item_id
      WHERE m.site_id IN (?) ORDER BY it.name`, [ids(sites)]);
  return rows.map((r) => [String(r.id), r.name]);
}
/** Everyone the site stores have issued to, for the Person filter. */
async function personOptions(req, sites) {
  const rows = await many(
    `SELECT DISTINCT person FROM v_consumption_event WHERE site_id IN (?) AND person IS NOT NULL ORDER BY person`, [ids(sites)]);
  return rows.map((r) => r.person);
}

/** Every stock movement at these sites, oldest first, with where it came from or went. */
async function movesAt(sites, f = {}) {
  const rows = await many(
    `SELECT m.id, m.site_id, m.item_id, it.code, it.name, u.code AS uom, m.qty, m.kind, m.ref_type, m.ref_id, m.ref_no,
            m.moved_on, us.name AS by_name,
            CASE WHEN m.ref_type = 'DC' THEN (SELECT CASE WHEN m.qty > 0 THEN fs.name ELSE ts.name END
                                               FROM delivery_challans dc JOIN sites fs ON fs.id = dc.from_site_id
                                               JOIN sites ts ON ts.id = dc.to_site_id WHERE dc.id = m.ref_id)
                 WHEN m.ref_type = 'GRN' THEN (SELECT g.supplier_name FROM v_grn_status g WHERE g.grn_id = m.ref_id)
                 WHEN m.ref_type = 'CON' THEN (SELECT COALESCE(tu.name, c.issued_to_name) FROM consumptions c
                                               LEFT JOIN users tu ON tu.id = c.issued_to_user_id WHERE c.id = m.ref_id)
                 WHEN m.ref_type = 'RET' THEN (SELECT COALESCE(bu.name, r.returned_by_name) FROM stock_returns r
                                               LEFT JOIN users bu ON bu.id = r.returned_by_user_id WHERE r.id = m.ref_id)
            END AS note
       FROM stock_movements m JOIN items it ON it.id = m.item_id JOIN uoms u ON u.id = it.uom_id
       LEFT JOIN users us ON us.id = m.created_by
      WHERE m.site_id IN (?) ${f.item && f.item !== 'ALL' ? 'AND m.item_id = ?' : ''}
      ORDER BY m.moved_on, m.id`, f.item && f.item !== 'ALL' ? [ids(sites), Number(f.item)] : [ids(sites)]);
  return rows.map((m) => {
    const q = N(m.qty);
    const dir = m.kind === 'ISSUE' ? 'issue' : m.kind === 'RETURN' ? 'return' : m.kind === 'DC_OUT' ? 'out' : q > 0 ? 'in' : 'out';
    return { ...m, date: iso(m.moved_on), dir, q: Math.abs(q), sg: q >= 0 ? 1 : -1 };
  });
}
const WHAT = { in: ['Received', 'done'], issue: ['Issued', 'info'], return: ['Taken back', 'neutral'], out: ['Sent to a site', 'attention'] };
const goOf = (m) => (m.ref_type === 'DC' ? `/challans/${m.ref_id}` : m.ref_type === 'GRN' ? `/grns/${m.ref_id}` : null);

/** PRN lines still to come, per PRN and item, with where each stands. */
async function prnLines(sites, f) {
  const rows = await many(
    `SELECT i.id, i.doc_no, i.site_id, i.status, i.indent_date, i.needed_by,
            fl.item_id, fl.item_code, fl.item_name, fl.uom, fl.indented_qty, fl.at_site_qty, fl.in_transit_qty,
            fl.at_store_qty, fl.ordered_qty, fl.received_qty, fl.pending_gm_qty,
            EXISTS (SELECT 1 FROM transfer_requests tr WHERE tr.indent_id = i.id AND tr.status IN ('SUBMITTED', 'ACCEPTED')) AS asked_site
       FROM indents i JOIN v_indent_item_flow fl ON fl.indent_id = i.id
      WHERE i.site_id IN (?) AND i.kind IN ('DEMAND', 'CONSUMABLE') AND i.status IN ('APPROVED', 'SUBMITTED')
      ORDER BY i.needed_by, i.id`, [ids(sites)]);
  return rows.filter((r) => inRange(r.indent_date, f)).map((r) => {
    const got = Math.min(N(r.at_site_qty), N(r.indented_qty));
    const left = Math.max(0, N(r.indented_qty) - got);
    const where = r.status === 'SUBMITTED' ? ['Waiting for approval', 'neutral']
      : N(r.in_transit_qty) > 0.0005 ? ['On the road', 'info']
        : N(r.at_store_qty) > 0.0005 ? ['Set aside at the store', 'info']
          : N(r.ordered_qty) - N(r.received_qty) > 0.0005 ? ['Ordered', 'info']
            : N(r.pending_gm_qty) > 0.0005 ? ['Being bought', 'attention']
              : Number(r.asked_site) ? ['Asked of another site', 'info'] : ['Waiting for Procurement', 'attention'];
    return { ...r, got, left, where, need: iso(r.needed_by), road: r.status === 'APPROVED' ? Math.min(left, N(r.in_transit_qty)) : 0 };
  });
}

/* ------------------------------------------------------------ the reports */
const SITE_REPORTS = [
  /* ------------------------------------------------------------ PRNs */
  {
    id: 'prnpending', area: 'PRNs', title: 'Pending PRNs', plain: true,
    desc: 'Everything still to come on the PRNs: overall by item, or PRN by PRN — asked, received, pending, and where it is now.',
    roles: ['MGMT', 'GM', 'PM', 'SITE', 'STORE', 'PROC'], filters: ['project', 'kind', 'dates', 'item'], options: { item: itemOptions },
    kinds: [['ALL', 'Overall pending, by item'], ['line', 'PRN by PRN']],
    async run(req, f, sites) {
      const site = nameOf(sites); const many2 = sites.length > 1; const t = today();
      const ls = (await prnLines(sites, f)).filter((x) => x.left > 0.0005 && itemOk(f, x.item_id));
      const prns = new Set(ls.map((x) => x.id)); const late = ls.filter((x) => x.need && x.need < t).length;
      const agg = new Map();
      for (const x of ls) {
        const k = `${x.site_id}|${x.item_id}`;
        const a = agg.get(k) || { p: x.site_id, it: x, q: 0, got: 0, left: 0, road: 0, prns: new Set(), need: x.need, late: 0 };
        a.q += N(x.indented_qty); a.got += x.got; a.left += x.left; a.road += x.road; a.prns.add(x.doc_no);
        if (x.need && (!a.need || x.need < a.need)) a.need = x.need; if (x.need && x.need < t) a.late += 1;
        agg.set(k, a);
      }
      const tiles = [{ label: 'PRNs with something pending', value: prns.size }, { label: 'Items pending', value: agg.size }, { label: 'PRN lines past needed-by', value: late, tone: late ? 'stopped' : '' }];
      if (!f.kind || f.kind === 'ALL') {
        tiles[1].tone = agg.size ? 'attention' : 'done';
        const rows = [...agg.entries()].map(([k, a]) => {
          const wait = Math.max(0, a.left - a.road); const list = [...a.prns];
          return { proj: site(a.p), item: a.it.item_name, code: a.it.item_code, u: a.it.uom, q: num(a.q), got: a.got ? num(a.got) : '—', left: num(a.left), leftTone: 'warn',
            road: a.road > 0.0005 ? num(a.road) : '—', wait: wait > 0.0005 ? num(wait) : '—',
            prns: `${list.length}${list.length === 1 ? ' PRN · ' : ' PRNs · '}${list.slice(0, 3).join(', ')}${list.length > 3 ? ' …' : ''}`,
            need: `${D(a.need)}${a.late ? ` · ${a.late} late` : ''}`, _s_need: a.need || '', needTone: a.late ? 'bad' : '',
            _go: rep('prnpending', { project: a.p, item: a.it.item_id, kind: 'line', from: f.from, to: f.to }), _key: k };
        }).sort((a, b) => (a._s_need < b._s_need ? -1 : 1));
        return {
          tiles,
          chart: rows.length ? { title: 'How much of each item has come', unit: '% of what was asked, received at site', horizontal: true, max: 100, series: ['Received'],
            groups: [...agg.values()].map((a) => ({ label: a.it.item_name, values: [pct(a.got, a.q)] })) } : null,
          cols: (many2 ? [col('proj', 'Site')] : []).concat([col('item', 'Item', { sub: 'code' }), col('u', 'Unit'), col('q', 'Asked', { al: 'r' }), col('got', 'Received', { al: 'r' }),
            col('left', 'Pending', { al: 'r' }), col('road', 'On the road', { al: 'r' }), col('wait', 'Not yet sent', { al: 'r' }), col('prns', 'On PRNs'), col('need', 'Earliest needed by')]),
          rows, foot: `Overall: every PRN raised ${span(f)} that is approved or waiting for approval, added up item by item. Click an item for the PRNs behind it.`,
        };
      }
      return {
        tiles,
        cols: [col('prn', 'PRN', { kind: 'code', sub: 'raised' })].concat(many2 ? [col('proj', 'Site')] : []).concat([col('item', 'Item', { sub: 'code' }), col('u', 'Unit'),
          col('asked', 'Asked', { al: 'r' }), col('got', 'Received', { al: 'r' }), col('left', 'Pending', { al: 'r' }), col('pct', 'Received', { kind: 'bar' }), col('where', 'Where it is', { kind: 'tag' }), col('need', 'Needed by')]),
        rows: ls.map((x, i) => ({ prn: x.doc_no, raised: `raised ${D(x.indent_date)}`, proj: site(x.site_id), item: x.item_name, code: x.item_code, u: x.uom,
          asked: num(x.indented_qty), got: x.got ? num(x.got) : '—', left: num(x.left), leftTone: 'warn', pct: [pct(x.got, x.indented_qty), `${pct(x.got, x.indented_qty)}%`],
          where: x.where, need: D(x.need), _s_need: x.need || '', needTone: x.need && x.need < t ? 'bad' : '', _go: `/indents/${x.id}`, _key: `${x.id}-${x.item_id}-${i}` })),
        foot: `Raised ${span(f)}. Soonest needed first. Click a row for the PRN.`,
      };
    },
  },
  {
    id: 'prnitems', area: 'PRNs', title: 'PRN summary by item', plain: true,
    desc: 'For the period you pick: how much of each item was asked for across all PRNs, how much came, and what is still pending.',
    roles: ['MGMT', 'GM', 'PM', 'SITE', 'STORE', 'PROC'], filters: ['project', 'dates'],
    async run(req, f, sites) {
      const site = nameOf(sites); const many2 = sites.length > 1;
      const by = new Map();
      for (const x of await prnLines(sites, f)) {
        const k = `${many2 ? x.site_id : ''}|${x.item_id}`;
        const o = by.get(k) || { p: x.site_id, it: x, n: new Set(), q: 0, got: 0, left: 0 };
        o.n.add(x.id); o.q += N(x.indented_qty); o.got += x.got; o.left += x.left; by.set(k, o);
      }
      const rows = [...by.entries()].map(([k, o]) => ({ proj: site(o.p), item: o.it.item_name, code: o.it.item_code, u: o.it.uom, n: o.n.size, q: num(o.q), got: num(o.got),
        left: o.left > 0.0005 ? num(o.left) : '—', leftTone: o.left > 0.0005 ? 'warn' : '', pct: [pct(o.got, o.q), `${pct(o.got, o.q)}%`], _s_pct: pct(o.got, o.q),
        _go: rep('prnpending', { project: many2 ? o.p : f.project, item: o.it.item_id, from: f.from, to: f.to }), _key: k })).sort((a, b) => a._s_pct - b._s_pct);
      return {
        tiles: [{ label: 'Items asked for', value: rows.length }, { label: 'Fully received', value: rows.filter((r) => r._s_pct >= 100).length, tone: 'done' },
          { label: 'Still pending', value: rows.filter((r) => r._s_pct < 100).length, tone: 'attention' }],
        cols: (many2 ? [col('proj', 'Site')] : []).concat([col('item', 'Item', { sub: 'code' }), col('u', 'Unit'), col('n', 'PRNs', { al: 'r' }), col('q', 'Asked', { al: 'r' }),
          col('got', 'Received', { al: 'r' }), col('left', 'Pending', { al: 'r' }), col('pct', 'Received', { kind: 'bar' })]),
        rows, foot: `PRNs raised ${span(f)}, approved or waiting for approval. Click an item for the PRNs still pending on it.`,
      };
    },
  },

  /* ------------------------------------------------------------ deliveries */
  {
    id: 'receipts', area: 'Challans and GRNs', title: 'Received at site', plain: true,
    desc: 'Everything the site received: challans from the store or another site, each with the site’s acknowledgement slip, and orders delivered straight to site, each with its GRN. Dates, PRNs and who signed.',
    roles: ['MGMT', 'GM', 'PM', 'SITE'], filters: ['project', 'dates', 'kind', 'item'], options: { item: itemOptions },
    kinds: [['ALL', 'Challans and direct POs'], ['DC', 'Delivery challans only'], ['PO', 'Direct POs only']],
    async run(req, f, sites) {
      const site = nameOf(sites); const many2 = sites.length > 1;
      const [acks, grns] = await Promise.all([
        many(`SELECT a.id, a.ack_date AS on_date, a.note, d.id AS doc_id, d.doc_no, d.vehicle_no, d.to_site_id AS site_id, fs.name AS from_name,
                     u.name AS by_name,
                     (SELECT COUNT(*) FROM dc_acknowledgements a2 WHERE a2.dc_id = a.dc_id AND a2.id <= a.id) AS n,
                     (SELECT GROUP_CONCAT(DISTINCT i.doc_no ORDER BY i.doc_no SEPARATOR ', ') FROM dc_line_indents dli
                        JOIN delivery_challan_lines dl ON dl.id = dli.dc_line_id JOIN indents i ON i.id = dli.indent_id WHERE dl.dc_id = d.id) AS prns
                FROM dc_acknowledgements a JOIN delivery_challans d ON d.id = a.dc_id JOIN sites fs ON fs.id = d.from_site_id
                LEFT JOIN users u ON u.id = a.acked_by WHERE d.to_site_id IN (?)`, [ids(sites)]),
        many(`SELECT g.grn_id AS id, g.doc_no, g.receipt_date AS on_date, g.note, g.site_id, g.supplier_name AS from_name, g.received_by_name AS by_name, g.po_no,
                     (SELECT GROUP_CONCAT(DISTINCT i.doc_no ORDER BY i.doc_no SEPARATOR ', ') FROM goods_receipt_lines gl
                        JOIN po_line_indents pli ON pli.po_line_id = gl.po_line_id JOIN indents i ON i.id = pli.indent_id WHERE gl.grn_id = g.grn_id) AS prns
                FROM v_grn_status g WHERE g.site_id IN (?)`, [ids(sites)]),
      ]);
      const [aLines, gLines] = await Promise.all([
        acks.length ? many(`SELECT al.ack_id, dl.item_id, it.name, u.code AS uom, al.qty FROM dc_acknowledgement_lines al
                              JOIN delivery_challan_lines dl ON dl.id = al.dc_line_id JOIN items it ON it.id = dl.item_id JOIN uoms u ON u.id = it.uom_id
                             WHERE al.ack_id IN (?)`, [acks.map((a) => a.id)]) : [],
        grns.length ? many(`SELECT gl.grn_id, pol.item_id, it.name, u.code AS uom, gl.qty FROM goods_receipt_lines gl
                              JOIN purchase_order_lines pol ON pol.id = gl.po_line_id JOIN items it ON it.id = pol.item_id JOIN uoms u ON u.id = it.uom_id
                             WHERE gl.grn_id IN (?)`, [grns.map((g) => g.id)]) : [],
      ]);
      const all = acks.map((a) => ({ kind: 'DC', ...a, lines: aLines.filter((l) => l.ack_id === a.id) }))
        .concat(grns.map((g) => ({ kind: 'PO', ...g, lines: gLines.filter((l) => l.grn_id === g.id) })))
        .filter((g) => inRange(g.on_date, f) && kindOk(f, g.kind) && (!f.item || f.item === 'ALL' || g.lines.some((l) => itemOk(f, l.item_id))))
        .sort((a, b) => (iso(b.on_date) < iso(a.on_date) ? -1 : iso(b.on_date) > iso(a.on_date) ? 1 : 0));
      const what = (g) => { const ls = g.lines.filter((l) => itemOk(f, l.item_id)); return ls.slice(0, 2).map((l) => `${num(l.qty)} ${l.uom} ${l.name}`).join(', ') + (ls.length > 2 ? ` + ${ls.length - 2} more` : ''); };
      const mon = new Map();
      for (const g of all) { const k = iso(g.on_date).slice(0, 7); const v = mon.get(k) || [0, 0]; v[g.kind === 'DC' ? 0 : 1] += 1; mon.set(k, v); }
      return {
        tiles: [{ label: 'Receipts', value: all.length }, { label: 'Challans acknowledged', value: all.filter((g) => g.kind === 'DC').length, tone: 'info' },
          { label: 'GRNs · straight from suppliers', value: all.filter((g) => g.kind === 'PO').length, tone: 'attention' }],
        chart: all.length ? { title: 'Receipts by month', unit: 'receipts', series: ['Delivery challans', 'Direct POs'],
          groups: [...mon.keys()].sort().map((k) => ({ label: MON[Number(k.slice(5, 7)) - 1], values: mon.get(k) })) } : null,
        cols: [col('date', 'Received on'), col('doc', 'Ack slip / GRN', { kind: 'code', sub: 'ref' }), col('type', 'Type', { kind: 'tag' })].concat(many2 ? [col('proj', 'Site')] : [])
          .concat([col('from', 'From'), col('prn', 'For PRN'), col('what', 'What came'), col('by', 'Signed by'), col('note', 'Note')]),
        rows: all.map((g) => ({ date: D(g.on_date), _s_date: iso(g.on_date), doc: g.kind === 'DC' ? `${g.doc_no}-A${g.n}` : g.doc_no,
          ref: g.kind === 'DC' ? `challan ${g.doc_no}${g.vehicle_no ? ` · ${g.vehicle_no}` : ''}` : `against ${g.po_no}`,
          type: g.kind === 'DC' ? ['Challan acknowledged', 'info'] : ['GRN · direct PO', 'attention'], proj: site(g.site_id), from: g.from_name || '—', prn: g.prns || '—',
          what: what(g), by: g.by_name || '—', note: g.note || '—', _go: g.kind === 'DC' ? `/challans/${g.doc_id}` : `/grns/${g.id}`, _key: `${g.kind}${g.id}` })),
        foot: `Received ${span(f)}. Newest first. Click a row for the challan or the order.`,
      };
    },
  },
  {
    id: 'incoming', area: 'Challans and GRNs', title: 'Still to receive', plain: true,
    desc: 'Challans dispatched to the site and direct orders not yet received in full, oldest first.',
    roles: ['MGMT', 'GM', 'PM', 'SITE', 'STORE'], filters: ['project', 'kind'],
    kinds: [['ALL', 'Challans and direct POs'], ['DC', 'Delivery challans only'], ['PO', 'Direct POs only']],
    async run(req, f, sites) {
      const site = nameOf(sites); const many2 = sites.length > 1; const t = today();
      const [dcs, pos] = await Promise.all([
        many(`SELECT v.dc_id AS id, v.doc_no, v.to_site_id AS site_id, v.from_name, COALESCE(v.dispatched_at, v.dc_date) AS on_date, v.sent_qty, v.acked_qty,
                     (SELECT GROUP_CONCAT(DISTINCT i.doc_no ORDER BY i.doc_no SEPARATOR ', ') FROM dc_line_indents dli JOIN delivery_challan_lines dl ON dl.id = dli.dc_line_id
                        JOIN indents i ON i.id = dli.indent_id WHERE dl.dc_id = v.dc_id) AS prns,
                     (SELECT GROUP_CONCAT(CONCAT(TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM FORMAT(l.in_transit_qty, 3))), ' ', l.uom, ' ', l.item_name) SEPARATOR ', ')
                        FROM v_dc_line_status l WHERE l.dc_id = v.dc_id AND l.in_transit_qty > 0.0005) AS still
                FROM v_dc_status v WHERE v.to_site_id IN (?) AND v.state IN ('IN_TRANSIT', 'PART_ACK')`, [ids(sites)]),
        many(`SELECT v.po_id AS id, v.doc_no, v.deliver_to_id AS site_id, v.supplier_name AS from_name, v.expected_date AS on_date, v.ordered_qty AS sent_qty, v.received_qty AS acked_qty,
                     (SELECT GROUP_CONCAT(DISTINCT i.doc_no ORDER BY i.doc_no SEPARATOR ', ') FROM purchase_order_indents poi JOIN indents i ON i.id = poi.indent_id WHERE poi.po_id = v.po_id) AS prns,
                     (SELECT GROUP_CONCAT(CONCAT(TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM FORMAT(l.pending_qty, 3))), ' ', l.uom, ' ', l.item_name) SEPARATOR ', ')
                        FROM v_po_line_status l WHERE l.po_id = v.po_id AND l.pending_qty > 0.0005) AS still
                FROM v_po_status v JOIN purchase_orders po ON po.id = v.po_id
               WHERE po.status = 'APPROVED' AND v.deliver_to_id IN (?) AND v.pending_qty > 0.0005`, [ids(sites)]),
      ]);
      const days = (a, b) => Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 864e5);
      const all = dcs.map((x) => ({ kind: 'DC', ...x })).concat(pos.map((x) => ({ kind: 'PO', ...x }))).filter((x) => kindOk(f, x.kind)).map((x) => {
        const d = iso(x.on_date);
        const late = !d ? 0 : x.kind === 'DC' ? Math.max(0, days(d, t) - 3) : d < t ? days(d, t) : 0;
        return { ...x, d, late };
      }).sort((a, b) => ((a.d || '9') < (b.d || '9') ? -1 : 1));
      return {
        tiles: [{ label: 'To receive', value: all.length }, { label: 'Late', value: all.filter((x) => x.late).length, tone: all.some((x) => x.late) ? 'stopped' : '' }],
        cols: [col('doc', 'Document', { kind: 'code' }), col('type', 'Type', { kind: 'tag' })].concat(many2 ? [col('proj', 'Site')] : [])
          .concat([col('from', 'From'), col('prn', 'For PRN'), col('when', 'Dispatched / expected'), col('so', 'Received so far', { kind: 'bar' }), col('what', 'Still to come')]),
        rows: all.map((x) => ({ doc: x.doc_no, type: x.kind === 'DC' ? ['Delivery challan', 'info'] : ['Direct PO', 'attention'], proj: site(x.site_id), from: x.from_name || '—', prn: x.prns || '—',
          when: `${x.kind === 'DC' ? 'Dispatched ' : 'Expected '}${D(x.d)}${x.late ? ` · ${x.late} days late` : ''}`, _s_when: x.d || '', whenTone: x.late ? 'bad' : '',
          so: [pct(x.acked_qty, x.sent_qty), `${pct(x.acked_qty, x.sent_qty)}%`], what: x.still || '—',
          _go: x.kind === 'DC' ? `/challans/${x.id}` : `/purchase-orders/${x.id}`, _key: `${x.kind}${x.id}` })),
      };
    },
  },

  /* ------------------------------------------------------------ stock */
  {
    id: 'stocksum', area: 'Stock', title: 'Stock summary', plain: true,
    desc: 'Item by item for any period: opening, received, issued, taken back, sent to other sites and closing — with the last in and last out dates.',
    roles: ['MGMT', 'GM', 'PM', 'SITE'], filters: ['project', 'dates', 'item'], options: { item: itemOptions },
    async run(req, f, sites) {
      const site = nameOf(sites); const many2 = sites.length > 1;
      const by = new Map();
      for (const m of await movesAt(sites, f)) {
        if (f.to && m.date > f.to) continue;
        const k = `${m.site_id}|${m.item_id}`;
        const o = by.get(k) || { p: m.site_id, it: m, open: 0, in: 0, issue: 0, return: 0, out: 0, lin: null, lout: null };
        if (f.from && m.date < f.from) o.open += m.sg * m.q; else o[m.dir] += m.q;
        if (m.dir === 'in') o.lin = m.date; if (m.dir === 'issue' || m.dir === 'out') o.lout = m.date;
        by.set(k, o);
      }
      const z = (v) => (v > 0.0005 ? num(v) : '—');
      const rows = [];
      for (const [k, o] of by) {
        const close = o.open + o.in - o.issue + o.return - o.out;
        if (Math.abs(close) < 0.0005 && !o.in && !o.issue && !o.return && !o.out) continue;
        rows.push({ proj: site(o.p), item: o.it.name, code: o.it.code, u: o.it.uom, open: z(o.open), in: z(o.in), iss: z(o.issue), ret: z(o.return), out: z(o.out),
          close: num(close), closeTone: close < 0.0005 ? 'bad' : '', _s_close: close, lin: o.lin ? D(o.lin) : '—', _s_lin: o.lin || '', lout: o.lout ? D(o.lout) : '—', _s_lout: o.lout || '',
          _go: rep('ledger', { project: o.p, item: o.it.item_id, from: f.from, to: f.to }), _key: k });
      }
      rows.sort((a, b) => (a.proj === b.proj ? (a.item < b.item ? -1 : 1) : a.proj < b.proj ? -1 : 1));
      return {
        tiles: [{ label: 'Items', value: rows.length }, { label: 'In stock at the end', value: rows.filter((r) => r._s_close > 0.0005).length },
          { label: 'Nothing left', value: rows.filter((r) => r._s_close <= 0.0005).length, tone: rows.some((r) => r._s_close <= 0.0005) ? 'attention' : '' }],
        cols: (many2 ? [col('proj', 'Site')] : []).concat([col('item', 'Item', { sub: 'code' }), col('u', 'Unit'), col('open', 'Opening', { al: 'r' }), col('in', 'Received', { al: 'r' }),
          col('iss', 'Issued', { al: 'r' }), col('ret', 'Taken back', { al: 'r' }), col('out', 'Sent to sites', { al: 'r' }), col('close', 'Closing', { al: 'r' }), col('lin', 'Last in'), col('lout', 'Last out')]),
        rows, foot: `Period: ${span(f)}. Opening + received − issued + taken back − sent = closing. Click an item for its dated history.`,
      };
    },
  },
  {
    id: 'ledger', area: 'Stock', title: 'Item history', plain: true,
    desc: 'The stock ledger: every movement of an item, dated, with the document, who did it and the running balance.',
    roles: ['MGMT', 'GM', 'PM', 'SITE'], filters: ['project', 'item', 'dates', 'kind'], options: { item: itemOptions },
    kinds: [['ALL', 'Every movement'], ['in', 'Received'], ['issue', 'Issued'], ['return', 'Taken back'], ['out', 'Sent to a site']],
    async run(req, f, sites) {
      const site = nameOf(sites); const many2 = sites.length > 1;
      const one = f.item && f.item !== 'ALL' && sites.length === 1;
      let bal = 0; let open = 0; let tin = 0; let tout = 0; let unit = '';
      const rows = [];
      for (const m of await movesAt(sites, f)) {
        unit = m.uom;
        if (f.to && m.date > f.to) continue;
        if (f.from && m.date < f.from) { bal += m.sg * m.q; open = bal; continue; }
        bal += m.sg * m.q;
        if (!kindOk(f, m.dir)) continue;
        if (m.sg > 0) tin += m.q; else tout += m.q;
        rows.push({ date: D(m.date, true), _s_date: m.date, doc: m.ref_no || '—', proj: site(m.site_id), item: m.name, u: m.uom, w: WHAT[m.dir], note: m.note || '—',
          in: m.sg > 0 ? num(m.q) : '', out: m.sg < 0 ? num(m.q) : '', bal: one ? num(bal) : '', by: m.by_name || '—', _go: goOf(m), _key: m.id });
      }
      const Q = (v) => `${num(v)}${unit ? ` ${unit}` : ''}`;
      return {
        tiles: one ? [{ label: 'Opening', value: Q(open) }, { label: 'In', value: Q(tin), tone: 'done' }, { label: 'Out', value: Q(tout) }, { label: 'Closing', value: Q(bal) }] : [{ label: 'Movements', value: rows.length }],
        cols: [col('date', 'Date'), col('doc', 'Document', { kind: 'code' })].concat(many2 ? [col('proj', 'Site')] : []).concat(f.item && f.item !== 'ALL' ? [] : [col('item', 'Item')])
          .concat([col('w', 'What', { kind: 'tag' }), col('note', 'From / to'), col('in', 'In', { al: 'r' }), col('out', 'Out', { al: 'r' })]).concat(one ? [col('bal', 'Balance', { al: 'r' })] : []).concat([col('by', 'By')]),
        rows, foot: one ? 'Oldest first. The balance runs from the opening of the period.' : 'Pick one item and one site to see the running balance.',
      };
    },
  },
  {
    id: 'stocknow', area: 'Stock', title: 'Current stock', plain: true,
    desc: 'What each site store holds today: in stock, on the road to it, and when each item last came in and went out.',
    roles: ['MGMT', 'GM', 'PM', 'SITE', 'STORE', 'PROC'], filters: ['project', 'item'], options: { item: itemOptions },
    async run(req, f, sites) {
      const site = nameOf(sites); const many2 = sites.length > 1;
      const rows = await many(
        `SELECT x.site_id, x.item_id, it.code, it.name, u.code AS uom, COALESCE(b.qty, 0) AS qty, COALESCE(r.road, 0) AS road,
                (SELECT MAX(m.moved_on) FROM stock_movements m WHERE m.site_id = x.site_id AND m.item_id = x.item_id AND m.qty > 0 AND m.kind IN ('GRN', 'DC_IN', 'OPENING')) AS last_in,
                (SELECT MAX(m.moved_on) FROM stock_movements m WHERE m.site_id = x.site_id AND m.item_id = x.item_id AND m.qty < 0) AS last_out
           FROM (SELECT DISTINCT site_id, item_id FROM stock_movements WHERE site_id IN (?)
                 UNION SELECT dc.to_site_id, l.item_id FROM v_dc_line_status l JOIN delivery_challans dc ON dc.id = l.dc_id
                        WHERE dc.to_site_id IN (?) AND dc.status IN ('DISPATCHED', 'PART_ACK') AND l.in_transit_qty > 0.0005) x
           JOIN items it ON it.id = x.item_id JOIN uoms u ON u.id = it.uom_id
           LEFT JOIN v_stock_balance b ON b.site_id = x.site_id AND b.item_id = x.item_id
           LEFT JOIN (SELECT dc.to_site_id AS site_id, l.item_id, SUM(l.in_transit_qty) AS road FROM v_dc_line_status l JOIN delivery_challans dc ON dc.id = l.dc_id
                       WHERE dc.status IN ('DISPATCHED', 'PART_ACK') GROUP BY dc.to_site_id, l.item_id) r ON r.site_id = x.site_id AND r.item_id = x.item_id
          ORDER BY it.name`, [ids(sites), ids(sites)]);
      const out = rows.filter((x) => itemOk(f, x.item_id) && (N(x.qty) > 0.0005 || N(x.road) > 0.0005)).map((x) => ({
        proj: site(x.site_id), item: x.name, code: x.code, u: x.uom, h: num(x.qty), _s_h: N(x.qty), road: N(x.road) > 0.0005 ? num(x.road) : '—',
        li: x.last_in ? D(x.last_in) : '—', _s_li: iso(x.last_in) || '', lo: x.last_out ? D(x.last_out) : '—', _s_lo: iso(x.last_out) || '',
        _go: rep('ledger', { project: x.site_id, item: x.item_id }), _key: `${x.site_id}-${x.item_id}` }));
      return {
        tiles: [{ label: 'Items in stock', value: out.filter((r) => r._s_h > 0.0005).length }, { label: 'Items on the road', value: out.filter((r) => r.road !== '—').length }],
        cols: (many2 ? [col('proj', 'Site')] : []).concat([col('item', 'Item', { sub: 'code' }), col('u', 'Unit'), col('h', 'In stock', { al: 'r' }), col('road', 'On the road', { al: 'r' }), col('li', 'Last in'), col('lo', 'Last out')]),
        rows: out, foot: 'As of today. Click an item for its history.',
      };
    },
  },
  {
    id: 'consumption', area: 'Stock', title: 'Consumption', plain: true,
    desc: 'For the period you pick: what was issued to the people working, what they brought back, and what was used — item by item.',
    roles: ['MGMT', 'GM', 'PM', 'SITE'], filters: ['project', 'dates', 'item'], options: { item: itemOptions },
    async run(req, f, sites) {
      const site = nameOf(sites); const many2 = sites.length > 1;
      const moves = await movesAt(sites, f);
      const by = new Map(); const all = new Map();
      const get = (m) => { const k = `${m.site_id}|${m.item_id}`; if (!by.has(k)) by.set(k, { p: m.site_id, it: m, iss: 0, ret: 0, rx: 0, slips: new Set() }); return by.get(k); };
      for (const m of moves) {
        const k = `${m.site_id}|${m.item_id}`; const a = all.get(k) || { rx: 0, iss: 0 };
        if (m.dir === 'in') a.rx += m.q; if (m.dir === 'issue') a.iss += m.q; if (m.dir === 'return') a.iss -= m.q; all.set(k, a);
        if (!inRange(m.date, f)) continue;
        if (m.dir === 'issue') { const o = get(m); o.iss += m.q; o.slips.add(`I${m.ref_id}`); }
        if (m.dir === 'return') { const o = get(m); o.ret += m.q; o.slips.add(`R${m.ref_id}`); }
        if (m.dir === 'in') get(m).rx += m.q;
      }
      const rows = [...by.entries()].map(([k, o]) => {
        const net = o.iss - o.ret; const a = all.get(k) || { rx: 0, iss: 0 };
        return { proj: site(o.p), item: o.it.name, code: o.it.code, u: o.it.uom, iss: o.iss ? num(o.iss) : '—', ret: o.ret ? num(o.ret) : '—', net: num(net), _s_net: net,
          rx: o.rx ? num(o.rx) : '—', slips: o.slips.size, use: [pct(a.iss, a.rx), `${pct(a.iss, a.rx)}% of all received`],
          _go: rep('ledger', { project: o.p, item: o.it.item_id, from: f.from, to: f.to }), _key: k };
      }).sort((a, b) => (a.proj === b.proj ? (a.item < b.item ? -1 : 1) : a.proj < b.proj ? -1 : 1));
      return {
        tiles: [{ label: 'Items used', value: rows.filter((r) => r._s_net > 0.0005).length, tone: 'info' }, { label: 'Issue and take-back slips', value: rows.reduce((t, r) => t + r.slips, 0) }],
        chart: rows.length ? { title: 'Used to date, as a share of what arrived', unit: '%', horizontal: true, max: 100, series: ['Used'],
          groups: rows.map((r) => ({ label: `${many2 ? `${r.proj} · ` : ''}${r.item}`, values: [r.use[0]] })) } : null,
        cols: (many2 ? [col('proj', 'Site')] : []).concat([col('item', 'Item', { sub: 'code' }), col('u', 'Unit'), col('rx', 'Received', { al: 'r' }), col('iss', 'Issued', { al: 'r' }),
          col('ret', 'Taken back', { al: 'r' }), col('net', 'Used', { al: 'r' }), col('use', 'Used to date', { kind: 'bar' })]),
        rows, foot: `Period: ${span(f)}. Used = issued − taken back. “Used to date” is everything issued against everything received since the site started.`,
      };
    },
  },
  {
    id: 'person', area: 'Stock', title: 'Person audit', plain: true,
    desc: 'Pick a person: everything issued to them and brought back, what they hold now, and — for any item — the date-wise slips.',
    roles: ['MGMT', 'GM', 'PM', 'SITE'], filters: ['project', 'person', 'item', 'dates'], options: { person: personOptions, item: itemOptions },
    async run(req, f, sites) {
      const site = nameOf(sites); const many2 = sites.length > 1;
      const ev = await many(
        `SELECT e.source, e.doc_id, e.doc_no, e.event_date, e.site_id, e.person, e.purpose, e.item_id, e.item_code, e.item_name, e.uom, ABS(e.qty) AS qty, u.name AS by_name
           FROM v_consumption_event e LEFT JOIN users u ON u.id = e.recorded_by
          WHERE e.site_id IN (?) AND e.person IS NOT NULL ORDER BY e.event_date, e.doc_id`, [ids(sites)]);
      const docs = new Map();
      for (const e of ev) {
        const k = `${e.source}:${e.doc_id}`;
        if (!docs.has(k)) docs.set(k, { id: e.doc_no, key: k, kind: e.source === 'ISSUE' ? 'issue' : 'return', date: iso(e.event_date), project: e.site_id, person: e.person, by: e.by_name, note: e.purpose, lines: [] });
        docs.get(k).lines.push({ item: e.item_id, code: e.item_code, name: e.item_name, uom: e.uom, qty: N(e.qty) });
      }
      const list = [...docs.values()];
      const who = f.person || '';
      if (!who) {
        const by = new Map();
        for (const d of list) {
          const o = by.get(d.person) || { iss: 0, ret: 0, hold: new Map(), items: new Set(), last: '', sites: new Set() };
          o.sites.add(d.project);
          for (const l of d.lines) { o.hold.set(l.item, (o.hold.get(l.item) || 0) + (d.kind === 'issue' ? l.qty : -l.qty)); o.items.add(l.item); }
          if (inRange(d.date, f)) { o[d.kind === 'issue' ? 'iss' : 'ret'] += 1; if (d.date > o.last) o.last = d.date; }
          by.set(d.person, o);
        }
        const rows = [...by.keys()].sort().map((w) => {
          const o = by.get(w); const held = [...o.hold.values()].filter((v) => v > 0.0005).length;
          return { w, proj: [...o.sites].map(site).join(', '), iss: o.iss, ret: o.ret || '—', items: o.items.size, held: held ? [plural(held, 'item'), 'attention'] : ['Nothing', 'neutral'],
            last: o.last ? D(o.last) : '—', _s_last: o.last, _go: rep('person', { project: f.project, person: w, from: f.from, to: f.to }), _key: w };
        });
        return {
          tiles: [{ label: 'People', value: rows.length }, { label: 'Holding material now', value: rows.filter((r) => r.held[0] !== 'Nothing').length, tone: 'attention' }],
          chart: rows.length ? { title: 'Slips by person', unit: 'slips', horizontal: true, series: ['Issued', 'Taken back'], groups: rows.map((r) => ({ label: r.w, values: [r.iss, r.ret === '—' ? 0 : r.ret] })) } : null,
          cols: [col('w', 'Person')].concat(many2 ? [col('proj', 'Site')] : []).concat([col('iss', 'Issue slips', { al: 'r' }), col('ret', 'Take-backs', { al: 'r' }),
            col('items', 'Items handled', { al: 'r' }), col('held', 'Holds now', { kind: 'tag' }), col('last', 'Last movement')]),
          rows, foot: 'Pick a person above, or click one, for what they took and brought back.',
        };
      }
      const mine = list.filter((d) => d.person === who);
      if (f.item && f.item !== 'ALL') {
        let hold = 0; let ti = 0; let tr = 0; let unit = '';
        const rows2 = [];
        for (const d of mine) {
          for (const l of d.lines) {
            if (Number(l.item) !== Number(f.item)) continue;
            unit = l.uom; hold += d.kind === 'issue' ? l.qty : -l.qty;
            if ((f.to && d.date > f.to) || (f.from && d.date < f.from)) continue;
            if (d.kind === 'issue') ti += l.qty; else tr += l.qty;
            rows2.push({ date: D(d.date, true), _s_date: d.date, id: d.id, w: d.kind === 'issue' ? ['Issued', 'info'] : ['Taken back', 'done'], proj: site(d.project),
              iss: d.kind === 'issue' ? num(l.qty) : '', ret: d.kind === 'return' ? num(l.qty) : '', hold: num(hold), by: d.by || '—', note: d.note || '—', _key: d.key });
          }
        }
        const Q = (v) => `${num(v)}${unit ? ` ${unit}` : ''}`;
        const itemName = (mine.flatMap((d) => d.lines).find((l) => Number(l.item) === Number(f.item)) || {}).name || 'this item';
        return {
          tiles: [{ label: 'Issued', value: Q(ti) }, { label: 'Taken back', value: Q(tr) }, { label: 'Holds now', value: Q(Math.max(0, hold)), tone: hold > 0.0005 ? 'attention' : '' }],
          cols: [col('date', 'Date'), col('id', 'Slip', { kind: 'code' }), col('w', 'What', { kind: 'tag' })].concat(many2 ? [col('proj', 'Site')] : [])
            .concat([col('iss', 'Issued', { al: 'r' }), col('ret', 'Taken back', { al: 'r' }), col('hold', 'Holding after', { al: 'r' }), col('by', 'Store keeper'), col('note', 'For / note')]),
          rows: rows2, foot: `${who} · ${itemName} · oldest first.`,
        };
      }
      const per = new Map(); const mon = new Map(); let nI = 0; let nR = 0;
      for (const d of mine) {
        for (const l of d.lines) {
          const o = per.get(l.item) || { l, iss: 0, ret: 0, all: 0, last: '' };
          o.all += d.kind === 'issue' ? l.qty : -l.qty;
          if (inRange(d.date, f)) { o[d.kind === 'issue' ? 'iss' : 'ret'] += l.qty; if (d.date > o.last) o.last = d.date; }
          per.set(l.item, o);
        }
        if (!inRange(d.date, f)) continue;
        if (d.kind === 'issue') nI += 1; else nR += 1;
        const mk = d.date.slice(0, 7); const v = mon.get(mk) || [0, 0]; v[d.kind === 'issue' ? 0 : 1] += 1; mon.set(mk, v);
      }
      const rows3 = [...per.entries()].map(([it, o]) => ({ item: o.l.name, code: o.l.code, u: o.l.uom, iss: o.iss ? num(o.iss) : '—', ret: o.ret ? num(o.ret) : '—',
        hold: o.all > 0.0005 ? num(o.all) : '—', holdTone: o.all > 0.0005 ? 'warn' : '', back: [pct(o.ret, o.iss), `${pct(o.ret, o.iss)}% brought back`],
        last: o.last ? D(o.last) : '—', _s_last: o.last, _go: rep('person', { project: f.project, person: who, item: it, from: f.from, to: f.to }), _key: it }));
      return {
        tiles: [{ label: 'Issue slips', value: nI }, { label: 'Take-backs', value: nR }, { label: 'Items held now', value: rows3.filter((r) => r.hold !== '—').length, tone: 'attention' }],
        chart: { title: `${who} — slips by month`, unit: 'slips', series: ['Issued', 'Taken back'], groups: [...mon.keys()].sort().map((k) => ({ label: MON[Number(k.slice(5, 7)) - 1], values: mon.get(k) })) },
        cols: [col('item', 'Item', { sub: 'code' }), col('u', 'Unit'), col('iss', 'Issued', { al: 'r' }), col('ret', 'Taken back', { al: 'r' }), col('hold', 'Holds now', { al: 'r' }),
          col('back', 'Brought back', { kind: 'bar' }), col('last', 'Last movement')],
        rows: rows3, foot: `Click an item for ${who}’s date-wise slips on it.`,
      };
    },
  },
];

module.exports = { SITE_REPORTS };
