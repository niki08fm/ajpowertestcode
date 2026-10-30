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
  const top = () => P.head(d, title.toUpperCase(), sub, `Printed ${today()}`);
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
