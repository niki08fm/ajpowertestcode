'use strict';
/**
 * The central store's books (design/prototype: store-reports.js).
 *
 * Stock movement for any period (opening, received, dispatched, written
 * off, found, closing) with an item ledger behind every line; the GRN
 * book; the challans the store sent, also line by line; and the damage
 * and missing reports. Worked out from the documents; quantities only.
 */
const { many } = require('../config/db');

const N = (v) => Number(v) || 0;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null);
const D = (d, year) => { const x = iso(d); if (!x) return '—'; const p = x.split('-'); return `${Number(p[2])} ${MON[Number(p[1]) - 1]}${year ? ` ${p[0]}` : ''}`; };
const num = (v) => (Math.round(N(v) * 1000) / 1000).toLocaleString('en-IN');
const pct = (a, b) => (N(b) ? Math.round((N(a) / N(b)) * 100) : 0);
const col = (k, label, o = {}) => ({ k, label, ...o });
const inRange = (d, f) => { const x = iso(d); if (!x) return false; if (f.from && x < f.from) return false; if (f.to && x > f.to) return false; return true; };
const span = (f) => (f.from || f.to ? `${f.from ? D(f.from, true) : 'the start'} to ${f.to ? D(f.to, true) : 'today'}` : 'everything on record');
const itemOk = (f, id) => !f.item || f.item === 'ALL' || Number(f.item) === Number(id);
const kindOk = (f, k) => !f.kind || f.kind === 'ALL' || f.kind === k;
const qs = (o) => Object.entries(o).filter(([, v]) => v != null && v !== '' && v !== 'ALL').map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
const rep = (id, f) => `/report-center/${id}${qs(f) ? `?${qs(f)}` : ''}`;
const STAFF = ['MGMT', 'GM', 'STORE', 'PROC'];

/** The stores in view: the one asked for, else the branch's (or every) store. */
async function storesFor(req, f) {
  const p = []; const where = [`site_type = 'STORE'`];
  if (f.storeId) { where.push('id = ?'); p.push(f.storeId); }
  else if (f.branchId) { where.push('branch_id = ?'); p.push(f.branchId); }
  const rows = await many(`SELECT id, name FROM sites WHERE ${where.join(' AND ')} ORDER BY is_central DESC, id`, p);
  return rows.length ? rows : [{ id: 0, name: '—' }];
}
const ids = (xs) => xs.map((x) => Number(x.id));

async function itemOptions(req, sites, f) {
  const st = await storesFor(req, f || req.query);
  const rows = await many(`SELECT DISTINCT it.id, it.name FROM stock_movements m JOIN items it ON it.id = m.item_id WHERE m.site_id IN (?) ORDER BY it.name`, [ids(st)]);
  return rows.map((r) => [String(r.id), r.name]);
}

/** The store's movements, oldest first, sorted into received, dispatched, written off and found. */
async function storeMoves(stores, f) {
  const rows = await many(
    `SELECT m.id, m.item_id, it.code, it.name, u.code AS uom, m.qty, m.kind, m.ref_type, m.ref_id, m.ref_no, m.moved_on, us.name AS by_name,
            CASE WHEN m.ref_type = 'DC' THEN (SELECT ts.name FROM delivery_challans dc JOIN sites ts ON ts.id = dc.to_site_id WHERE dc.id = m.ref_id)
                 WHEN m.ref_type = 'GRN' THEN (SELECT g.supplier_name FROM v_grn_status g WHERE g.grn_id = m.ref_id) END AS note
       FROM stock_movements m JOIN items it ON it.id = m.item_id JOIN uoms u ON u.id = it.uom_id LEFT JOIN users us ON us.id = m.created_by
      WHERE m.site_id IN (?) ${f.item && f.item !== 'ALL' ? 'AND m.item_id = ?' : ''} ORDER BY m.moved_on, m.id`,
    f.item && f.item !== 'ALL' ? [ids(stores), Number(f.item)] : [ids(stores)]);
  return rows.map((m) => {
    const q = N(m.qty);
    const dir = m.kind === 'ADJUST' ? (q < 0 ? 'loss' : 'found') : q > 0 ? 'in' : 'out';
    return { ...m, date: iso(m.moved_on), dir, q: Math.abs(q), sg: q >= 0 ? 1 : -1 };
  });
}
const WHAT = { in: ['Received', 'done'], out: ['Dispatched', 'info'], loss: ['Written off', 'stopped'], found: ['Found extra', 'done'] };
const goOf = (m) => (m.ref_type === 'DC' ? `/challans/${m.ref_id}` : m.ref_type === 'GRN' ? `/grns/${m.ref_id}` : m.ref_type === 'DMG' ? `/store/losses/${m.ref_id}` : null);

const lossRun = (kind) => async (req, f) => {
  const st = await storesFor(req, f);
  const rows = await many(
    `SELECT n.id, n.doc_no, n.source, n.ref_no, n.status, n.level, n.reported_on, ru.name AS by_name, cu.name AS checked_by, du.name AS decided_by,
            l.item_id, it.code, it.name, u.code AS uom, l.qty, l.note, i.doc_no AS prn,
            (SELECT COUNT(*) FROM stock_loss_photos p WHERE p.line_id = l.id) AS photos
       FROM stock_loss_lines l JOIN stock_loss_notes n ON n.id = l.note_id JOIN items it ON it.id = l.item_id JOIN uoms u ON u.id = it.uom_id
       LEFT JOIN indents i ON i.id = l.indent_id LEFT JOIN users ru ON ru.id = n.reported_by LEFT JOIN users cu ON cu.id = n.checked_by LEFT JOIN users du ON du.id = n.decided_by
      WHERE n.store_id IN (?) AND l.kind = ? ORDER BY n.reported_on DESC, n.id DESC`, [ids(st), kind]);
  const SRC = (r) => ({ AUDIT: `Stock audit ${r.ref_no || ''}`, DISPATCH: `While packing ${r.ref_no || ''}`, DIRECT: 'Reported at the store' }[r.source] || '—');
  const tag = (r) => (r.status === 'APPROVED' ? ['Approved · stock adjusted', 'done'] : r.status === 'REFUSED' ? ['Refused', 'stopped'] : r.level === 1 ? ['With Procurement to check', 'attention'] : ['With Management to approve', 'info']);
  const keyOf = (r) => (r.status === 'PENDING' ? 'wait' : r.status === 'APPROVED' ? 'approved' : 'refused');
  const out = rows.filter((r) => inRange(r.reported_on, f) && kindOk(f, keyOf(r)) && itemOk(f, r.item_id));
  const items = new Set(out.map((r) => r.item_id)); const wait = out.filter((r) => r.status === 'PENDING').length;
  return {
    plain: true,
    tiles: [{ label: kind === 'DAMAGED' ? 'Damaged lines' : 'Missing lines', value: out.length, tone: kind === 'DAMAGED' ? 'stopped' : 'attention' }, { label: 'Items', value: items.size },
      { label: 'Waiting for approval', value: wait, tone: wait ? 'attention' : '' }],
    cols: [col('date', 'Reported'), col('id', 'Note', { kind: 'code', sub: 'src' }), col('item', 'Item', { sub: 'code' }), col('qty', 'Qty', { al: 'r' }), col('prn', 'For PRN')]
      .concat(kind === 'DAMAGED' ? [col('ph', 'Photos', { al: 'r' })] : [])
      .concat([col('note', 'Note'), col('by', 'Reported by'), col('chk', 'Checked by'), col('ok', 'Approved by'), col('st', 'Status', { kind: 'tag' })]),
    rows: out.map((r, i) => ({ date: D(r.reported_on, true), _s_date: iso(r.reported_on), id: r.doc_no, src: SRC(r).trim(), item: r.name, code: r.code, qty: `${num(r.qty)} ${r.uom}`, prn: r.prn || '—',
      ph: N(r.photos) || '—', note: r.note || '—', by: r.by_name || '—', chk: r.checked_by || '—', ok: r.status === 'APPROVED' ? r.decided_by || '—' : '—', st: tag(r), _go: `/store/losses/${r.id}`, _key: `${r.id}-${i}` })),
    foot: `Reported ${span(f)}. Stock comes off only when Management has approved; until then it is under review.`,
  };
};
const STATUS = [['ALL', 'Every status'], ['wait', 'Waiting for approval'], ['approved', 'Approved'], ['refused', 'Refused']];

const STORE_REPORTS = [
  {
    id: 'storesum', area: 'Store', title: 'Store opening to closing', plain: true,
    desc: 'The store, item by item, for any period: opening, received, dispatched, written off, found and closing — with the last in and last out.',
    roles: STAFF, filters: ['dates', 'item'], options: { item: itemOptions },
    async run(req, f) {
      const st = await storesFor(req, f);
      const by = new Map(); const docs = { in: new Set(), out: new Set(), loss: new Set() };
      for (const m of await storeMoves(st, f)) {
        if (f.to && m.date > f.to) continue;
        const o = by.get(m.item_id) || { m, open: 0, in: 0, out: 0, loss: 0, found: 0, lin: '', lout: '' };
        if (f.from && m.date < f.from) o.open += m.sg * m.q; else { o[m.dir] += m.q; if (docs[m.dir]) docs[m.dir].add(`${m.ref_type}${m.ref_id}`); }
        if (m.dir === 'in') o.lin = m.date; if (m.dir === 'out') o.lout = m.date;
        by.set(m.item_id, o);
      }
      const z = (v) => (v > 0.0005 ? num(v) : '—');
      const rows = [...by.entries()].map(([it, o]) => {
        const close = o.open + o.in - o.out - o.loss + o.found;
        return { item: o.m.name, code: o.m.code, u: o.m.uom, open: z(o.open), in: z(o.in), out: z(o.out), loss: z(o.loss), lossTone: o.loss > 0.0005 ? 'bad' : '', found: z(o.found),
          close: num(close), _s_close: close, closeTone: close < 0.0005 ? 'bad' : '', lin: o.lin ? D(o.lin) : '—', _s_lin: o.lin, lout: o.lout ? D(o.lout) : '—', _s_lout: o.lout,
          _go: rep('storeledger', { item: it, from: f.from, to: f.to }), _key: it };
      }).sort((a, b) => (a.item < b.item ? -1 : 1));
      return {
        tiles: [{ label: 'Items', value: rows.length }, { label: 'GRNs in', value: docs.in.size, tone: 'done' }, { label: 'Challans out', value: docs.out.size, tone: 'info' }, { label: 'Write-offs', value: docs.loss.size, tone: docs.loss.size ? 'stopped' : '' }],
        cols: [col('item', 'Item', { sub: 'code' }), col('u', 'Unit'), col('open', 'Opening', { al: 'r' }), col('in', 'Received', { al: 'r' }), col('out', 'Dispatched', { al: 'r' }), col('loss', 'Written off', { al: 'r' }),
          col('found', 'Found', { al: 'r' }), col('close', 'Closing', { al: 'r' }), col('lin', 'Last in'), col('lout', 'Last out')],
        rows, foot: `Period: ${span(f)}. Opening + received − dispatched − written off + found = closing. Click an item for its dated history.`,
      };
    },
  },
  {
    id: 'storeledger', area: 'Store', title: 'Store item history', plain: true,
    desc: 'Every movement of an item at the store — GRN, challan, write-off — dated, with the document, who did it and the running balance.',
    roles: STAFF, filters: ['item', 'dates', 'kind'], options: { item: itemOptions },
    kinds: [['ALL', 'Every movement'], ['in', 'Received'], ['out', 'Dispatched'], ['loss', 'Written off'], ['found', 'Found extra']],
    async run(req, f) {
      const st = await storesFor(req, f);
      const one = f.item && f.item !== 'ALL';
      let bal = 0; let open = 0; let tin = 0; let tout = 0; let unit = '';
      const rows = [];
      for (const m of await storeMoves(st, f)) {
        unit = m.uom;
        if (f.to && m.date > f.to) continue;
        if (f.from && m.date < f.from) { bal += m.sg * m.q; open = bal; continue; }
        bal += m.sg * m.q;
        if (!kindOk(f, m.dir)) continue;
        if (m.sg > 0) tin += m.q; else tout += m.q;
        rows.push({ date: D(m.date, true), _s_date: m.date, doc: m.kind === 'OPENING' ? 'Opening' : m.ref_no || '—', item: m.name, w: WHAT[m.dir], note: m.note || '—',
          in: m.sg > 0 ? num(m.q) : '', inTone: m.sg > 0 ? 'good' : '', out: m.sg < 0 ? num(m.q) : '', outTone: m.dir === 'loss' ? 'bad' : '', bal: one ? num(bal) : '', by: m.by_name || '—', _go: goOf(m), _key: m.id });
      }
      const Q = (v) => `${num(v)}${unit ? ` ${unit}` : ''}`;
      return {
        tiles: one ? [{ label: 'Opening', value: Q(open) }, { label: 'In', value: Q(tin), tone: 'done' }, { label: 'Out', value: Q(tout), tone: 'info' }, { label: 'Closing', value: Q(bal) }] : [{ label: 'Movements', value: rows.length }],
        cols: [col('date', 'Date'), col('doc', 'Document', { kind: 'code' })].concat(one ? [] : [col('item', 'Item')])
          .concat([col('w', 'What', { kind: 'tag' }), col('note', 'From / to'), col('in', 'In', { al: 'r' }), col('out', 'Out', { al: 'r' })]).concat(one ? [col('bal', 'Balance', { al: 'r' })] : []).concat([col('by', 'By')]),
        rows, foot: one ? 'Oldest first; the balance runs from the opening of the period.' : 'Pick one item to see the running balance.',
      };
    },
  },
  {
    id: 'grnbook', area: 'Challans and GRNs', title: 'GRN book', plain: true,
    desc: 'Every goods receipt at the store: date, GRN, order, supplier and their challan, what came and who received it. Each GRN downloads on its own.',
    roles: ['MGMT', 'GM', 'STORE'], filters: ['dates', 'kind', 'item'], options: { item: itemOptions },
    kinds: async () => [['ALL', 'Every supplier']].concat((await many(`SELECT id, name FROM suppliers ORDER BY name`)).map((s) => [String(s.id), s.name])),
    async run(req, f) {
      const st = await storesFor(req, f);
      const grns = await many(
        `SELECT g.grn_id, g.doc_no, g.receipt_date, g.po_no, g.supplier_name, g.received_by_name, g.note, po.supplier_id, g.po_id
           FROM v_grn_status g JOIN purchase_orders po ON po.id = g.po_id WHERE g.site_id IN (?) AND g.status = 'CONFIRMED'
          ORDER BY g.receipt_date DESC, g.grn_id DESC`, [ids(st)]);
      const lines = grns.length ? await many(
        `SELECT gl.grn_id, pol.item_id, it.name, u.code AS uom, gl.qty FROM goods_receipt_lines gl JOIN purchase_order_lines pol ON pol.id = gl.po_line_id
           JOIN items it ON it.id = pol.item_id JOIN uoms u ON u.id = it.uom_id WHERE gl.grn_id IN (?)`, [grns.map((g) => g.grn_id)]) : [];
      const out = grns.map((g) => ({ ...g, lines: lines.filter((l) => l.grn_id === g.grn_id) }))
        .filter((g) => inRange(g.receipt_date, f) && (!f.kind || f.kind === 'ALL' || String(g.supplier_id) === String(f.kind)) && (!f.item || f.item === 'ALL' || g.lines.some((l) => itemOk(f, l.item_id))));
      return {
        tiles: [{ label: 'GRNs', value: out.length, tone: 'done' }, { label: 'Suppliers', value: new Set(out.map((g) => g.supplier_id)).size }, { label: 'Item lines', value: out.reduce((a, g) => a + g.lines.length, 0) }],
        cols: [col('date', 'Received on'), col('doc', 'GRN', { kind: 'code', sub: 'po' }), col('sup', 'Supplier', { sub: 'sdc' }), col('what', 'What came'), col('n', 'Lines', { al: 'r' }), col('by', 'Received by')],
        rows: out.map((g) => ({ date: D(g.receipt_date, true), _s_date: iso(g.receipt_date), doc: g.doc_no, po: `against ${g.po_no}`, sup: g.supplier_name, sdc: g.note || '',
          what: g.lines.map((l) => `${num(l.qty)} ${l.uom} ${l.name}`).join(', '), n: g.lines.length, by: g.received_by_name || '—', _go: `/grns/${g.grn_id}`, _key: g.grn_id })),
        foot: `Received ${span(f)}, newest first. Click a row for the GRN.`,
      };
    },
  },
  {
    id: 'dcbook', area: 'Challans and GRNs', title: 'Challans sent', plain: true,
    desc: 'Every delivery challan the store sent: to which site, for which PRNs, what was on it, and whether the site has acknowledged it. Each one has its slip, status report and the site’s acknowledgement slips.',
    roles: ['MGMT', 'GM', 'STORE'], filters: ['project', 'dates', 'kind'],
    kinds: [['ALL', 'Every challan'], ['transit', 'On the road'], ['part', 'Part received'], ['done', 'Received in full']],
    async run(req, f) {
      const st = await storesFor(req, { ...f, siteId: undefined });
      const dcs = await many(
        `SELECT v.dc_id, v.doc_no, v.dc_date, v.vehicle_no, v.to_site_id, v.to_name, v.state, v.sent_qty, v.acked_qty,
                (SELECT GROUP_CONCAT(DISTINCT i.doc_no ORDER BY i.doc_no SEPARATOR ', ') FROM dc_line_indents dli JOIN delivery_challan_lines dl ON dl.id = dli.dc_line_id
                   JOIN indents i ON i.id = dli.indent_id WHERE dl.dc_id = v.dc_id) AS prns,
                (SELECT GROUP_CONCAT(CONCAT(TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM FORMAT(l.sent_qty, 3))), ' ', l.uom, ' ', l.item_name) ORDER BY l.dc_line_id SEPARATOR '|')
                   FROM v_dc_line_status l WHERE l.dc_id = v.dc_id) AS what
           FROM v_dc_status v WHERE v.from_site_id IN (?) AND v.state IN ('IN_TRANSIT', 'PART_ACK', 'ACKNOWLEDGED')
          ORDER BY v.dc_date DESC, v.dc_id DESC`, [ids(st)]);
      const key = (d) => (d.state === 'ACKNOWLEDGED' ? 'done' : d.state === 'PART_ACK' ? 'part' : 'transit');
      const out = dcs.filter((d) => inRange(d.dc_date, f) && kindOk(f, key(d)) && (!f.siteId || Number(d.to_site_id) === Number(f.siteId)));
      const tag = (d) => ({ done: ['Received in full', 'done'], part: ['Part received', 'stopped'], transit: ['On the road', 'info'] }[key(d)]);
      return {
        tiles: [{ label: 'Challans', value: out.length }, { label: 'On the road', value: out.filter((d) => key(d) === 'transit').length, tone: 'info' },
          { label: 'Part received', value: out.filter((d) => key(d) === 'part').length, tone: 'stopped' }, { label: 'Received in full', value: out.filter((d) => key(d) === 'done').length, tone: 'done' }],
        cols: [col('date', 'Sent on'), col('id', 'Challan', { kind: 'code', sub: 'veh' }), col('to', 'To'), col('prn', 'For PRN'), col('what', 'What went'), col('rc', 'Received', { kind: 'bar' }), col('st', 'Status', { kind: 'tag' })],
        rows: out.map((d) => { const w = d.what ? d.what.split('|') : [];
          return { date: D(d.dc_date, true), _s_date: iso(d.dc_date), id: d.doc_no, veh: d.vehicle_no ? `vehicle ${d.vehicle_no}` : '', to: d.to_name, prn: d.prns || '—',
            what: w.slice(0, 3).join(', ') + (w.length > 3 ? ` + ${w.length - 3} more` : ''), rc: [pct(d.acked_qty, d.sent_qty), `${pct(d.acked_qty, d.sent_qty)}%`], st: tag(d), _dc: d.dc_id, _go: `/challans/${d.dc_id}`, _key: d.dc_id }; }),
        foot: `Sent ${span(f)}, newest first. Open a challan for its slip, its status report and the site’s acknowledgement slips.`,
      };
    },
  },
  {
    id: 'dcstatus', area: 'Challans and GRNs', title: 'Challan status, item by item', plain: true,
    desc: 'Every line of every challan: what was sent, what the site acknowledged, what is still not received, and when it last came in.',
    roles: ['MGMT', 'GM', 'PM', 'SITE', 'STORE'], filters: ['project', 'dates', 'kind', 'item'],
    options: { item: async () => (await many(`SELECT DISTINCT it.id, it.name FROM delivery_challan_lines l JOIN items it ON it.id = l.item_id ORDER BY it.name`)).map((r) => [String(r.id), r.name]) },
    kinds: [['ALL', 'Every line'], ['left', 'Not received yet'], ['done', 'Received in full']],
    async run(req, f, sites) {
      const store = req.user?.department === 'Store';
      const st = store ? await storesFor(req, { ...f, siteId: undefined }) : [];
      const scope = sites ? ids(sites) : [0];
      const rows0 = await many(
        `SELECT l.dc_line_id, l.dc_id, dc.doc_no, dc.dc_date, dc.status, dc.from_site_id, dc.to_site_id, fs.name AS from_name, ts.name AS to_name, fs.site_type AS from_type,
                l.item_id, l.item_code, l.item_name, l.uom, l.sent_qty, l.acked_qty, l.in_transit_qty,
                (SELECT GROUP_CONCAT(DISTINCT i.doc_no SEPARATOR ', ') FROM dc_line_indents dli JOIN indents i ON i.id = dli.indent_id WHERE dli.dc_line_id = l.dc_line_id) AS prn,
                (SELECT MAX(a.ack_date) FROM dc_acknowledgement_lines al JOIN dc_acknowledgements a ON a.id = al.ack_id WHERE al.dc_line_id = l.dc_line_id AND al.qty > 0) AS last_ack
           FROM v_dc_line_status l JOIN delivery_challans dc ON dc.id = l.dc_id JOIN sites fs ON fs.id = dc.from_site_id JOIN sites ts ON ts.id = dc.to_site_id
          WHERE dc.status IN ('DISPATCHED', 'PART_ACK', 'ACKNOWLEDGED') AND ${store ? 'dc.from_site_id IN (?)' : 'dc.to_site_id IN (?)'}
          ORDER BY dc.dc_date DESC, dc.id DESC`, [store ? ids(st) : scope]);
      const t = new Date().toISOString().slice(0, 10);
      const days = (a) => Math.round((new Date(`${t}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 864e5);
      const rows = []; const dcs = new Set(); let left = 0; let done = 0;
      for (const l of rows0) {
        if (!inRange(l.dc_date, f) || !itemOk(f, l.item_id) || (f.siteId && Number(l.to_site_id) !== Number(f.siteId))) continue;
        const lf = Math.max(0, N(l.in_transit_qty)); const got = N(l.acked_qty); const k = lf < 0.0005 ? 'done' : 'left';
        if (!kindOk(f, k)) continue;
        dcs.add(l.dc_id); if (lf > 0.0005) left += 1; else done += 1;
        const stt = lf < 0.0005 ? ['Received', 'done'] : got > 0.0005 ? ['Part received', 'stopped'] : l.status === 'DISPATCHED' ? ['On the road', days(iso(l.dc_date)) > 3 ? 'attention' : 'info'] : ['Not received', 'stopped'];
        rows.push({ date: D(l.dc_date, true), _s_date: iso(l.dc_date), id: l.doc_no, fromto: `${l.from_type === 'STORE' ? l.from_name : l.from_name} → ${l.to_name}`, prn: l.prn || '—', item: l.item_name, code: l.item_code, u: l.uom,
          sent: num(l.sent_qty), got: got > 0.0005 ? num(got) : '—', left: lf > 0.0005 ? num(lf) : '—', _s_left: lf, leftTone: lf > 0.0005 ? 'warn' : '', st: stt,
          last: l.last_ack ? D(l.last_ack) : '—', _s_last: iso(l.last_ack) || '', _go: `/challans/${l.dc_id}`, _key: l.dc_line_id });
      }
      return {
        tiles: [{ label: 'Challans', value: dcs.size }, { label: 'Lines', value: rows.length }, { label: 'Received in full', value: done, tone: 'done' }, { label: 'Not received yet', value: left, tone: left ? 'attention' : '' }],
        cols: [col('date', 'Sent on'), col('id', 'Challan', { kind: 'code', sub: 'fromto' }), col('prn', 'For PRN'), col('item', 'Item', { sub: 'code' }), col('u', 'Unit'), col('sent', 'Sent', { al: 'r' }),
          col('got', 'Acknowledged', { al: 'r' }), col('left', 'Not received', { al: 'r' }), col('st', 'Status', { kind: 'tag' }), col('last', 'Last acknowledged')],
        rows, foot: `Sent ${span(f)}, newest first. Click a line for its challan, with the slip, the status report and the acknowledgement slips.`,
      };
    },
  },
  {
    id: 'damagereg', area: 'Store', title: 'Damage report', plain: true,
    desc: 'Everything reported damaged at the store — while packing, in an audit, or on its own — with photos, who checked it and who approved it.',
    roles: STAFF, filters: ['dates', 'kind', 'item'], kinds: STATUS, options: { item: itemOptions }, run: lossRun('DAMAGED'),
  },
  {
    id: 'missingreg', area: 'Store', title: 'Missing report', plain: true,
    desc: 'Everything reported missing at the store, with where it was found short, who checked it and who approved it.',
    roles: STAFF, filters: ['dates', 'kind', 'item'], kinds: STATUS, options: { item: itemOptions }, run: lossRun('MISSING'),
  },
];

module.exports = { STORE_REPORTS };
