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
    var pages = [], cur = null, W = o && o.landscape ? 841.89 : 595.28, H = o && o.landscape ? 595.28 : 841.89, foot = null, imgs = [];
    var d = {
      W: W, H: H, width: function (s, sz, bold) { return width(asc(s), sz || 9, bold); },
      add: function () { cur = []; pages.push(cur); return d; },
      text: function (x, y, s, o) {
        o = o || {}; var sz = o.size || 9, t = asc(s), tr = o.track || 0; if (o.w) t = fit(t, o.w, sz, o.bold);
        var tw = width(t, sz, o.bold) + tr * Math.max(t.length - 1, 0);
        var xx = o.align === 'r' ? x - tw : o.align === 'c' ? x - tw / 2 : x;
        cur.push(rgb(o.color || '#141414') + ' rg BT /' + (o.bold ? 'F2' : 'F1') + ' ' + sz + ' Tf ' + (tr ? n(tr) + ' Tc ' : '') + n(xx) + ' ' + n(H - y) + ' Td (' + esc(t) + ') Tj ' + (tr ? '0 Tc ' : '') + 'ET');
        return tw;
      },
      /* wrap text into lines that fit w; returns the y after the last line */
      para: function (x, y, s, w, o) { o = o || {}; var sz = o.size || 9, words = asc(s).split(' '), line = ''; words.forEach(function (wd) { var t = line ? line + ' ' + wd : wd; if (width(t, sz, o.bold) > w && line) { d.text(x, y, line, o); y += sz * 1.35; line = wd; } else line = t; }); if (line) { d.text(x, y, line, o); y += sz * 1.35; } return y; },
      rect: function (x, y, w, h, fill) { cur.push(rgb(fill) + ' rg ' + n(x) + ' ' + n(H - y - h) + ' ' + n(w) + ' ' + n(h) + ' re f'); },
      /* a rectangle with rounded corners: o.fill, o.stroke, o.lw, o.r */
      rrect: function (x, y, w, h, o) {
        o = o || {}; var r = Math.min(o.r == null ? 3 : o.r, w / 2, h / 2), k = 0.5523 * r, X = x, Y = H - y - h, W2 = w, H2 = h;
        var p = n(X + r) + ' ' + n(Y) + ' m ' + n(X + W2 - r) + ' ' + n(Y) + ' l ' + n(X + W2 - r + k) + ' ' + n(Y) + ' ' + n(X + W2) + ' ' + n(Y + r - k) + ' ' + n(X + W2) + ' ' + n(Y + r) + ' c '
          + n(X + W2) + ' ' + n(Y + H2 - r) + ' l ' + n(X + W2) + ' ' + n(Y + H2 - r + k) + ' ' + n(X + W2 - r + k) + ' ' + n(Y + H2) + ' ' + n(X + W2 - r) + ' ' + n(Y + H2) + ' c '
          + n(X + r) + ' ' + n(Y + H2) + ' l ' + n(X + r - k) + ' ' + n(Y + H2) + ' ' + n(X) + ' ' + n(Y + H2 - r + k) + ' ' + n(X) + ' ' + n(Y + H2 - r) + ' c '
          + n(X) + ' ' + n(Y + r) + ' l ' + n(X) + ' ' + n(Y + r - k) + ' ' + n(X + r - k) + ' ' + n(Y) + ' ' + n(X + r) + ' ' + n(Y) + ' c h';
        var op = o.fill && o.stroke ? 'B' : o.fill ? 'f' : 'S';
        cur.push((o.fill ? rgb(o.fill) + ' rg ' : '') + (o.stroke ? rgb(o.stroke) + ' RG ' + n(o.lw || 0.6) + ' w ' : '') + p + ' ' + op);
      },
      /* a filled polygon, points in page coordinates from the top */
      poly: function (pts, fill) { cur.push(rgb(fill) + ' rg ' + pts.map(function (q, i) { return n(q[0]) + ' ' + n(H - q[1]) + (i ? ' l' : ' m'); }).join(' ') + ' h f'); },
      line: function (x1, y1, x2, y2, color, lw) { cur.push(n(lw || 0.5) + ' w ' + rgb(color || '#c9d1da') + ' RG ' + n(x1) + ' ' + n(H - y1) + ' m ' + n(x2) + ' ' + n(H - y2) + ' l S'); },
      footer: function (fn) { foot = fn; },
      /* a JPEG (its bytes, and its size in pixels), drawn at x, y (from the top), w by h points; the same image
         added twice is stored once */
      image: function (img, x, y, w, h) {
        var k = imgs.indexOf(img); if (k < 0) { imgs.push(img); k = imgs.length - 1; }
        cur.push('q ' + n(w) + ' 0 0 ' + n(h) + ' ' + n(x) + ' ' + n(H - y - h) + ' cm /Im' + k + ' Do Q');
      },
      pages: function () { return pages.length; },
      blob: function () {
        if (foot) pages.forEach(function (pg, i) { cur = pg; foot(d, i + 1, pages.length); });
        var objs = [], kids = [];
        objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
        objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
        objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
        // the images after the pages; each is a JPEG passed through as it is (DCTDecode)
        var io = 5 + pages.length * 2, xo = imgs.map(function (im, k) { return '/Im' + k + ' ' + (io + k) + ' 0 R'; }).join(' ');
        pages.forEach(function (pg, i) {
          var po = 5 + i * 2, co = po + 1, body = pg.join('\n');
          kids.push(po + ' 0 R');
          objs[po] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + n(W) + ' ' + n(H) + '] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>' + (xo ? ' /XObject << ' + xo + ' >>' : '') + ' >> /Contents ' + co + ' 0 R >>';
          objs[co] = '<< /Length ' + body.length + ' >>\nstream\n' + body + '\nendstream';
        });
        imgs.forEach(function (im, k) {
          objs[io + k] = { head: '<< /Type /XObject /Subtype /Image /Width ' + im.w + ' /Height ' + im.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + im.bytes.length + ' >>\nstream\n', bytes: im.bytes };
        });
        objs[2] = '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + pages.length + ' >>';
        // assembled as bytes: the text is plain ASCII, an image is binary and must go in untouched
        var parts = [], len = 0, off = [];
        var put = function (p) { if (typeof p === 'string') { var u = new Uint8Array(p.length); for (var q = 0; q < p.length; q++) u[q] = p.charCodeAt(q) & 255; p = u; } parts.push(p); len += p.length; };
        put('%PDF-1.4\n');
        for (var k = 1; k < objs.length; k++) {
          off[k] = len; put(k + ' 0 obj\n');
          if (typeof objs[k] === 'string') put(objs[k]); else { put(objs[k].head); put(objs[k].bytes); put('\nendstream'); }
          put('\nendobj\n');
        }
        var x = len, tail = 'xref\n0 ' + objs.length + '\n0000000000 65535 f \n';
        for (k = 1; k < objs.length; k++) tail += ('0000000000' + off[k]).slice(-10) + ' 00000 n \n';
        tail += 'trailer\n<< /Size ' + objs.length + ' /Root 1 0 R >>\nstartxref\n' + x + '\n%%EOF';
        put(tail);
        return new Blob(parts, { type: 'application/pdf' });
      }
    };
    d.add();
    return d;
  };

  /* A table that runs over as many pages as it needs, repeating its heading row (navy, as on the live
     system's challan). cols: [{ label, w, al: 'r'|'' }]. A cell is text, or { t, c (text colour),
     chip (fill behind the text, for a status) , bar (0–100, drawn as a progress bar beside the text) }.
     o.top(d) draws a fresh page's head and returns where the table carries on. */
  /* The house style (28 Nov 2026): made to be printed, in colour or in black and white. Ink is
     near-black; colour only ever marks (a stripe, an outline, a status), so a grey print loses
     nothing; no heavy filled bands; hairlines inside, firm rules at the edges of a table. */
  var INK = '#141a21', INK2 = '#3b4652', MUTE = '#6b7785', HAIR = '#d5dbe2', TINT = '#f3f5f8', ACC = '#0f7b6c';
  PDF.INK = INK; PDF.MUTE = MUTE; PDF.ACC = ACC;

  PDF.table = function (d, o) {
    var x0 = o.x || 36, y = o.y, sz = o.size || 8.5, rh = o.rowH || 17, cols = o.cols, tw = cols.reduce(function (a, c) { return a + c.w; }, 0);
    var lh = sz * 1.22, hs = sz - 1;
    /* a heading never breaks inside a word: it loses its letter-spacing, then shrinks, until every word fits */
    var fitHead = function (c) {
      var t = asc(c.label).toUpperCase(), room = c.w - 12, words = t.split(' '), z = hs, tr = 0.35;
      var ok = function () { return words.every(function (wd) { return width(wd, z, true) + tr * Math.max(wd.length - 1, 0) <= room; }); };
      if (!ok()) tr = 0;
      while (!ok() && z > 5.4) z -= 0.2;
      return { z: z, tr: tr, ls: wrap(t, room - tr * 6, z, true) };
    };
    var heads = cols.map(fitHead);
    var head = function () {
      var nl = Math.max.apply(null, heads.map(function (h) { return h.ls.length; })), hh = rh + 1 + (nl - 1) * (hs * 1.25);
      // o.headFill + o.headColor: a filled heading (the purchase order's navy band, white letters)
      if (o.headColor) d.rrect(x0, y - 12, tw, hh, { fill: o.headFill || INK, r: 2.5 });
      else {
        d.rect(x0, y - 12, tw, hh, o.headFill || TINT);
        d.line(x0, y - 12, x0 + tw, y - 12, INK, 1.1);
        d.line(x0, y - 12 + hh, x0 + tw, y - 12 + hh, INK, 0.5);
      }
      var x = x0;
      cols.forEach(function (c, ci) { var h = heads[ci]; h.ls.forEach(function (t, k) { d.text(c.al === 'r' ? x + c.w - 6 : x + 6, y - 0.5 + k * (hs * 1.25), t, { size: h.z, bold: true, align: c.al === 'r' ? 'r' : '', color: o.headColor || INK, track: h.tr }); }); x += c.w; });
      y += hh + 2;
    };
    if (o.title) {
      if (y > d.H - 110) { d.add(); y = o.top ? o.top(d) : 50; }
      d.rrect(x0, y - 8.5, 7, 7, { fill: o.accent || ACC, r: 1.5 });
      var tw2 = d.text(x0 + 13, y - 1, asc(o.title).toUpperCase(), { size: 9, bold: true, color: INK, track: 0.6 });
      if (o.titleNote) d.text(x0 + tw, y - 1, o.titleNote, { size: 7.8, color: MUTE, align: 'r' });
      y += 15;
    }
    head();
    o.rows.forEach(function (r, ri) {
      var cells = cols.map(function (c, ci) {
        var v = r[ci], cell = v && typeof v === 'object' ? v : { t: v }, t = asc(cell.t == null ? '' : String(cell.t));
        var chipFits = cell.chip && width(t, sz - 1.4, true) + 12 <= c.w - 8;
        var lines = cell.bar != null || chipFits ? [t] : wrap(t, c.w - 12, cell.chip ? sz - 1 : sz, cell.chip || c.bold || cell.b);
        return { cell: cell, t: t, lines: lines, chipFits: chipFits };
      });
      var nl = Math.max.apply(null, cells.map(function (z) { return z.lines.length; })), hh = rh + (nl - 1) * lh;
      if (y + hh - rh > d.H - 70) { d.line(x0, y - 12, x0 + tw, y - 12, INK, 0.8); d.add(); y = o.top ? o.top(d) : 50; head(); }
      var tone = o.tone ? o.tone(ri) : null;
      if (tone) d.rect(x0, y - 12, tw, hh, tone); else if (ri % 2) d.rect(x0, y - 12, tw, hh, o.zebra || '#fafbfc');
      var x = x0;
      cols.forEach(function (c, ci) {
        var z = cells[ci], cell = z.cell, t = z.t, al = c.al === 'r';
        if (cell.bar != null) {
          var bw = Math.max(20, c.w - 46), pct = Math.max(0, Math.min(100, cell.bar));
          d.rrect(x + 6, y - 7, bw, 6, { stroke: '#9aa5b1', lw: 0.5, r: 3 });
          if (pct) d.rrect(x + 6, y - 7, Math.max(6, bw * pct / 100), 6, { fill: pct >= 100 ? '#1e7b3a' : INK2, r: 3 });
          d.text(x + c.w - 6, y, t, { size: sz - 0.5, align: 'r', color: INK2 });
        } else if (z.chipFits) {
          var cw = width(t, sz - 1.4, true) + 12, cx = al ? x + c.w - 5 - cw : x + 5;
          d.rrect(cx, y - 9.5, cw, 12.5, { fill: cell.chip, stroke: cell.c || INK2, lw: 0.6, r: 6 });
          d.text(cx + cw / 2, y - 0.6, t, { size: sz - 1.4, bold: true, color: cell.c || INK2, align: 'c' });
        } else z.lines.forEach(function (ln, k) {
          d.text(al ? x + c.w - 6 : x + 6, y + k * lh, ln, { size: cell.chip ? sz - 1 : sz, bold: cell.chip || c.bold || cell.b, align: al ? 'r' : '', color: cell.c || c.color || INK });
        });
        x += c.w;
      });
      d.line(x0, y + hh - rh + 5, x0 + tw, y + hh - rh + 5, HAIR, 0.4);
      y += hh;
    });
    if (!o.rows.length) { d.text(x0 + 6, y, o.empty || 'Nothing to show.', { size: sz, color: MUTE }); y += rh; }
    if (o.total) {
      d.rect(x0, y - 12, tw, rh, TINT);
      var x = x0; cols.forEach(function (c, ci) { var t = o.total[ci]; if (t) d.text(c.al === 'r' ? x + c.w - 6 : x + 6, y, t, { size: sz, bold: true, align: c.al === 'r' ? 'r' : '' }); x += c.w; });
      y += rh;
    }
    d.line(x0, y - 12, x0 + tw, y - 12, o.rule || INK, 0.9);
    return y + 6;
  };
  /* status colours shared by the PDFs and the Excel files: [tint behind, ink] — the ink stays dark enough to read in grey */
  PDF.TONE = { good: ['#eaf6ee', '#17663a'], warn: ['#fff5dd', '#7a4f00'], bad: ['#fdecea', '#a3201a'], info: ['#eaf1fb', '#1d4a8f'], none: ['#f1f3f5', '#3b4652'] };
  // the papers keep the screens' colour rule: red late, yellow partly received, blue under approval, green complete
  var PAPER = { done: 'good', attention: 'warn', stopped: 'bad', info: 'info', neutral: 'none' };
  PDF.chip = function (t, tone) { var c = PDF.TONE[PAPER[statusTone(t, tone)] || tone] || PDF.TONE.none; return { t: t, chip: c[0], c: c[1] }; };

  /* a row of summary boxes: outlined, a stripe on top for the tone */
  PDF.tiles = function (d, y, tiles, W) {
    var nn = Math.min(tiles.length, 5), gap = 8, w = ((W || d.W - 72) - gap * (nn - 1)) / nn, h = 44;
    tiles.slice(0, nn).forEach(function (t, i) {
      var x = 36 + i * (w + gap), c = PDF.TONE[t.tone] || null;
      d.rrect(x, y, w, h, { stroke: HAIR, lw: 0.7, fill: '#ffffff', r: 4 });
      d.rrect(x + 0.35, y + 0.35, w - 0.7, 3, { fill: c ? c[1] : INK, r: 1.5 });
      d.text(x + 10, y + 16, asc(t.label).toUpperCase(), { size: 6.4, bold: true, color: MUTE, w: w - 18, track: 0.45 });
      d.text(x + 10, y + 35, String(t.value), { size: 15, bold: true, color: c ? c[1] : INK, w: w - 18 });
    });
    return y + h + 22;
  };

  /* the letterhead every AJ Power paper shares: the mark, the name, and the paper's own name and number */
  PDF.mark = function (d, x, y, s) {
    d.rrect(x, y, s, s, { fill: INK, r: s * 0.22 });
    var u = s / 28;
    d.poly([[x + 15.5 * u, y + 4.5 * u], [x + 8 * u, y + 15.5 * u], [x + 13.2 * u, y + 15.5 * u], [x + 11.5 * u, y + 23.5 * u], [x + 20 * u, y + 11.5 * u], [x + 14.6 * u, y + 11.5 * u]], '#2ec4a6');
  };
  PDF.head = function (d, title, no, sub) {
    var R = d.W - 36;
    PDF.mark(d, 36, 30, 30);
    d.text(74, 43, 'AJ POWER SOLUTIONS', { size: 12.5, bold: true, color: INK, track: 1.1 });
    d.text(74, 56, 'Electrical contracting  -  Hyderabad', { size: 7.8, color: MUTE, track: 0.2 });
    d.text(R, 36, asc(title).toUpperCase(), { size: 7.6, bold: true, align: 'r', color: ACC, track: 1.3 });
    if (no) d.text(R, 54, no, { size: 15, bold: true, align: 'r', color: INK });
    if (sub) d.text(R, 66, sub, { size: 7.8, align: 'r', color: MUTE });
    d.line(36, 76, R, 76, INK, 1.3);
    d.line(36, 78.6, R, 78.6, INK, 0.35);
    return 102;
  };
  /* the paper in one plain sentence, straight under the head: what it says, before any table */
  PDF.note = function (d, y, text, tone) {
    var c = PDF.TONE[tone] || PDF.TONE.info, ls = wrap(asc(text), d.W - 72 - 30, 9.5, true), h = 16 + ls.length * 12.5;
    d.rrect(36, y - 12, d.W - 72, h, { fill: c[0], stroke: c[1], lw: 0.6, r: 4 });
    d.rect(36.3, y - 11.7, 3.2, h - 0.6, c[1]);
    ls.forEach(function (l, i) { d.text(50, y + 3 + i * 12.5, l, { size: 9.5, bold: true, color: c[1] }); });
    return y + h + 8;
  };
  /* signature blocks across the page: a line to sign on, the role, and room for the name and date */
  PDF.signs = function (d, y, labels) {
    var w = (d.W - 72 - (labels.length - 1) * 18) / labels.length;
    if (y > d.H - 130) { d.add(); y = 60; }
    labels.forEach(function (l, i) {
      var x = 36 + i * (w + 18);
      d.rrect(x, y, w, 62, { stroke: HAIR, lw: 0.6, r: 4 });
      d.line(x + 10, y + 36, x + w - 10, y + 36, INK2, 0.6);
      d.text(x + 10, y + 48, asc(l).toUpperCase(), { size: 6.6, bold: true, color: INK, track: 0.5 });
      d.text(x + 10, y + 57, 'Name, signature and date', { size: 6.6, color: MUTE });
    });
    return y + 72;
  };
  /* label / value pairs, three to a row, in a ruled box */
  PDF.kv = function (d, y, pairs) {
    var rows = Math.ceil(pairs.length / 3), cw = (d.W - 72) / 3, rh2 = 32, top = y - 13;
    d.rrect(36, top, d.W - 72, rows * rh2, { stroke: HAIR, lw: 0.7, r: 4 });
    for (var r = 1; r < rows; r++) d.line(36, top + r * rh2, d.W - 36, top + r * rh2, HAIR, 0.5);
    for (var c2 = 1; c2 < 3; c2++) d.line(36 + c2 * cw, top + 6, 36 + c2 * cw, top + rows * rh2 - 6, HAIR, 0.5);
    pairs.forEach(function (k, i) {
      var cx = 46 + (i % 3) * cw, cy = top + 13 + Math.floor(i / 3) * rh2, vw = cw - 20;
      d.text(cx, cy, asc(k[0]).toUpperCase(), { size: 6.3, bold: true, color: MUTE, track: 0.5 });
      var v = asc(k[1]), vs = width(v, 9.5, true) <= vw ? 9.5 : width(v, 8.5, true) <= vw ? 8.5 : 7.8;
      d.text(cx, cy + 12.5, v, { size: vs, bold: true, w: vw, color: k[2] || INK });
    });
    return top + rows * rh2 + 22;
  };
  PDF.pageFoot = function (left) {
    return function (d, i, nPages) {
      d.line(36, d.H - 42, d.W - 36, d.H - 42, HAIR, 0.6);
      PDF.mark(d, 36, d.H - 34, 9);
      d.text(50, d.H - 27.5, left, { size: 7, color: MUTE, w: d.W - 170 });
      d.text(d.W - 36, d.H - 27.5, 'Page ' + i + ' of ' + nPages, { size: 7, bold: true, color: INK2, align: 'r' });
    };
  };

export { PDF };
export default G.PDF;
