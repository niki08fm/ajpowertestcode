/**
 * The purchase order paper (28 Nov 2026), on AJ Power's letterhead.
 *
 *   page 1 on   the letterhead (logo, name, GSTIN, web, mail, phone), the
 *               supplier and the order, the covering letter, and the
 *               summary: every item across every delivery location, with
 *               the totals, the GST and the amount in words
 *   then        each delivery location on pages of its own (never two
 *               addresses on one page): Ship to, its PO number and date,
 *               and its items with its own total
 *   last        the terms and conditions written on the order, Bill to,
 *               and the signatures
 *
 * The status paper is the same paper with two more columns: received and
 * pending. Made to print well in black and white: ink is dark, colour
 * only marks.
 *
 *   poPdf(paper, { status })   paper: GET /procure/orders/:key/paper
 */
import { PDF as P } from './pdfWriter';
import logoUrl from '../assets/aj-logo.jpg';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (s) => { if (!s) return '-'; const [y, m, d] = String(s).slice(0, 10).split('-'); return `${d}.${m}.${y}`; };
const dayLong = (s) => { if (!s) return '-'; const [y, m, d] = String(s).slice(0, 10).split('-'); return `${Number(d)} ${MON[Number(m) - 1]} ${y}`; };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const amt = (v) => (Math.round((Number(v) || 0) * 100) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qty = (v) => (Math.round((Number(v) || 0) * 1000) / 1000).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 3 });
const INK = '#141a21'; const MUTE = '#5d6873'; const HAIR = '#d5dbe2'; const NAVY = '#1d3557'; const TEAL = '#1f6f8b';
// colour that survives a black-and-white print: navy and teal print as dark and mid grey with white letters
// on them, the tints as a faint grey; nothing is told apart by colour alone
const SKY = '#e8f1f7'; const PALE = '#f5f9fc'; const LINE = '#c4d5e3'; const ZEBRA = '#f2f7fb'; const GREEN = '#17663a'; const AMBER = '#9a5b00';

/* ------------------------------------------------------------------ amount in words, the Indian way */
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const two = (n) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`);
const three = (n) => [n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred` : '', two(n % 100)].filter(Boolean).join(' and ');
export function inWords(v) {
  const r = Math.round((Number(v) || 0) * 100); let n = Math.floor(r / 100); const p = r % 100;
  if (!n && !p) return 'Zero Rupees Only';
  const parts = [];
  for (const [d, w] of [[1e7, 'Crore'], [1e5, 'Lakh'], [1e3, 'Thousand']]) { const q = Math.floor(n / d); if (q) { parts.push(`${q >= 100 ? inWordsInt(q) : two(q)} ${w}`); n %= d; } }
  if (n) parts.push(three(n));
  return `Rupees ${parts.join(' ') || 'Zero'}${p ? ` and ${two(p)} Paise` : ''} Only`;
}
const inWordsInt = (q) => inWords(q).replace(/^Rupees /, '').replace(/ Only$/, '');

/* ------------------------------------------------------------------ the logo */
let logo = null;
async function logoOf() {
  if (logo) return logo;
  const bytes = new Uint8Array(await (await fetch(logoUrl)).arrayBuffer());
  // the size, from the JPEG's frame header
  let i = 2; let w = 420; let h = 420;
  while (i < bytes.length) {
    if (bytes[i] !== 0xff) break;
    const mk = bytes[i + 1]; const len = (bytes[i + 2] << 8) + bytes[i + 3];
    if (mk >= 0xc0 && mk <= 0xc3) { h = (bytes[i + 5] << 8) + bytes[i + 6]; w = (bytes[i + 7] << 8) + bytes[i + 8]; break; }
    i += 2 + len;
  }
  logo = { bytes, w, h };
  return logo;
}

/* ------------------------------------------------------------------ the paper */
export async function poPdf(x, { status = false } = {}) {
  const lg = await logoOf();
  const d = P.doc(); const L = 36; const R = d.W - 36; const W = R - L;
  const ref = x.order.docNos.length === 1 ? x.order.docNos[0] : x.order.no;
  const title = status ? 'PURCHASE ORDER STATUS' : 'PURCHASE ORDER';
  const sameState = !x.supplier.gstin || !x.branch.gstin || x.supplier.gstin.slice(0, 2) === x.branch.gstin.slice(0, 2);
  let sheet = 0;

  // the full letterhead, on the first page
  const letterhead = () => {
    d.rect(0, 0, d.W, 7, NAVY); d.rect(0, 7, d.W, 2.2, TEAL);
    d.image(lg, L, 24, 56, 56 * (lg.h / lg.w));
    d.text(L + 66, 50, 'AJ POWER SOLUTIONS', { size: 19, bold: true, color: NAVY, track: 0.4 });
    d.text(L + 67, 65, x.company.tagline, { size: 8.6, bold: true, color: TEAL });
    const info = [['GST No', x.branch.gstin || '-'], ['Web', x.company.web], ['Mail', x.branch.email || x.company.email], ['Phone', x.company.phone]];
    d.rrect(R - 186, 24, 186, 56, { fill: PALE, stroke: LINE, lw: 0.6, r: 4 });
    d.rect(R - 186, 24, 3, 56, TEAL);
    info.forEach(([k, v], i) => { d.text(R - 176, 38 + i * 11.5, k, { size: 7.6, bold: true, color: TEAL }); d.text(R - 138, 38 + i * 11.5, `:  ${v}`, { size: 7.8, color: INK }); });
    d.line(L, 92, R, 92, NAVY, 1.4); d.line(L, 94.6, R, 94.6, TEAL, 0.6);
    return 96;
  };
  // a continuation page: a slim head with the reference and the sheet number
  const slim = () => {
    sheet += 1;
    d.rect(0, 0, d.W, 5, NAVY); d.rect(0, 5, d.W, 1.6, TEAL);
    d.image(lg, L, 22, 24, 24 * (lg.h / lg.w));
    d.text(L + 30, 33, 'AJ POWER SOLUTIONS', { size: 10, bold: true, color: NAVY, track: 0.3 });
    d.text(L + 30, 43, `${title.charAt(0)}${title.slice(1).toLowerCase()}  -  ${ref}`, { size: 7.4, color: MUTE });
    d.text(R, 33, `Continuation sheet ${sheet}`, { size: 7.6, bold: true, color: TEAL, align: 'r' });
    d.text(R, 43, `Dated ${day(x.order.date)}`, { size: 7.4, color: MUTE, align: 'r' });
    d.line(L, 52, R, 52, NAVY, 0.9); d.line(L, 54, R, 54, TEAL, 0.4);
    return 76;
  };
  const newPage = () => { d.add(); return slim(); };
  const room = (y, need) => (y + need > d.H - 70 ? newPage() : y);
  const section = (y, t, note) => {
    d.rrect(L, y - 8.5, 7, 7, { fill: TEAL, r: 1.5 });
    d.text(L + 13, y - 1, t.toUpperCase(), { size: 9, bold: true, color: NAVY, track: 0.6 });
    if (note) d.text(R, y - 1, note, { size: 7.8, color: MUTE, align: 'r' });
    return y + 15;
  };
  // a labelled box: [label, lines (first bold)]
  const card = (x0, y, w, label, lines) => {
    const wrapped = lines.flatMap((ln, i) => (ln ? [{ t: ln, b: i === 0 }] : []));
    const h = 22 + wrapped.length * 11.5;
    d.rrect(x0, y, w, h, { fill: PALE, stroke: LINE, lw: 0.7, r: 4 });
    d.rect(x0, y + 4, 3, h - 8, TEAL);
    d.text(x0 + 12, y + 13, label.toUpperCase(), { size: 6.4, bold: true, color: TEAL, track: 0.5 });
    wrapped.forEach((ln, i) => d.text(x0 + 12, y + 26 + i * 11.5, ln.t, { size: ln.b ? 9.6 : 8.2, bold: ln.b, color: ln.b ? NAVY : INK, w: w - 22 }));
    return h;
  };
  const addrLines = (a, w) => {
    const out = []; let line = '';
    for (const word of String(a || '').split(/\s+/).filter(Boolean)) { const t = line ? `${line} ${word}` : word; if (d.width(t, 8.2) > w && line) { out.push(line); line = word; } else line = t; }
    if (line) out.push(line);
    return out;
  };
  // the item table: Sl, Description, Unit, Qty, Rate, Amount (+ Received, Pending)
  const items = (y, rows, top) => {
    const cols = status
      ? [{ label: 'Sl.No', w: 30 }, { label: 'Description of item', w: 175 }, { label: 'Unit', w: 36 }, { label: 'PO qty', w: 52, al: 'r' }, { label: 'Received', w: 52, al: 'r' }, { label: 'Pending', w: 52, al: 'r' }, { label: 'Rate (Rs)', w: 56, al: 'r' }, { label: 'Amount (Rs)', w: 70, al: 'r' }]
      : [{ label: 'Sl.No', w: 34 }, { label: 'Description of item', w: 233 }, { label: 'Unit', w: 44 }, { label: 'PO qty', w: 64, al: 'r' }, { label: 'Rate (Rs)', w: 64, al: 'r' }, { label: 'Amount (Rs)', w: 84, al: 'r' }];
    return P.table(d, { y, top, size: 8.2, cols, headFill: NAVY, headColor: '#ffffff', zebra: ZEBRA, rule: NAVY,
      rows: rows.map((l, i) => {
        const desc = `${l.name}${l.make ? `  (${l.make})` : ''}  -  ${l.code}`;
        const base = [String(i + 1), desc, l.uom, qty(l.qty)];
        const st = status ? [l.received > 0.0005 ? { t: qty(l.received), c: GREEN, b: true } : '-', l.pending > 0.0005 ? { t: qty(l.pending), c: AMBER, b: true } : { t: 'nil', c: GREEN }] : [];
        return [...base, ...st, amt(l.rate), amt(l.basic)];
      }) });
  };
  // the totals: basic, GST by rate (CGST + SGST in the same state, IGST across states), freight, grand total, in words
  const totals = (y, rows, freight, freightRate) => {
    const basic = rows.reduce((a, l) => a + l.basic, 0);
    const byRate = new Map(); for (const l of rows) byRate.set(l.gstRate, (byRate.get(l.gstRate) || 0) + l.gst);
    const fGst = Math.round((freight || 0) * (freightRate || 0)) / 100;
    if (fGst) byRate.set(freightRate, (byRate.get(freightRate) || 0) + fGst);
    const gstLines = [];
    for (const [r, g] of [...byRate.entries()].sort((a, b) => a[0] - b[0])) {
      if (!g) continue;
      if (sameState) { gstLines.push([`Add: CGST ${r / 2}%`, g / 2], [`Add: SGST ${r / 2}%`, g / 2]); } else gstLines.push([`Add: IGST ${r}%`, g]);
    }
    const gst = rows.reduce((a, l) => a + l.gst, 0); const grand = basic + gst + (freight || 0) + fGst;
    // freight with GST is part of the taxable value; an older order's freight carried none and stays below the GST
    const lines = fGst ? [['Total', basic, true], ['Add: Freight', freight], ['Taxable value', basic + freight, true], ...gstLines]
      : [['Total', basic, true], ...gstLines, ...(freight ? [['Add: Freight', freight]] : [])];
    y = room(y, 24 + lines.length * 15 + 40);
    const bx = R - 250; let yy = y - 4;
    lines.forEach(([k, v, b]) => { d.text(bx + 10, yy + 8, k, { size: 8.4, bold: !!b, color: INK }); d.text(R - 8, yy + 8, amt(v), { size: 8.4, bold: !!b, align: 'r', color: INK }); d.line(bx, yy + 13, R, yy + 13, HAIR, 0.4); yy += 15; });
    d.rrect(bx, yy + 1, 250, 20, { fill: NAVY, r: 3 });
    d.text(bx + 10, yy + 14.5, 'GRAND TOTAL', { size: 9, bold: true, color: '#ffffff', track: 0.5 }); d.text(R - 8, yy + 14.5, `Rs ${amt(grand)}`, { size: 9.8, bold: true, align: 'r', color: '#ffffff' });
    yy += 2;
    yy += 30;
    d.text(L, yy, 'IN WORDS:', { size: 7.6, bold: true, color: TEAL, track: 0.4 });
    yy = d.para(L + 52, yy, inWords(grand), W - 52, { size: 8.6, bold: true, color: INK });
    return yy + 8;
  };

  /* ---------------- page 1: the letterhead, the supplier and the order, the letter, the summary */
  let y = letterhead();
  d.rrect(L, y + 8, W, 24, { fill: SKY, r: 4 });
  d.text(d.W / 2, y + 24.5, title, { size: 14, bold: true, align: 'c', color: NAVY, track: 2.2 });
  if (!x.order.approved && !status) d.text(d.W / 2, y + 42, 'DRAFT  -  waiting for approval, not to be sent to the supplier yet', { size: 7.6, bold: true, align: 'c', color: '#a3201a' });
  y += 52;
  const cw = (W - 12) / 2;
  const supLines = [`M/s. ${x.supplier.name}`, ...addrLines(x.supplier.address, cw - 20), x.supplier.gstin ? `GSTIN: ${x.supplier.gstin}` : '',
    [x.supplier.contact_name, x.supplier.contact_phone].filter(Boolean).join('  -  '), x.supplier.email || ''];
  const ordLines = [`Ref. No: ${ref}`, `Date: ${day(x.order.date)}`, ...(x.order.docNos.length > 1 ? addrLines(`Purchase orders: ${x.order.docNos.join(', ')}`, cw - 20) : []),
    x.order.cmpNo && x.order.docNos.length === 1 ? `Against: ${x.order.cmpNo}` : '', `Delivery locations: ${x.places.length}`, `Payment: ${x.order.credit} days credit`];
  const h1 = card(L, y, cw, 'To', supLines); const h2 = card(L + cw + 12, y, cw, 'Order', ordLines);
  y += Math.max(h1, h2) + 22;
  if (status) {
    const full = x.summary.filter((l) => l.pending <= 0.0005).length; const pend = x.summary.length - full;
    const got = x.summary.reduce((a, l) => a + l.received, 0); const all = x.summary.reduce((a, l) => a + l.qty, 0);
    d.rect(L, y - 10, 3, 26, TEAL);
    y = d.para(L + 10, y, `Status as on ${dayLong(today())}: ${full} of ${x.summary.length} items received in full${pend ? `, ${pend} still pending` : ''}; ${all ? Math.round((got / all) * 100) : 0}% of the ordered quantity has arrived.${x.places.length > 1 ? ' Each delivery location follows on its own page.' : ''}`, W - 10, { size: 9.2, bold: true, color: NAVY }) + 10;
  } else {
    d.text(L, y, 'Dear Sir,', { size: 9, color: INK }); y += 14;
    d.text(L, y, 'Sub:', { size: 9, bold: true, color: INK }); d.text(L + 30, y, `Supply of electrical items  -  M/s. AJ Power Solutions, ${x.branch.name}.`, { size: 9, bold: true, color: INK }); y += 13;
    d.text(L, y, 'Ref:', { size: 9, bold: true, color: INK }); d.text(L + 30, y, x.order.cmpNo ? `Our rate comparison ${x.order.cmpNo}, as per discussion.` : 'As per discussion.', { size: 9, color: INK }); y += 14;
    y = d.para(L, y, `With reference to the above, we are herewith placing our purchase order for the supply of the items below, as per specifications and requirement and in conformity with the relevant IS standards, subject to final approval by the client and consultant. ${x.places.length > 1 ? `They are to be delivered to ${x.places.length} locations, each shown on its own page with its quantities.` : `They are to be delivered to ${x.places[0].place.name}.`}`, W, { size: 9, color: INK }) + 10;
  }
  y = section(y, x.places.length > 1 ? 'Summary  -  all delivery locations' : 'Items', `${x.summary.length} ${x.summary.length === 1 ? 'item' : 'items'}`);
  y = items(y, x.summary, slim);
  const freightAll = x.places.reduce((a, p) => a + p.freight, 0);
  y = totals(y + 4, x.summary, freightAll, x.places.find((p) => p.freight)?.freightGst || 0);
  if (x.order.discount) y = d.para(L, y, `Rates above are net of the ${x.order.discount}% discount agreed.`, W, { size: 8, color: MUTE });
  if (x.order.notes) y = d.para(L, y + 2, `Note: ${x.order.notes}`, W, { size: 8.2, color: INK });

  /* ---------------- each delivery location on pages of its own */
  if (x.places.length > 1 || status) {
    x.places.forEach((p, i) => {
      let yy = newPage();
      yy = section(yy, `Delivery location ${i + 1} of ${x.places.length}`, `${p.docNo}  -  ${day(p.date)}`);
      const shipLines = [p.place.name, ...addrLines(p.place.address, cw - 20), [p.place.contact, p.place.phone].filter(Boolean).join('  -  ')];
      const poLines = [`PO No: ${p.docNo}`, `Date: ${day(p.date)}`, `Deliver by: ${dayLong(p.due)}`, p.place.store ? 'To our central store' : 'Straight to the project site'];
      const a = card(L, yy, cw, 'Ship to', shipLines); const b = card(L + cw + 12, yy, cw, 'Purchase order', poLines);
      yy += Math.max(a, b) + 22;
      yy = section(yy, 'Items for this location', `${p.lines.length} ${p.lines.length === 1 ? 'item' : 'items'}`);
      yy = items(yy, p.lines, slim);
      totals(yy + 4, p.lines, p.freight, p.freightGst);
    });
  }

  /* ---------------- the terms and conditions, Bill to, and the signatures */
  y = newPage();
  y = section(y, 'Terms & conditions');
  x.terms.forEach((t, i) => {
    const brk = (s, w, bold) => { const out = []; let line = ''; for (const word of String(s).split(/\s+/)) { const tt = line ? `${line} ${word}` : word; if (d.width(tt, 8.6, bold) > w && line) { out.push(line); line = word; } else line = tt; } if (line) out.push(line); return out; };
    const ls = brk(t.text, W - 190, false); const hl = brk(`${t.title} :`, 150, true);
    const nl = Math.max(1, ls.length, hl.length);
    y = room(y, 10 + nl * 11.5);
    if (i % 2 === 0) d.rect(L, y - 11, W, nl * 11.5 + 6, ZEBRA);
    d.rrect(L + 3, y - 9, 22, 12, { fill: TEAL, r: 3 });
    d.text(L + 14, y - 0.6, `${i + 1}.0`, { size: 7.6, bold: true, color: '#ffffff', align: 'c' });
    hl.forEach((l2, k) => d.text(L + 32, y + k * 11.5, l2, { size: 8.6, bold: true, color: NAVY }));
    ls.forEach((l2, k) => d.text(L + 186, y + k * 11.5, l2, { size: 8.6, color: INK }));
    y += nl * 11.5 + 6;
  });
  y = room(y + 4, 90);
  const billLines = [`M/s. AJ Power Solutions, ${x.branch.name}`, ...addrLines(x.branch.address, cw - 20), x.branch.gstin ? `GSTIN: ${x.branch.gstin}` : '',
    [x.branch.contact_name, x.branch.contact_phone].filter(Boolean).join('  -  ')];
  const shipTo = x.places.length > 1 ? [`${x.places.length} delivery locations`, ...x.places.map((p) => `${p.docNo}: ${p.place.name}`)] : [x.places[0].place.name, ...addrLines(x.places[0].place.address, cw - 20)];
  const hb = card(L, y, cw, 'Bill to', billLines); const hs = card(L + cw + 12, y, cw, 'Ship to', shipTo);
  y += Math.max(hb, hs) + 18;
  y = room(y, 140);
  y = d.para(L, y, 'We request you to acknowledge this purchase order.', W, { size: 9, color: INK });
  y = d.para(L, y + 2, 'On agreeing to all the terms and conditions of this order, with complete details and the delivery schedule, please make the dispatches as per our delivery schedule.', W, { size: 9, bold: true, color: INK }) + 14;
  d.text(L, y, 'Thanking you,', { size: 9, color: INK });
  d.text(L, y + 13, 'for AJ POWER SOLUTIONS', { size: 9, bold: true, color: NAVY, track: 0.3 });
  const sw = 200;
  d.rrect(L, y + 22, sw, 62, { fill: PALE, stroke: LINE, lw: 0.6, r: 4 }); d.line(L + 10, y + 64, L + sw - 10, y + 64, '#3b4652', 0.6);
  d.text(L + 10, y + 76, 'AUTHORISED SIGNATORY', { size: 6.8, bold: true, color: TEAL, track: 0.5 });
  d.rrect(R - sw, y + 22, sw, 62, { fill: PALE, stroke: LINE, lw: 0.6, r: 4 }); d.line(R - sw + 10, y + 64, R - 10, y + 64, '#3b4652', 0.6);
  d.text(R - sw + 10, y + 76, "SUPPLIER'S ACCEPTANCE", { size: 6.8, bold: true, color: TEAL, track: 0.5 });
  d.text(R - sw + 10, y + 34, 'Signature, seal and date', { size: 6.6, color: MUTE });

  // the address line and page number on every page
  d.footer((dd, i, n) => {
    dd.line(L, dd.H - 44, R, dd.H - 44, NAVY, 0.8); dd.line(L, dd.H - 42.2, R, dd.H - 42.2, TEAL, 0.4);
    dd.text(d.W / 2, dd.H - 32, x.branch.address || '', { size: 7.4, color: INK, align: 'c', w: W - 120 });
    dd.text(L, dd.H - 20, `${ref}${status ? `  -  status as on ${dayLong(today())}` : ''}`, { size: 6.8, color: MUTE });
    dd.text(R, dd.H - 20, `Page ${i} of ${n}`, { size: 6.8, bold: true, color: NAVY, align: 'r' });
    dd.rect(0, dd.H - 6, dd.W, 6, NAVY);
  });
  return d.blob();
}
