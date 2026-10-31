/**
 * The work order and the BOQ as documents, PDF and Excel (design/prototype:
 * SCR.woPdf, woXlsx, boqPdf, boqXlsx), from the same answers the sheets on
 * screen read: GET /work-orders/site/:siteId and GET /boq/:id.
 *
 * The work order carries its rates only for a login that may see contract
 * money; without them it is quantities only, as the prototype's is.
 */
import { PDF as P } from './pdfWriter';
import { XL } from './xlsx';
import { D } from './fmt';
import { api } from '../api';

const N = (v) => Number(v) || 0;
const num = (v) => (Math.round(N(v) * 1000) / 1000).toLocaleString('en-IN');
const inr = (v) => `₹${Math.round(N(v)).toLocaleString('en-IN')}`;
const today = () => D(new Date().toISOString(), true);
const T = (v, s) => ({ v, s: s || 'data' });

/** Contract money: Management, the GM, Planning and Billing (as the Report center counts it). */
export const seesContract = (role) => ['Management', 'General Manager', 'Planning', 'Billing'].includes(role);

/* ------------------------------------------------------------ the work order */
const woFacts = (wo) => {
  const s = wo.site || {};
  return [['Client', s.client || '-'], ['Client WO no.', wo.clientWoNo || '-'], ['Our WO no.', wo.docNo || '-'],
    ['Site', `${s.name || '-'}${s.location ? ` · ${s.location}` : ''}`],
    ['Dates', `${s.start ? D(s.start, true) : '-'} to ${s.finish ? D(s.finish, true) : '-'}`], ['General manager', s.gm || '-']];
};
const woNo = (wo) => wo.clientWoNo || wo.docNo;
const rateOf = (l) => N(l.supply_rate) + N(l.inst_rate);

export function woPdf(wo, money) {
  const doc = P.doc({ landscape: true });
  const lines = wo.lines || [];
  const total = lines.reduce((a, l) => a + N(l.line_total), 0);
  const top = () => P.head(doc, 'WORK ORDER', woNo(wo), `${wo.site?.name || ''} · as on ${today()}`);
  let y = top();
  y = P.kv(doc, y, woFacts(wo).concat(money ? [['Contract value', inr(total)], ['Lines', String(lines.length)]] : [['Lines', String(lines.length)]]));
  const cols = money
    ? [{ label: 'Sl', w: 34 }, { label: 'Description', w: 270 }, { label: 'Unit', w: 40 }, { label: 'Contract qty', w: 70, al: 'r' }, { label: 'Amended', w: 60, al: 'r' },
      { label: 'Supply rate', w: 70, al: 'r' }, { label: 'Install rate', w: 70, al: 'r' }, { label: 'Rate', w: 60, al: 'r' }, { label: 'Amount', w: 95, al: 'r' }]
    : [{ label: 'Sl', w: 40 }, { label: 'Description', w: 480 }, { label: 'Unit', w: 60 }, { label: 'Contract qty', w: 100, al: 'r' }, { label: 'Amended', w: 89, al: 'r' }];
  const rows = lines.map((l) => {
    const am = N(l.amended);
    const base = [String(l.sno), l.description, l.uom, N(l.qty) ? num(l.qty) : 'RA', am ? { t: `${am > 0 ? '+' : ''}${num(am)}`, c: '#8a5a00', b: true } : '-'];
    return money ? base.concat([inr(l.supply_rate), inr(l.inst_rate), inr(rateOf(l)), N(l.qty) ? inr(l.line_total) : 'on actuals']) : base;
  });
  if (money) rows.push(['', { t: 'Contract value', b: true }, '', '', '', '', '', '', { t: inr(total), b: true }]);
  P.table(doc, { y: y + 4, top, title: 'Lines of the work order', cols, rows, empty: 'The work order is not entered yet.' });
  doc.footer(P.pageFoot(`AJ Power Solutions · Work order ${woNo(wo)} · ${wo.site?.name || ''}${money ? '' : ' · quantities only'}`));
  return doc.blob();
}

export function woXlsx(wo, money) {
  const lines = wo.lines || [];
  const total = lines.reduce((a, l) => a + N(l.line_total), 0);
  const head = [[T(`AJ Power Solutions — work order ${woNo(wo)}`, 'title')], [T(`${wo.site?.name || ''} · ${wo.site?.client || ''} · as on ${today()}`, 'sub')], []]
    .concat(woFacts(wo).map((k) => [T(k[0], 'bold'), T(k[1])])).concat([[]]);
  const at = head.length;
  const hd = ['Sl', 'Description', 'Unit', 'Contract qty', 'Amended'].concat(money ? ['Supply rate', 'Install rate', 'Rate', 'Amount'] : []);
  const body = lines.map((l, i) => {
    const z = i % 2 ? 'zebra' : 'data'; const am = N(l.amended);
    return [T(l.sno, z), T(l.description, z), T(l.uom, z), T(N(l.qty) || 'RA', z), T(am, am ? 'warn' : z)]
      .concat(money ? [T(N(l.supply_rate), z), T(N(l.inst_rate), z), T(rateOf(l), z), T(N(l.line_total), z)] : []);
  });
  if (money) body.push([T(''), T('Contract value', 'bold'), T(''), T(''), T(''), T(''), T(''), T(''), T(total, 'bold')]);
  return XL.write([{ name: 'Work order', headAt: at, filter: lines.length ? { from: at, to: at + lines.length } : null,
    widths: [8, 60, 8, 14, 12, 14, 14, 12, 16], rows: head.concat([hd.map((h) => T(h, 'head'))], body) }]);
}

/* ------------------------------------------------------------ the BOQ */
const B_ST = { DRAFT: 'Draft', SUBMITTED: 'With approval', LOCKED: 'Approved' };
/** The BOQ's head facts (design: SCR.boqFacts). */
export function boqFacts(b) {
  const ap = b.approval;
  const lv = (n) => {
    const st = ap?.steps?.find((x) => x.level === n);
    if (!st) return '-';
    if (st.state === 'APPROVED') return `${st.by || '-'}${st.at ? ` · ${D(st.at, true)}` : ''}`;
    return st.state === 'WAITING' ? 'waiting' : st.state === 'RETURNED' ? 'sent back' : '-';
  };
  const sent = (ap?.events || []).find((e) => e.action === 'SUBMITTED');
  const p = b.policy || {};
  return {
    no: b.docNo || '', status: ap?.status === 'RETURNED' && b.status === 'DRAFT' ? 'Sent back' : B_ST[b.status] || b.status,
    by: sent ? `${sent.by || '-'}${sent.at ? ` · ${D(sent.at, true)}` : ''}` : '-', l1: lv(1), l2: lv(2),
    allow: !p.overAllow ? 'Hard stop at the estimate' : N(p.overPct) ? `Up to ${N(p.overPct)}% over` : 'No limit',
    amends: (b.woLines || []).filter((w) => N(w.var_qty)).length,
  };
}
const makesText = (ms) => (ms && ms.length ? ms.map((m) => (ms.length > 1 ? `${m.pref}. ${m.name}` : m.name)).join(', ') : 'Any');
/** A head row per work-order line, then the items under it (design: boqRowsOf). */
const boqRows = (b) => {
  const out = [];
  for (const w of b.woLines || []) {
    out.push({ head: true, ln: String(w.sno), desc: w.description, unit: w.uom, qty: N(w.qty), est: N(w.est_qty),
      ind: (w.items || []).length === 1 ? N(w.items[0].committed_qty) / (N(w.items[0].item_qty) || 1) : null });
    for (const i of w.items || []) {
      out.push({ ln: String(i.sno || ''), desc: `${i.item_code} · ${i.item_name}`, make: makesText(i.makes), unit: i.uom, iq: N(i.item_qty),
        qty: Number(i.is_ra) ? null : N(i.boq_qty), est: Number(i.is_ra) ? null : N(i.effective_est), ind: N(i.committed_qty) });
    }
  }
  return out;
};

export function boqPdf(b) {
  const f = boqFacts(b);
  const doc = P.doc({ landscape: true });
  const rs = boqRows(b);
  const top = () => P.head(doc, 'BILL OF QUANTITIES', f.no || 'Not numbered', `${b.site?.name || ''} · as on ${today()}`);
  let y = top();
  y = P.kv(doc, y, [['Client', b.client || '-'], ['Against work order', b.workOrder?.clientWoNo || b.workOrder?.docNo || '-'], ['Status', f.status], ['Prepared by', f.by],
    ['Level 1 (GM)', f.l1], ['Level 2 (Management)', f.l2], ['Past the estimate', f.allow], ['Amended lines', String(f.amends)], ['Site', b.site?.name || '-']]);
  const n = (v) => (v ? num(v) : '-');
  P.table(doc, { y: y + 4, top, title: 'Work-order lines and the items under each',
    cols: [{ label: 'Line', w: 40 }, { label: 'Description · item', w: 270 }, { label: 'Make, in preference', w: 110 }, { label: 'Unit', w: 45 }, { label: 'Per unit', w: 60, al: 'r' },
      { label: 'BOQ qty', w: 75, al: 'r' }, { label: 'Estimate', w: 80, al: 'r' }, { label: 'Indented so far', w: 89, al: 'r' }],
    rows: rs.map((r) => (r.head
      ? [{ t: r.ln, b: true }, { t: r.desc, b: true }, '', r.unit, '', { t: r.qty ? num(r.qty) : 'RA', b: true }, { t: r.qty ? n(r.est) : 'RA', b: true }, r.ind != null ? n(r.ind) : '']
      : [r.ln, `   ${r.desc}`, r.make, r.unit, n(r.iq), r.qty == null ? 'RA' : n(r.qty), r.est == null ? 'RA' : n(r.est), n(r.ind)])),
    empty: 'The BOQ is not prepared yet.' });
  doc.footer(P.pageFoot(`AJ Power Solutions · ${f.no || 'BOQ'} · ${b.site?.name || ''}`));
  return doc.blob();
}

export function boqXlsx(b) {
  const f = boqFacts(b);
  const rs = boqRows(b);
  const head = [[T(`AJ Power Solutions — ${f.no || 'BOQ'} · ${b.site?.name || ''}`, 'title')],
    [T(`Against work order ${b.workOrder?.clientWoNo || b.workOrder?.docNo || '-'} · as on ${today()}`, 'sub')], [],
    [T('Status', 'bold'), T(f.status)], [T('Prepared by', 'bold'), T(f.by)], [T('Level 1 (GM)', 'bold'), T(f.l1)], [T('Level 2 (Management)', 'bold'), T(f.l2)],
    [T('Past the estimate', 'bold'), T(f.allow)], []];
  const at = head.length;
  const body = rs.map((r) => {
    const z = r.head ? 'bold' : 'data';
    return [T(r.ln, z), T(r.head ? r.desc : `   ${r.desc}`, z), T(r.make || '', z), T(r.unit, z), T(r.head ? '' : r.iq, z),
      T(r.head ? (r.qty || 'RA') : (r.qty == null ? 'RA' : r.qty), z), T(r.head ? (r.qty ? r.est : 'RA') : (r.est == null ? 'RA' : r.est), z), T(r.ind == null ? '' : r.ind, z)];
  });
  return XL.write([{ name: 'BOQ', headAt: at, widths: [8, 60, 22, 8, 10, 12, 12, 14],
    rows: head.concat([['Line', 'Description · item', 'Make, in preference', 'Unit', 'Per unit', 'BOQ qty', 'Estimate', 'Indented so far'].map((h) => T(h, 'head'))], body) }]);
}

/* ------------------------------------------------------------ the menus (design: SCR.woDocs, SCR.boqDocs) */
const save = async (toast, name, blob, ext) => {
  try {
    const r = await XL.save(`${name.replace(/[\\/:*?"<>|]/g, '-')}${ext}`, blob);
    if (r === 'saved' && toast) toast(`${name} downloaded.`);
  } catch (e) { if (toast) toast(e.message || 'The download did not go through', 'bad'); }
};
export const woDocs = (wo, money, toast) => {
  const nm = `Work order ${woNo(wo)} - ${wo.site?.name || ''}`;
  return [['Work order · PDF', () => save(toast, nm, woPdf(wo, money), '.pdf')], ['Work order · Excel', () => save(toast, nm, woXlsx(wo, money), '.xlsx')]];
};
export const boqDocs = (b, toast) => {
  const nm = `${b.docNo || 'BOQ'} - ${b.site?.name || ''}`;
  return [['BOQ · PDF', () => save(toast, nm, boqPdf(b), '.pdf')], ['BOQ · Excel', () => save(toast, nm, boqXlsx(b), '.xlsx')]];
};

/** The same menus for a sheet that has not loaded the document's data: it is fetched when picked. */
const fetched = (path, make, toast) => async () => {
  try { await make(await api.get(path)); } catch (e) { if (toast) toast(e.message || 'The document could not be made', 'bad'); }
};
export const woDocsFor = (siteId, money, toast) => [
  ['Work order · PDF', fetched(`/work-orders/site/${siteId}`, (wo) => woDocs(wo, money, toast)[0][1](), toast)],
  ['Work order · Excel', fetched(`/work-orders/site/${siteId}`, (wo) => woDocs(wo, money, toast)[1][1](), toast)],
];
export const boqDocsFor = (boqId, toast) => [
  ['BOQ · PDF', fetched(`/boq/${boqId}`, (b) => boqDocs(b, toast)[0][1](), toast)],
  ['BOQ · Excel', fetched(`/boq/${boqId}`, (b) => boqDocs(b, toast)[1][1](), toast)],
];
