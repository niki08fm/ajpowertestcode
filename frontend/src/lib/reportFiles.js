/**
 * A report as a file: the same columns and rows, as a PDF page or an Excel
 * sheet. Ported from the prototype (screens-common.js reportPdf/reportXlsx)
 * so the files are the same: the page head, the summary as coloured boxes,
 * the table with a navy heading row, status chips and progress bars;
 * landscape when the table is wide. The Excel sheet has a title block, a
 * frozen, filterable heading row and coloured statuses.
 */
import { PDF as P } from './pdfWriter';
import { XL } from './xlsx';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const today = () => { const d = new Date(); return `${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()}`; };
const cellText = (c, v) => (Array.isArray(v) ? String(c.kind === 'bar' ? v[1] : v[0]) : v == null ? '' : String(v));
const TONE = { done: 'good', good: 'good', ok: 'good', attention: 'warn', warn: 'warn', stopped: 'bad', bad: 'bad', info: 'info' };
export const toneOf = (t) => TONE[t] || 'none';
const subOk = (s) => s && String(s).length <= 16;

export function reportPdf(title, sub, out, filters) {
  const cols = out.cols.filter((c) => !c.render); const wide = cols.length > 6; const W = wide ? 770 : 523;
  const d = P.doc({ landscape: wide });
  const top = () => P.head(d, 'Report', title, `${sub ? `${sub}  -  ` : ''}printed ${today()}`);
  let y = top();
  if (filters && filters.length) { d.text(36, y - 4, `Showing: ${filters.join('  ·  ')}`, { size: 8, color: '#55606b', w: W }); y += 12; }
  if (out.tiles && out.tiles.length) y = P.tiles(d, y, out.tiles.map((t) => ({ label: t.label, value: t.value, tone: t.tone ? toneOf(t.tone) : null })), W);
  const weight = cols.map((c) => (c.al === 'r' ? 1 : c.kind === 'bar' ? 1.5 : c.kind === 'tag' ? 1.5 : /item|what|note|desc|from|line|where|still|prns/i.test(c.k + c.label) ? 2.4 : 1.25));
  const tw = weight.reduce((a, b) => a + b, 0);
  y = P.table(d, {
    y: y + 6, top: () => top() + 4,
    cols: cols.map((c, i) => ({ label: c.label, w: (W * weight[i]) / tw, al: c.al === 'r' ? 'r' : '' })),
    rows: out.rows.map((r) => cols.map((c) => {
      const v = r[c.k]; const tone = r[`${c.k}Tone`];
      if (c.kind === 'tag' && Array.isArray(v)) return P.chip(v[0], toneOf(v[1]));
      if (c.kind === 'bar' && Array.isArray(v)) return { t: v[1], bar: Number(v[0]) || 0 };
      let t = cellText(c, v); if (c.sub && subOk(r[c.sub])) t += `  ${r[c.sub]}`;
      return tone ? { t, c: (P.TONE[toneOf(tone)] || P.TONE.none)[1], b: true } : t;
    })),
    size: wide ? 7.8 : 8.2, empty: 'Nothing to show for these filters.',
  });
  if (out.foot) d.para(36, y + 6, out.foot.replace(/ ?Click [^.]*\./g, ''), W, { size: 8, color: '#55606b' });
  d.footer(P.pageFoot(`AJ Power Solutions · ${title} · ${out.rows.length}${out.rows.length === 1 ? ' row' : ' rows'} · quantities as recorded in the ERP`));
  return d.blob();
}

export function reportXlsx(title, out, sub, filters) {
  const cols = out.cols.filter((c) => !c.render);
  const head = [[{ v: `AJ Power Solutions — ${title}`, s: 'title' }],
    [{ v: `${sub ? `${sub} · ` : ''}printed ${today()}${filters && filters.length ? ` · ${filters.join(' · ')}` : ''}`, s: 'sub' }]];
  if (out.tiles && out.tiles.length) head.push([{ v: out.tiles.map((t) => `${t.label}: ${t.value}`).join('     '), s: 'bold' }]);
  head.push([]);
  const hr = head.length;
  const body = out.rows.map((r, ri) => {
    const z = ri % 2 ? 'zebra' : 'data';
    return cols.map((c) => {
      const v = r[c.k]; const tone = r[`${c.k}Tone`];
      if (c.kind === 'tag' && Array.isArray(v)) { const tn = toneOf(v[1]); return { v: String(v[0]), s: tn === 'none' ? z : tn }; }
      let t = cellText(c, v); if (c.sub && r[c.sub]) t += ` (${r[c.sub]})`;
      const n = Number(String(t).replace(/,/g, ''));
      let val = (c.al === 'r' || c.kind === 'bar') && t !== '' && t !== '—' && Number.isFinite(n) ? n : t;
      if (c.kind === 'bar' && /%/.test(t)) { const p = parseFloat(t); val = Number.isFinite(p) ? p / 100 : t; return { v: val, s: p >= 100 ? 'goodpct' : 'pct' }; }
      return { v: val, s: tone ? toneOf(tone) : z };
    });
  });
  let rows = head.concat([cols.map((c) => ({ v: c.label, s: 'head' }))]).concat(body);
  if (out.foot) rows = rows.concat([[], [{ v: out.foot.replace(/ ?Click [^.]*\./g, ''), s: 'sub' }]]);
  return XL.write([{
    name: title.slice(0, 30).replace(/[\\/?*[\]:]/g, ' '), headAt: hr,
    filter: body.length ? { from: hr, to: hr + body.length } : null,
    widths: cols.map((c) => (c.al === 'r' ? 13 : c.kind === 'tag' ? 22 : /item|what|note|from|still|prns/i.test(c.k + c.label) ? 40 : 18)),
    rows,
  }]);
}

export const saveFile = (name, blob) => XL.save(name, blob);

/**
 * Pending with suppliers as a file (pages/procure/Pending.jsx). Summary: the
 * items pending. Detailed: the summary, then every order in turn — its items
 * pending and the sites (PRNs) waiting on them. PDF, or Excel (a Summary
 * sheet, and for detailed a By order sheet, one row per site waiting).
 */
export function pendingFiles(d, { kind, fmt, filters }) {
  const title = `Pending with suppliers${kind === 'detailed' ? ' — detailed' : ''}`;
  const n = (v) => (Math.round((Number(v) || 0) * 1000) / 1000).toLocaleString('en-IN');
  const money = (v) => `Rs ${Math.round(Number(v) || 0).toLocaleString('en-IN')}`;
  const D = (s) => { if (!s) return '—'; const [y, m, dd] = s.split('-'); return `${Number(dd)} ${MON[Number(m) - 1]} ${y}`; };
  const sumCols = ['Item', 'Unit', 'Ordered', 'Received', 'Pending', 'Orders', 'Suppliers', 'Oldest order (days)', 'Late by (days)'].concat(d.money ? ['Value'] : []);
  const sumRows = d.items.map((x) => [`${x.name} (${x.code})`, x.uom, x.ordered, x.received, x.pending, x.orders, x.suppliers, x.oldestDays, x.lateDays || 0].concat(d.money ? [x.value] : []));
  const tiles = [{ label: 'Items pending', value: d.tiles.items }, { label: 'Orders waiting', value: d.tiles.orders }, { label: 'Suppliers', value: d.tiles.suppliers },
    { label: 'Orders late', value: d.tiles.late, tone: d.tiles.late ? 'bad' : 'good' }].concat(d.money ? [{ label: 'Pending value (before GST)', value: money(d.tiles.value) }] : []);

  if (fmt === 'pdf') {
    const doc = P.doc({ landscape: true }); const W = 770;
    const top = () => P.head(doc, 'Report', 'Pending with suppliers', `${kind === 'detailed' ? 'Detailed' : 'Summary'}  -  ${filters.length ? filters.join('  ·  ') : 'everything pending'}  -  printed ${today()}`);
    let y = top();
    y = P.tiles(doc, y, tiles.map((t) => ({ label: t.label, value: t.value, tone: t.tone || null })), W);
    const ws = [3.2, 0.8, 1, 1, 1, 0.8, 0.9, 1.1, 1].concat(d.money ? [1.2] : []); const tw = ws.reduce((a, b) => a + b, 0);
    y = P.table(doc, { y: y + 10, top: () => top() + 4, title: 'Summary · items pending', size: 7.8, empty: 'Nothing pending.',
      cols: sumCols.map((c, i) => ({ label: c, w: (W * ws[i]) / tw, al: i >= 2 ? 'r' : '' })),
      rows: sumRows.map((r) => r.map((v, i) => (i >= 2 ? (d.money && i === r.length - 1 ? money(v) : i === 8 && v ? { t: n(v), c: '#b42318', b: true } : n(v)) : v))) });
    if (kind === 'detailed') {
      const pw = [3, 1, 1, 1, 4];
      for (const o of d.orders) {
        y = P.table(doc, { y: y + 14, top: () => top() + 4, title: `${o.docNo} · ${o.supplier.name}`, size: 7.8,
          titleNote: `ordered ${D(o.date)}${o.due ? ` · due ${D(o.due)}` : ''}${o.late ? ` · ${o.late} days late` : ''} · to ${o.deliverTo}${d.money ? ` · ${money(o.value)}` : ''}`,
          accent: o.late ? '#b42318' : '#0f7b6c',
          cols: ['Item', 'Ordered', 'Received', 'Pending', 'Sites waiting (PRN · site · qty)'].map((c, i) => ({ label: c, w: (W * pw[i]) / 10, al: i && i < 4 ? 'r' : '' })),
          rows: o.items.map((x) => [`${x.name} (${x.code}, ${x.uom})`, n(x.ordered), n(x.received), { t: n(x.pending), b: true },
            x.waiting.map((w) => `${w.prnNo || 'for stock'} · ${w.site} · ${n(w.qty)}`).join('   ')]) });
      }
    }
    doc.footer(P.pageFoot(`AJ Power Solutions · ${title} · quantities as recorded in the ERP`));
    return doc.blob();
  }

  const headRows = (t) => [[{ v: `AJ Power Solutions — ${t}`, s: 'title' }], [{ v: `printed ${today()}${filters.length ? ` · ${filters.join(' · ')}` : ''}`, s: 'sub' }],
    [{ v: tiles.map((x) => `${x.label}: ${x.value}`).join('     '), s: 'bold' }], []];
  const sheet = (name, t, cols, body, widths) => {
    const h = headRows(t); const hr = h.length;
    return { name, headAt: hr, filter: body.length ? { from: hr, to: hr + body.length } : null, widths,
      rows: h.concat([cols.map((c) => ({ v: c, s: 'head' }))]).concat(body.map((r, ri) => r.map((v) => ({ v, s: ri % 2 ? 'zebra' : 'data' })))) };
  };
  const sheets = [sheet('Summary', title, sumCols, sumRows, sumCols.map((c, i) => (i ? 13 : 44)))];
  if (kind === 'detailed') {
    const cols = ['Order', 'Supplier', 'Ordered on', 'Due', 'Late by (days)', 'Delivers to', 'Item', 'Code', 'Unit', 'Ordered', 'Received', 'Pending', 'PRN', 'Site waiting', 'Waiting qty'];
    const body = [];
    for (const o of d.orders) for (const x of o.items) for (const w of (x.waiting.length ? x.waiting : [{ prnNo: '', site: o.deliverTo, qty: x.pending }])) {
      body.push([o.docNo, o.supplier.name, D(o.date), D(o.due), o.late || 0, o.deliverTo, x.name, x.code, x.uom, x.ordered, x.received, x.pending, w.prnNo || 'for stock', w.site, w.qty]);
    }
    sheets.push(sheet('By order', `${title} — by order`, cols, body, [16, 26, 12, 12, 10, 22, 40, 12, 8, 11, 11, 11, 16, 22, 11]));
  }
  return XL.write(sheets);
}
