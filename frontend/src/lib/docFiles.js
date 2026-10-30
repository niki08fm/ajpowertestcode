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
