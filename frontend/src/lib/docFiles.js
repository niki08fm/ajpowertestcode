/**
 * Documents as PDFs, ported from the prototype (screens-site.js prnPdf …)
 * so the papers are the same. Quantities only.
 */
import { PDF as P } from './pdfWriter';
import { toneOf } from './reportFiles';
import { D } from './fmt';

const num = (n) => (Math.round((Number(n) || 0) * 1000) / 1000).toLocaleString('en-IN');
const pct = (a, b) => (Number(b) ? Math.round((Number(a) / Number(b)) * 100) : 0);
const TC = (t) => (P.TONE[toneOf(t)] || P.TONE.none)[1];

/** The PRN status sheet: what was asked, what came, what is pending, on which documents. */
export function prnPdf(r, tag, late) {
  const d = P.doc();
  const top = () => P.head(d, 'PRN STATUS', r.docNo, `Printed ${D(new Date().toISOString(), true)}`);
  let y = top();
  const signed = (r.approval?.steps || []).filter((s) => s.state === 'APPROVED').map((s) => s.by).filter(Boolean);
  y = P.kv(d, y, [['Site', r.site.name], ['Against', r.boqDocNo || '-'], ['Raised by', `${r.raisedBy || '-'}, ${D(r.indentDate, true)}`],
    ['Needed by', `${D(r.neededBy, true)}${late ? ' (late)' : ''}`, late ? TC('stopped') : null], ['Status', tag[0], TC(tag[1])],
    ['Approved by', r.approval && !r.approval.levels ? 'Raised by the project manager' : signed.length ? signed.join(', ') : '-']]);
  const items = (r.flow || []).map((f, i) => ({ f, i, got: Number(f.at_site_qty) || 0, left: Math.max(0, (Number(f.indented_qty) || 0) - (Number(f.at_site_qty) || 0)) }));
  const pend = items.filter((z) => z.left > 0.0005).length;
  const asked = items.reduce((a, z) => a + (Number(z.f.indented_qty) || 0), 0);
  const gotAll = items.reduce((a, z) => a + z.got, 0);
  y = P.tiles(d, y, [{ label: 'Items asked', value: items.length || (r.lines || []).length }, { label: 'Received in full', value: items.length - pend, tone: 'good' },
    { label: 'Still pending', value: pend, tone: pend ? 'warn' : 'good' }, { label: 'Received so far', value: r.status === 'APPROVED' ? `${pct(gotAll, asked)}%` : '-', tone: pct(gotAll, asked) >= 100 ? 'good' : 'info' }]);
  const where = (z) => {
    if (r.status !== 'APPROVED') return P.chip(tag[0], toneOf(tag[1]));
    if (z.left <= 0.0005) return P.chip('Received', 'good');
    const f = z.f;
    return Number(f.in_transit_qty) > 0.0005 ? P.chip('On the road', 'info') : Number(f.at_store_qty) > 0.0005 ? P.chip('At the store', 'info')
      : Number(f.ordered_qty) > 0.0005 ? P.chip('Ordered', 'info') : Number(f.being_bought_qty) > 0.0005 ? P.chip('Being bought', 'warn') : P.chip('With Procurement', 'warn');
  };
  y = P.table(d, { y, top, title: 'Items', titleNote: 'pending first',
    cols: [{ label: 'Sl', w: 22 }, { label: 'Item code', w: 66 }, { label: 'Item', w: 150 }, { label: 'Unit', w: 30 }, { label: 'Asked', w: 44, al: 'r' }, { label: 'Received', w: 50, al: 'r' }, { label: 'Pending', w: 48, al: 'r' }, { label: 'Received', w: 50 }, { label: 'Where it is', w: 63 }],
    rows: items.slice().sort((a, b) => (b.left > 0.0005) - (a.left > 0.0005) || a.i - b.i).map((z) => [String(z.i + 1), z.f.item_code, z.f.item_name, z.f.uom, num(z.f.indented_qty), z.got ? num(z.got) : '-',
      z.left > 0.0005 ? { t: num(z.left), c: '#8a5a00', b: true } : { t: '-', c: '#1e7b3a' }, { t: '', bar: pct(z.got, z.f.indented_qty) }, where(z)]) });
  y = P.table(d, { y: y + 8, top, title: 'Deliveries', accent: '#1f4e9c',
    cols: [{ label: 'Date', w: 58 }, { label: 'Document', w: 72 }, { label: 'From', w: 110 }, { label: 'State', w: 200 }, { label: 'Received by', w: 83 }],
    rows: (r.challans || []).map((c) => { const [by] = String(c.last_ack || '').split('|'); return [D(c.dispatched_at || c.dc_date, true), c.doc_no, c.from_name, Number(c.in_transit_qty) > 0.0005 ? 'on the way' : 'received', by || 'not yet received']; }),
    empty: 'Nothing has been delivered against this PRN yet.' });
  const ev = r.events || [];
  if (ev.length) P.table(d, { y: y + 8, top, title: 'History', accent: '#6b7785', cols: [{ label: 'Date', w: 70 }, { label: 'What happened', w: 150 }, { label: 'By', w: 120 }, { label: 'Note', w: 183 }], rows: ev.map((e) => [D(e.created_at, true), e.action, e.user_name || '-', e.note || '-']) });
  d.footer(P.pageFoot(`AJ Power Solutions · ${r.docNo} · ${r.site.name} · quantities only`));
  return d.blob();
}

/* ------------------------------------------------------------ challans (design: dcSlipPdf, dcStatusPdf, grnPdf) */
const dcState = (c) => (c.state === 'ACKNOWLEDGED' ? ['Received in full', 'done'] : c.state === 'PART_ACK' ? [`Part received · ${num(c.in_transit_qty)} not yet`, 'stopped'] : ['On the road', 'info']);

/** The driver's slip: no rates; the site counts what comes off the vehicle and signs for that. */
export function dcSlipPdf(c) {
  const d = P.doc();
  const top = () => P.head(d, 'DELIVERY CHALLAN', c.doc_no, `Dispatched ${D(c.dispatched_at || c.dc_date, true)}`);
  let y = top();
  y = P.kv(d, y, [['From', c.from_name], ['To', c.to_name], ['Dispatched by', c.dispatched_by_name || c.created_by_name || '-'], ['Vehicle', c.vehicle_no || '-'], ['Driver', c.driver || '-'], ['Against', 'PRNs as listed']]);
  y = P.table(d, { y: y + 4, top, cols: [{ label: 'Sl', w: 26 }, { label: 'Item code', w: 80 }, { label: 'Item', w: 220 }, { label: 'Unit', w: 40 }, { label: 'Against PRN', w: 80 }, { label: 'Qty', w: 77, al: 'r', bold: true }],
    rows: c.lines.map((l, i) => [String(i + 1), l.item_code, l.item_name, l.uom, (l.against || '-').replace(/: [\d.]+/g, ''), num(l.sent_qty)]) });
  d.text(36, y + 4, 'No rates on a delivery challan. The site counts what comes off the vehicle and signs for that.', { size: 8, color: '#55606b' });
  P.signs(d, y + 22, ['Dispatched by', 'Driver', 'Received by (site)']);
  d.footer(P.pageFoot(`AJ Power Solutions · Delivery challan ${c.doc_no}`));
  return d.blob();
}

/** Where a challan stands: each line dispatched, received and not yet, and every acknowledgement. */
export function dcStatusPdf(c) {
  const d = P.doc(); const s = dcState(c);
  const top = () => P.head(d, 'DELIVERY CHALLAN STATUS', c.doc_no, `As on ${D(new Date().toISOString(), true)}`);
  let y = top();
  y = P.kv(d, y, [['From', c.from_name], ['To', c.to_name], ['Dispatched', `${D(c.dispatched_at || c.dc_date, true)} · ${c.dispatched_by_name || c.created_by_name || '-'}`],
    ['Status', s[0], TC(s[1])], ['Vehicle', `${c.vehicle_no || '-'}${c.driver ? ` · ${c.driver}` : ''}`], ['Against', 'PRNs as listed']]);
  const short = c.lines.filter((l) => Number(l.in_transit_qty) > 0.0005).length;
  y = P.tiles(d, y, [{ label: 'Lines on the challan', value: c.lines.length }, { label: 'Received in full', value: c.lines.length - short, tone: 'good' },
    { label: 'Not yet received', value: short, tone: short ? 'warn' : 'good' }, { label: 'Acknowledgements', value: (c.acks || []).length, tone: 'info' }]);
  y = P.table(d, { y, top, title: 'Lines', cols: [{ label: 'Item code', w: 66 }, { label: 'Item', w: 150 }, { label: 'Unit', w: 30 }, { label: 'For PRN', w: 58 }, { label: 'Dispatched', w: 52, al: 'r' }, { label: 'Received', w: 50, al: 'r' }, { label: 'Not received', w: 56, al: 'r' }, { label: 'State', w: 61 }],
    rows: c.lines.map((l) => { const left = Number(l.in_transit_qty) || 0; const got = Number(l.acked_qty) || 0;
      return [l.item_code, l.item_name, l.uom, (l.against || '-').replace(/: [\d.]+/g, ''), num(l.sent_qty), got ? num(got) : '-', left > 0.0005 ? { t: num(left), c: '#8a5a00', b: true } : '-',
        left < 0.0005 ? P.chip('Received', 'good') : got ? P.chip('Part received', 'warn') : P.chip(c.state === 'IN_TRANSIT' ? 'On the road' : 'Not received', 'info')]; }) });
  P.table(d, { y: y + 8, top, title: 'Acknowledged by the site', accent: '#1f4e9c', cols: [{ label: 'Acknowledgement', w: 80 }, { label: 'Received on', w: 66 }, { label: 'Acknowledged by', w: 90 }, { label: 'What arrived', w: 207 }, { label: 'Note', w: 80 }],
    rows: (c.acks || []).map((a, i) => [`${c.doc_no}-A${i + 1}`, D(a.ack_date, true), a.acked_by_name || '-', (a.lines || []).map((x) => `${num(x.qty)} ${x.uom} ${x.item_name}`).join(', '), a.note || '-']),
    empty: 'Nothing has been received off this challan yet.' });
  d.footer(P.pageFoot(`AJ Power Solutions · Status of ${c.doc_no} · quantities only`));
  return d.blob();
}

/** One acknowledgement off a challan, as the site signed it. */
export function dcAckPdf(c, i) {
  const a = c.acks[i]; const d = P.doc(); const no = `${c.doc_no}-A${i + 1}`;
  const top = () => P.head(d, 'CHALLAN ACKNOWLEDGEMENT', no, `Received ${D(a.ack_date, true)}`);
  let y = top();
  y = P.kv(d, y, [['Received at', c.to_name], ['From', c.from_name], ['Delivery challan', `${c.doc_no} · dispatched ${D(c.dispatched_at || c.dc_date, true)}${c.acks.length > 1 ? ` · part ${i + 1} of ${c.acks.length}` : ''}`],
    ['For PRN', [...new Set(c.lines.map((l) => (l.against || '').replace(/: [\d.]+/g, '')).filter(Boolean))].join(', ') || '-'], ['Acknowledged by', a.acked_by_name || '-'], ['Vehicle', c.vehicle_no || '-']]);
  y = P.table(d, { y: y + 4, top, title: 'Received off the challan', cols: [{ label: 'Sl', w: 24 }, { label: 'Item code', w: 74 }, { label: 'Item', w: 210 }, { label: 'Unit', w: 36 }, { label: 'On the challan', w: 92, al: 'r' }, { label: 'Received now', w: 87, al: 'r' }],
    rows: (a.lines || []).map((x, k) => [String(k + 1), x.item_code, x.item_name, x.uom, num(x.sent_qty), num(x.qty)]) });
  if (a.note) y = d.para(36, y + 4, `Remark: ${a.note}`, 523, { size: 8.5 });
  P.signs(d, y + 18, ['Received by (site)', 'Driver', 'Site engineer']);
  d.footer(P.pageFoot(`AJ Power Solutions · Challan acknowledgement ${no} · quantities only`));
  return d.blob();
}

/** A goods receipt note, as received against the order. */
export function grnPdf(g) {
  const d = P.doc();
  const top = () => P.head(d, 'GOODS RECEIPT NOTE', g.doc_no, `Received ${D(g.receipt_date, true)}`);
  let y = top();
  const prns = [...new Set((g.lines || []).map((l) => (l.against || '').replace(/: [\d.]+/g, '')).flatMap((s) => s.split(' · ')).filter(Boolean))];
  y = P.kv(d, y, [['Received at', g.site_name], ['Supplier', g.supplier_name], ['Against', `Purchase order ${g.po_no}`], ['For PRN', prns.join(', ') || '-'],
    ['Received by', g.received_by_name || '-'], ['Supplier’s paper', g.supplier_dc_no || g.note || '-']]);
  y = P.table(d, { y: y + 4, top, title: 'Received against the order', cols: [{ label: 'Sl', w: 24 }, { label: 'Item code', w: 74 }, { label: 'Item', w: 176 }, { label: 'Unit', w: 36 }, { label: 'For PRN', w: 66 }, { label: 'Ordered', w: 82, al: 'r' }, { label: 'Received now', w: 65, al: 'r' }],
    rows: (g.lines || []).map((l, i) => [String(i + 1), l.item_code, l.item_name, l.uom, (l.against || '-').replace(/: [\d.]+/g, ''), l.ordered_qty != null ? num(l.ordered_qty) : '-', num(l.qty != null ? l.qty : l.received_qty)]) });
  if (g.note) y = d.para(36, y + 4, `Remark: ${g.note}`, 523, { size: 8.5 });
  P.signs(d, y + 18, g.site_type === 'SITE' ? ['Received by (site)', 'Supplier’s representative', 'Site engineer'] : ['Received by (store keeper)', 'Supplier’s representative', 'Store in-charge']);
  d.footer(P.pageFoot(`AJ Power Solutions · Goods receipt note ${g.doc_no} · quantities only`));
  return d.blob();
}
