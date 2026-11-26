/* AJ Power ERP — a small PDF writer for status sheets (A4, Helvetica, text, rules and
   shaded rows). No library: the live system uses jsPDF + autotable for the challan; this writes the
   same kind of page directly so the prototype works offline. Quantities only — no money. */
/* Ported from design/prototype/pdf.js. Table cells wrap onto more lines rather than being cut
   short with dots, so nothing on a paper has to be guessed. */
/* eslint-disable */
import { statusTone } from '../vocab';
const G = typeof window !== 'undefined' ? { claude: window.claude } : {};

  var PDF = G.PDF = {};
  var HW = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015,
    667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333,
    556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
  var MAP = { '—': '-', '–': '-', '−': '-', '·': '-', '’': "'", '‘': "'", '“': '"', '”': '"', '→': '->', '×': 'x', '₹': 'Rs ', '…': '...', ' ': ' ' };
  var asc = function (s) { return String(s == null ? '' : s).replace(/[^\x20-\x7e]/g, function (c) { return MAP[c] != null ? MAP[c] : '?'; }); };
  var width = function (s, sz, bold) { var w = 0; for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i) - 32; w += HW[c] || 556; } return w / 1000 * sz * (bold ? 1.06 : 1); };
  var fit = function (s, w, sz, bold) { if (width(s, sz, bold) <= w) return s; while (s.length > 1 && width(s + '...', sz, bold) > w) s = s.slice(0, -1); return s + '...'; };
  /* break text into the lines that fit w; a word wider than the column is broken where it must be */
  var wrap = function (s, w, sz, bold) {
    var out = [], line = '';
    String(s).split(' ').forEach(function (wd) {
      while (width(wd, sz, bold) > w && wd.length > 1) { var k = wd.length; while (k > 1 && width(wd.slice(0, k), sz, bold) > w) k--; if (line) { out.push(line); line = ''; } out.push(wd.slice(0, k)); wd = wd.slice(k); }
      var t = line ? line + ' ' + wd : wd;
      if (width(t, sz, bold) > w && line) { out.push(line); line = wd; } else line = t;
    });
    if (line || !out.length) out.push(line);
    return out;
  };
  var esc = function (s) { return s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)'); };
  var n = function (v) { return (Math.round(v * 100) / 100).toString(); };
  var rgb = function (hex) { hex = (hex || '#000000').replace('#', ''); return [0, 2, 4].map(function (i) { return n(parseInt(hex.substr(i, 2), 16) / 255); }).join(' '); };

  PDF.doc = function (o) {
    var pages = [], cur = null, W = o && o.landscape ? 841.89 : 595.28, H = o && o.landscape ? 595.28 : 841.89, foot = null;
    var d = {
      W: W, H: H, width: function (s, sz, bold) { return width(asc(s), sz || 9, bold); },
      add: function () { cur = []; pages.push(cur); return d; },
      text: function (x, y, s, o) {
        o = o || {}; var sz = o.size || 9, t = asc(s); if (o.w) t = fit(t, o.w, sz, o.bold);
        var xx = o.align === 'r' ? x - width(t, sz, o.bold) : o.align === 'c' ? x - width(t, sz, o.bold) / 2 : x;
        cur.push(rgb(o.color || '#141414') + ' rg BT /' + (o.bold ? 'F2' : 'F1') + ' ' + sz + ' Tf ' + n(xx) + ' ' + n(H - y) + ' Td (' + esc(t) + ') Tj ET');
      },
      /* wrap text into lines that fit w; returns the y after the last line */
      para: function (x, y, s, w, o) { o = o || {}; var sz = o.size || 9, words = asc(s).split(' '), line = ''; words.forEach(function (wd) { var t = line ? line + ' ' + wd : wd; if (width(t, sz, o.bold) > w && line) { d.text(x, y, line, o); y += sz * 1.35; line = wd; } else line = t; }); if (line) { d.text(x, y, line, o); y += sz * 1.35; } return y; },
      rect: function (x, y, w, h, fill) { cur.push(rgb(fill) + ' rg ' + n(x) + ' ' + n(H - y - h) + ' ' + n(w) + ' ' + n(h) + ' re f'); },
      line: function (x1, y1, x2, y2, color, lw) { cur.push(n(lw || 0.5) + ' w ' + rgb(color || '#c9d1da') + ' RG ' + n(x1) + ' ' + n(H - y1) + ' m ' + n(x2) + ' ' + n(H - y2) + ' l S'); },
      footer: function (fn) { foot = fn; },
      pages: function () { return pages.length; },
      blob: function () {
        if (foot) pages.forEach(function (pg, i) { cur = pg; foot(d, i + 1, pages.length); });
        var objs = [], kids = [];
        objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
        objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
        objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
        pages.forEach(function (pg, i) {
          var po = 5 + i * 2, co = po + 1, body = pg.join('\n');
          kids.push(po + ' 0 R');
          objs[po] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + n(W) + ' ' + n(H) + '] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + co + ' 0 R >>';
          objs[co] = '<< /Length ' + body.length + ' >>\nstream\n' + body + '\nendstream';
        });
        objs[2] = '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + pages.length + ' >>';
        var out = '%PDF-1.4\n', off = [];
        for (var k = 1; k < objs.length; k++) { off[k] = out.length; out += k + ' 0 obj\n' + objs[k] + '\nendobj\n'; }
        var x = out.length;
        out += 'xref\n0 ' + objs.length + '\n0000000000 65535 f \n';
        for (k = 1; k < objs.length; k++) out += ('0000000000' + off[k]).slice(-10) + ' 00000 n \n';
        out += 'trailer\n<< /Size ' + objs.length + ' /Root 1 0 R >>\nstartxref\n' + x + '\n%%EOF';
        return new Blob([out], { type: 'application/pdf' });
      }
    };
    d.add();
    return d;
  };

  /* A table that runs over as many pages as it needs, repeating its heading row (navy, as on the live
     system's challan). cols: [{ label, w, al: 'r'|'' }]. A cell is text, or { t, c (text colour),
     chip (fill behind the text, for a status) , bar (0–100, drawn as a progress bar beside the text) }.
     o.top(d) draws a fresh page's head and returns where the table carries on. */
  PDF.table = function (d, o) {
    var x0 = o.x || 36, y = o.y, sz = o.size || 8.5, rh = o.rowH || 17, cols = o.cols, tw = cols.reduce(function (a, c) { return a + c.w; }, 0);
    var lh = sz * 1.22;
    var head = function () {
      var ls = cols.map(function (c) { return wrap(asc(c.label), c.w - 10, sz - 0.5, true); }), nl = Math.max.apply(null, ls.map(function (l) { return l.length; })), hh = rh + 1 + (nl - 1) * lh;
      d.rect(x0, y - 12, tw, hh, o.headFill || '#1f2a3a'); var x = x0;
      cols.forEach(function (c, ci) { ls[ci].forEach(function (t, k) { d.text(c.al === 'r' ? x + c.w - 5 : x + 5, y + k * lh, t, { size: sz - 0.5, bold: true, align: c.al === 'r' ? 'r' : '', color: '#ffffff' }); }); x += c.w; });
      y += hh;
    };
    if (o.title) { if (y > d.H - 110) { d.add(); y = o.top ? o.top(d) : 50; } d.rect(x0, y - 10, 3, 13, o.accent || '#0f7b6c'); d.text(x0 + 9, y, o.title, { size: 10.5, bold: true }); if (o.titleNote) d.text(x0 + tw, y, o.titleNote, { size: 8, color: '#55606b', align: 'r' }); y += 16; }
    head();
    o.rows.forEach(function (r, ri) {
      var cells = cols.map(function (c, ci) {
        var v = r[ci], cell = v && typeof v === 'object' ? v : { t: v }, t = asc(cell.t == null ? '' : String(cell.t));
        var chipFits = cell.chip && width(t, sz - 1, true) + 10 <= c.w - 8;
        var lines = cell.bar != null || chipFits ? [t] : wrap(t, c.w - 10, cell.chip ? sz - 1 : sz, cell.chip || c.bold || cell.b);
        return { cell: cell, t: t, lines: lines, chipFits: chipFits };
      });
      var nl = Math.max.apply(null, cells.map(function (z) { return z.lines.length; })), hh = rh + (nl - 1) * lh;
      if (y + hh - rh > d.H - 64) { d.add(); y = o.top ? o.top(d) : 50; head(); }
      var tone = o.tone ? o.tone(ri) : null;
      if (tone) d.rect(x0, y - 12, tw, hh, tone); else if (ri % 2) d.rect(x0, y - 12, tw, hh, '#f6f8fa');
      var x = x0;
      cols.forEach(function (c, ci) {
        var z = cells[ci], cell = z.cell, t = z.t, al = c.al === 'r';
        if (cell.bar != null) {
          var bw = Math.max(20, c.w - 44), pct = Math.max(0, Math.min(100, cell.bar));
          d.rect(x + 5, y - 6, bw, 5, '#e3e8ee'); if (pct) d.rect(x + 5, y - 6, bw * pct / 100, 5, pct >= 100 ? '#1e8a4c' : pct >= 50 ? '#0f7b6c' : '#d08a00');
          d.text(x + c.w - 5, y, t, { size: sz - 0.5, align: 'r', color: '#33414f' });
        } else if (z.chipFits) {
          var cw = width(t, sz - 1, true) + 10;
          d.rect(al ? x + c.w - 4 - cw : x + 4, y - 9.5, cw, 12, cell.chip);
          d.text(al ? x + c.w - 9 : x + 9, y - 0.5, t, { size: sz - 1, bold: true, color: cell.c || '#33414f', align: al ? 'r' : '' });
        } else z.lines.forEach(function (ln, k) {
          d.text(al ? x + c.w - 5 : x + 5, y + k * lh, ln, { size: cell.chip ? sz - 1 : sz, bold: cell.chip || c.bold || cell.b, align: al ? 'r' : '', color: cell.c || c.color });
        });
        x += c.w;
      });
      d.line(x0, y + hh - rh + 5, x0 + tw, y + hh - rh + 5, '#e3e8ee');
      y += hh;
    });
    if (!o.rows.length) { d.text(x0 + 5, y, o.empty || 'Nothing to show.', { size: sz, color: '#6b7785' }); y += rh; }
    if (o.total) { d.line(x0, y - 11, x0 + tw, y - 11, '#1f2a3a', 1); var x = x0; cols.forEach(function (c, ci) { var t = o.total[ci]; if (t) d.text(c.al === 'r' ? x + c.w - 5 : x + 5, y, t, { size: sz, bold: true, align: c.al === 'r' ? 'r' : '' }); x += c.w; }); y += rh; }
    return y + 6;
  };
  /* status colours shared by the PDFs and the Excel files */
  PDF.TONE = { good: ['#e3f4ea', '#1e7b3a'], warn: ['#fff2d4', '#8a5a00'], bad: ['#fde6e4', '#b42318'], info: ['#e6effb', '#1f4e9c'], none: ['#eef1f4', '#47525e'] };
  // the papers keep the screens' colour rule: red late, yellow partly received, blue under approval, green complete
  var PAPER = { done: 'good', attention: 'warn', stopped: 'bad', info: 'info', neutral: 'none' };
  PDF.chip = function (t, tone) { var c = PDF.TONE[PAPER[statusTone(t, tone)] || tone] || PDF.TONE.none; return { t: t, chip: c[0], c: c[1] }; };
  /* a row of summary boxes */
  PDF.tiles = function (d, y, tiles, W) {
    var n = Math.min(tiles.length, 5), gap = 10, w = ((W || d.W - 72) - gap * (n - 1)) / n;
    tiles.slice(0, n).forEach(function (t, i) { var x = 36 + i * (w + gap), c = PDF.TONE[t.tone] || ['#f1f5f9', '#1f2a3a']; d.rect(x, y, w, 40, c[0]); d.rect(x, y, 3, 40, c[1]); d.text(x + 10, y + 14, t.label, { size: 7.5, color: '#55606b', w: w - 16 }); d.text(x + 10, y + 32, String(t.value), { size: 13, bold: true, color: c[1] === '#1f2a3a' ? '#141414' : c[1], w: w - 16 }); });
    return y + 52;
  };

  /* The page head every AJ Power status sheet shares. */
  PDF.head = function (d, title, no, sub) {
    d.rect(0, 0, d.W, 6, '#0f7b6c');
    d.text(36, 44, 'AJ Power Solutions', { size: 16, bold: true, color: '#1f2a3a' });
    d.text(36, 58, 'Electrical contracting', { size: 8.5, color: '#55606b' });
    d.text(d.W - 36, 44, title, { size: 12.5, bold: true, align: 'r', color: '#1f2a3a' });
    if (no) d.text(d.W - 36, 58, no, { size: 9.5, bold: true, align: 'r', color: '#0f7b6c' });
    if (sub) d.text(d.W - 36, 70, sub, { size: 8, align: 'r', color: '#55606b' });
    d.line(36, 80, d.W - 36, 80, '#1f2a3a', 1.2);
    return 102;
  };
  /* the paper in one plain sentence, straight under the head: what it says, before any table */
  PDF.note = function (d, y, text, tone) {
    var c = PDF.TONE[tone] || PDF.TONE.info, ls = wrap(asc(text), d.W - 72 - 24, 10, true), h = 14 + ls.length * 13;
    d.rect(36, y - 12, d.W - 72, h, c[0]); d.rect(36, y - 12, 3, h, c[1]);
    ls.forEach(function (l, i) { d.text(48, y + 4 + i * 13, l, { size: 10, bold: true, color: c[1] }); });
    return y + h + 8;
  };
  /* signature boxes across the page */
  PDF.signs = function (d, y, labels) {
    var w = (d.W - 72 - (labels.length - 1) * 16) / labels.length;
    if (y > d.H - 120) { d.add(); y = 60; }
    labels.forEach(function (l, i) { var x = 36 + i * (w + 16); d.line(x, y + 40, x + w, y + 40, '#55606b', 0.7); d.text(x, y + 54, l, { size: 8, color: '#55606b' }); });
    return y + 66;
  };
  /* label / value pairs, three to a row */
  PDF.kv = function (d, y, pairs) { var rows = Math.ceil(pairs.length / 3); d.rect(36, y - 12, d.W - 72, rows * 30 + 8, '#f4f7fa'); pairs.forEach(function (k, i) { var cx = 46 + (i % 3) * 175, cy = y + Math.floor(i / 3) * 30; d.text(cx, cy, String(k[0]).toUpperCase(), { size: 6.8, bold: true, color: '#6b7785' }); var v = asc(k[1]), vs = width(v, 9.5, true) <= 165 ? 9.5 : width(v, 8.5, true) <= 165 ? 8.5 : 7.8; d.text(cx, cy + 12, v, { size: vs, bold: true, w: 165, color: k[2] || '#141414' }); }); return y + rows * 30 + 10; };
  PDF.pageFoot = function (left) { return function (d, i, nPages) { d.line(36, d.H - 40, d.W - 36, d.H - 40, '#c9d1da'); d.text(36, d.H - 28, left, { size: 7.5, color: '#6b7785' }); d.text(d.W - 36, d.H - 28, 'Page ' + i + ' of ' + nPages, { size: 7.5, color: '#6b7785', align: 'r' }); }; };

export { PDF };
export default G.PDF;
