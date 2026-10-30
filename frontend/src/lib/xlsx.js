/* AJ Power ERP — a small Excel (.xlsx) writer and reader, no library needed.
   Writes the work-order template (with a drop-down on Unit), and reads a filled one back, matching
   column headings on wording the way the live system's woImport.js does. */
/* Ported verbatim from design/prototype/xlsx.js so files match the prototype exactly. */
/* eslint-disable */
const G = typeof window !== 'undefined' ? { claude: window.claude } : {};

  var XL = G.XL = {};
  var enc = new TextEncoder();

  /* ---------------------------------------------------------------- zip (stored) */
  var CRC = (function () { var t = new Uint32Array(256); for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  var crc32 = function (b) { var c = 0xffffffff; for (var i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  var zip = function (files) {
    var parts = [], central = [], off = 0;
    files.forEach(function (f) {
      var name = enc.encode(f.name), data = typeof f.data === 'string' ? enc.encode(f.data) : f.data, crc = crc32(data);
      var h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
      parts.push(new Uint8Array(h.buffer), name, data);
      var c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
      c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
      central.push(new Uint8Array(c.buffer), name);
      off += 30 + name.length + data.length;
    });
    var cs = central.reduce(function (n, p) { return n + p.length; }, 0), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cs, true); e.setUint32(16, off, true);
    return new Blob(parts.concat(central, [new Uint8Array(e.buffer)]), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  };
  var unzip = async function (buf) {
    var u = new Uint8Array(buf), v = new DataView(buf), eo = -1;
    for (var i = u.length - 22; i >= Math.max(0, u.length - 66000); i--) if (v.getUint32(i, true) === 0x06054b50) { eo = i; break; }
    if (eo < 0) throw new Error('This is not an Excel (.xlsx) file');
    var n = v.getUint16(eo + 10, true), p = v.getUint32(eo + 16, true), out = {}, dec = new TextDecoder();
    for (var k = 0; k < n; k++) {
      var method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), lo = v.getUint32(p + 42, true);
      var name = dec.decode(u.subarray(p + 46, p + 46 + nl)), start = lo + 30 + v.getUint16(lo + 26, true) + v.getUint16(lo + 28, true), raw = u.subarray(start, start + size);
      out[name] = { method: method, raw: raw };
      p += 46 + nl + xl + cl;
    }
    return {
      text: async function (name) {
        var f = out[name]; if (!f) return null;
        if (f.method === 0) return dec.decode(f.raw);
        if (f.method !== 8 || typeof DecompressionStream === 'undefined') throw new Error('This browser cannot open that file. Save it again from Excel, or as CSV.');
        var s = new Blob([f.raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        return await new Response(s).text();
      }
    };
  };

  /* ---------------------------------------------------------------- write */
  var esc = function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var colL = function (i) { var s = ''; i++; while (i) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = (i - m - 1) / 26; } return s; };
  /* named cell styles (indexes into cellXfs below). A cell is a value, or { v, s: name }. */
  var ST = { head: 1, wrap: 2, title: 3, sub: 4, good: 5, warn: 6, bad: 7, info: 8, zebra: 9, bold: 10, data: 11, pct: 12, goodpct: 13 };
  var sheetXml = function (sh) {
    var hAt = sh.headAt != null ? sh.headAt : sh.header ? 0 : -1;
    var rows = sh.rows.map(function (r, ri) {
      return '<row r="' + (ri + 1) + '"' + (ri === hAt ? ' ht="22" customHeight="1"' : sh.headAt != null && ri === 0 ? ' ht="24" customHeight="1"' : '') + '>' + r.map(function (c0, ci) {
        var o = c0 != null && typeof c0 === 'object' ? c0 : { v: c0 }, v = o.v;
        if (v == null || v === '') return '';
        var si = o.s ? ST[o.s] : ri === hAt ? 1 : sh.wrap ? 2 : 0, ref = colL(ci) + (ri + 1), st = si ? ' s="' + si + '"' : '';
        return typeof v === 'number' ? '<c r="' + ref + '"' + st + '><v>' + v + '</v></c>' : '<c r="' + ref + '" t="inlineStr"' + st + '><is><t xml:space="preserve">' + esc(v) + '</t></is></c>';
      }).join('') + '</row>';
    }).join('');
    var dv = (sh.validations || []).map(function (d) { return '<dataValidation type="' + d.type + '"' + (d.op ? ' operator="' + d.op + '"' : '') + ' allowBlank="1" showErrorMessage="1" showInputMessage="1" promptTitle="' + esc(d.title) + '" prompt="' + esc(d.prompt) + '" errorTitle="' + esc(d.title) + '" error="' + esc(d.error) + '" sqref="' + d.ref + '"><formula1>' + esc(d.f) + '</formula1></dataValidation>'; }).join('');
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
      + (hAt >= 0 ? '<sheetViews><sheetView workbookViewId="0"' + (sh.headAt != null ? ' showGridLines="0"' : '') + '><pane ySplit="' + (hAt + 1) + '" topLeftCell="A' + (hAt + 2) + '" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : '')
      + '<cols>' + sh.widths.map(function (w, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>'; }).join('') + '</cols>'
      + '<sheetData>' + rows + '</sheetData>' + (sh.filter ? '<autoFilter ref="A' + (sh.filter.from + 1) + ':' + colL(sh.widths.length - 1) + (sh.filter.to + 1) + '"/>' : '') + (dv ? '<dataValidations count="' + sh.validations.length + '">' + dv + '</dataValidations>' : '') + '</worksheet>';
  };
  XL.write = function (sheets) {
    var files = [
      { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + sheets.map(function (s, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; }).join('') + '</Types>' },
      { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
      { name: 'xl/workbook.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + sheets.map(function (s, i) { return '<sheet name="' + esc(s.name) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join('') + '</sheets></workbook>' },
      { name: 'xl/_rels/workbook.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + sheets.map(function (s, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join('') + '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' },
      { name: 'xl/styles.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        + '<numFmts count="1"><numFmt numFmtId="164" formatCode="0%"/></numFmts>'
        + '<fonts count="9"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="15"/><color rgb="FF1F2A3A"/><name val="Calibri"/></font><font><sz val="10"/><color rgb="FF6B7785"/><name val="Calibri"/></font>'
        + '<font><b/><sz val="11"/><color rgb="FF1E7B3A"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FF8A5A00"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFB42318"/><name val="Calibri"/></font><font><sz val="11"/><color rgb="FF1F4E9C"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FF1F2A3A"/><name val="Calibri"/></font></fonts>'
        + '<fills count="8"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' + ['FF1F2A3A', 'FFE3F4EA', 'FFFFF2D4', 'FFFDE6E4', 'FFE6EFFB', 'FFF6F8FA'].map(function (c) { return '<fill><patternFill patternType="solid"><fgColor rgb="' + c + '"/><bgColor indexed="64"/></patternFill></fill>'; }).join('') + '</fills>'
        + '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFE3E8EE"/></bottom><diagonal/></border></borders>'
        + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="14">'
        + '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
        + '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>'
        + '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>'
        + '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
        + '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
        + '<xf numFmtId="0" fontId="4" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>'
        + '<xf numFmtId="0" fontId="5" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>'
        + '<xf numFmtId="0" fontId="6" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>'
        + '<xf numFmtId="0" fontId="7" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>'
        + '<xf numFmtId="0" fontId="0" fillId="7" borderId="1" xfId="0" applyFill="1" applyBorder="1"/>'
        + '<xf numFmtId="0" fontId="8" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
        + '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/>'
        + '<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>'
        + '<xf numFmtId="164" fontId="4" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>'
        + '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>' }
    ].concat(sheets.map(function (s, i) { return { name: 'xl/worksheets/sheet' + (i + 1) + '.xml', data: sheetXml(s) }; }));
    return zip(files);
  };

  /* ---------------------------------------------------------------- read */
  var all = function (doc, tag) { return Array.prototype.slice.call(doc.getElementsByTagNameNS('*', tag)); };
  var txt = function (el) { return all(el, 't').map(function (t) { return t.textContent; }).join(''); };
  var colIdx = function (ref) { var m = /^[A-Z]+/.exec(ref) || ['A'], n = 0; for (var i = 0; i < m[0].length; i++) n = n * 26 + m[0].charCodeAt(i) - 64; return n - 1; };
  XL.readXlsx = async function (buf) {
    var z = await unzip(buf), P = new DOMParser(), x = function (s) { return P.parseFromString(s, 'application/xml'); };
    var wb = x(await z.text('xl/workbook.xml') || '<w/>'), rels = x(await z.text('xl/_rels/workbook.xml.rels') || '<r/>');
    var first = all(wb, 'sheet')[0], rid = first && (first.getAttribute('r:id') || first.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id'));
    var rel = all(rels, 'Relationship').filter(function (r) { return r.getAttribute('Id') === rid; })[0], target = rel ? rel.getAttribute('Target').replace(/^\/?(xl\/)?/, 'xl/') : 'xl/worksheets/sheet1.xml';
    var ss = await z.text('xl/sharedStrings.xml'), shared = ss ? all(x(ss), 'si').map(txt) : [];
    var sh = x(await z.text(target) || '<w/>'), grid = [];
    all(sh, 'row').forEach(function (r) {
      var row = [];
      all(r, 'c').forEach(function (c) { var t = c.getAttribute('t'), vEl = all(c, 'v')[0], v = vEl ? vEl.textContent : ''; row[colIdx(c.getAttribute('r') || 'A')] = t === 's' ? shared[Number(v)] || '' : t === 'inlineStr' ? txt(c) : v; });
      for (var i = 0; i < row.length; i++) if (row[i] == null) row[i] = '';
      grid.push(row);
    });
    return grid;
  };
  XL.readCsv = function (s) {
    var rows = [], row = [], cell = '', q = false;
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (q) { if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
      else if (ch === '"') q = true; else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; } else cell += ch;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows;
  };
  XL.readFile = async function (file) { var buf = await file.arrayBuffer(); return /\.csv$/i.test(file.name) ? XL.readCsv(new TextDecoder().decode(buf)) : XL.readXlsx(buf); };

  /* ---------------------------------------------------------------- the work order */
  XL.UNITS = ['m', 'nos', 'set', 'kg', 'lot', 'sqm', 'cum', 'ls'];
  var UNIT_ALIAS = { mtr: 'm', mtrs: 'm', meter: 'm', meters: 'm', metre: 'm', rmt: 'm', rm: 'm', no: 'nos', 'no.': 'nos', nos: 'nos', number: 'nos', each: 'nos', ea: 'nos', pcs: 'nos', sets: 'set', kgs: 'kg', 'sq.m': 'sqm', sqmt: 'sqm', 'cu.m': 'cum', 'l.s': 'ls', 'lump sum': 'ls', lumpsum: 'ls' };
  var COLUMNS = [
    ['desc', ['line name', 'description', 'particular', 'item', 'scope', 'work', 'nature']],
    ['unit', ['unit', 'uom', 'u o m', 'units']],
    ['qty', ['qty', 'quantity', 'nos', 'no.of', 'number']],
    ['srate', ['supply rate', 'supply', 'material rate', 'rate supply', 'basic rate', 'sup rate']],
    ['irate', ['installation', 'inst rate', 'inst.', 'erection', 'labour rate', 'labor rate', 'fixing']]
  ];
  var clean = function (v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); };
  var number = function (v) { var n = parseFloat(String(v).replace(/[^0-9.\-]/g, '')); return isFinite(n) ? n : 0; };
  /* Same rules as the live import: headings matched on wording, totals skipped, "RA" or "rate only" is a
     rate-only line. A blank quantity is treated as RA here too, and called out so it can be checked. */
  XL.parseWorkOrder = function (grid) {
    grid = grid.filter(function (r) { return r.some(function (c) { return clean(c) !== ''; }); });
    var head = -1, map = {};
    for (var r = 0; r < Math.min(grid.length, 15) && head < 0; r++) {
      var m = {}, cells = grid[r].map(function (c) { return clean(c).toLowerCase(); });
      COLUMNS.forEach(function (col) { cells.forEach(function (c, ci) { if (m[col[0]] === undefined && c && col[1].some(function (w) { return c.indexOf(w) >= 0; })) m[col[0]] = ci; }); });
      // "supply rate" also contains "rate"; make sure installation did not grab the supply column
      if (m.desc !== undefined && (m.qty !== undefined || m.srate !== undefined)) { head = r; map = m; }
    }
    if (head < 0) throw new Error('No heading row found. Use the template’s headings: Description, Unit, Qty, Supply rate, Installation rate.');
    var lines = [], skipped = 0, blankQty = 0, oddUnits = {};
    grid.slice(head + 1).forEach(function (row) {
      var desc = clean(row[map.desc]); if (!desc) { if (row.some(function (c) { return clean(c); })) skipped++; return; }
      if (/^(total|grand total|sub ?total|g\.?total)/i.test(desc)) { skipped++; return; }
      var u0 = clean(row[map.unit]).toLowerCase(), unit = XL.UNITS.indexOf(u0) >= 0 ? u0 : UNIT_ALIAS[u0] || (u0 || 'nos');
      if (XL.UNITS.indexOf(unit) < 0) oddUnits[unit] = 1;
      var q = clean(row[map.qty]), qty = /^(r\.?\s*a\.?|rate\s*only)$/i.test(q) ? '' : q ? String(number(q)) : '';
      if (!q) blankQty++;
      lines.push({ desc: desc, unit: unit, qty: qty === '0' ? '' : qty, srate: map.srate !== undefined ? String(number(row[map.srate])) : '', irate: map.irate !== undefined ? String(number(row[map.irate])) : '' });
    });
    if (!lines.length) throw new Error('The file has a heading row but no work-order lines under it.');
    return { lines: lines, skipped: skipped, blankQty: blankQty, oddUnits: Object.keys(oddUnits) };
  };
  XL.workOrderTemplate = function (site, lines) {
    var rows = [['Sl no', 'Description', 'Unit', 'Qty', 'Supply rate', 'Installation rate']].concat((lines || []).map(function (l, i) { return [i + 1, l.desc || '', l.unit || '', l.qty === '' || l.qty == null ? 'RA' : Number(l.qty), l.srate === '' ? '' : Number(l.srate), l.irate === '' ? '' : Number(l.irate)]; }));
    var last = 1000;
    return XL.write([
      { name: 'Work order', header: true, widths: [8, 60, 10, 12, 14, 18], rows: rows, validations: [
        { type: 'list', ref: 'C2:C' + last, f: '"' + XL.UNITS.join(',') + '"', title: 'Unit', prompt: 'Pick the unit from the list', error: 'Choose one of: ' + XL.UNITS.join(', ') },
        { type: 'decimal', op: 'greaterThanOrEqual', ref: 'E2:F' + last, f: '0', title: 'Rate', prompt: 'Rate per unit, in rupees', error: 'Type a rate of 0 or more' }
      ] },
      { name: 'How to fill', wrap: true, widths: [100], rows: [['How to fill the work order' + (site ? ' — ' + site : '')], ['One row per line of the client’s work order, in their order.'], ['Unit: pick from the drop-down (' + XL.UNITS.join(', ') + ').'], ['Qty: the quantity the client agreed. Type RA for a rate-only line.'], ['Supply rate and Installation rate: per unit, in rupees, without GST.'], ['Do not change the headings in row 1. A Total row is ignored.'], ['Save as .xlsx and upload it on the work order screen. If lines are already there you are asked whether to replace them or add these after them.']] }
    ]);
  };

  /* Offer a file to the viewer: through the page's downloads capability when it runs inside Claude,
     otherwise as an ordinary browser download. */
  XL.save = async function (filename, blob) {
    try { var dl = G.claude && G.claude.use ? await G.claude.use('downloads') : null; if (dl) { await dl.save({ filename: filename, data: blob }); return 'saved'; } } catch (e) { if (e && e.code === 'declined') return 'declined'; if (e && e.code && e.code !== 'unavailable' && e.code !== 'not_granted') throw new Error(e.message || 'The download did not go through'); }
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000); return 'saved';
  };

export { XL };
export default G.XL;
