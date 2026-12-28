#!/usr/bin/env node
'use strict';
/**
 * A site's material received before the system, recorded the way the system
 * records material: indented on a PRN against the BOQ, sent on a challan,
 * signed for at the site — so the BOQ balance, the PRN's "received",
 * reconciliation and RA billing count it like anything delivered later.
 *
 * The sheet: SL No, Description, Unit, Qty, and a make column (blank is
 * GENERAL). Its quantities are everything received at the site so far.
 *
 *   an item on the site's BOQ   → one PRN (Opening), its BOQ lines in order,
 *                                 and one challan from the branch's central
 *                                 store to the site, signed for in full. The
 *                                 store records holding it the same day, so
 *                                 its own count (taken without it) is untouched:
 *                                 its history reads "held, sent to the site".
 *   any other item               → the site's stock, outside the BOQ
 *                                 (consumables, tools, safety, site office).
 *
 * Pass 1 — the review (changes nothing):
 *   node scripts/siteOpening.js <sheet.xlsx> --boq BOQ/26-27/0006 --date 2026-12-12
 * writes site-opening-review.xlsx: every line, the item it matched and how,
 * whether it is on the BOQ, where it goes, what needs a decision, and the
 * nearest items for a line that matched nothing. Fill the two last columns:
 *   Use item   — an item's code or its exact name, NEW (the master's item if it
 *                has one by this name, else added as a consumable) or SKIP;
 *                blank keeps the match; several with | between: the one on the BOQ
 *   Use qty    — the quantity in the item's own unit, where the sheet's
 *                unit is not the item's (or OK to keep the sheet's number)
 *
 * With --map and nothing left to decide it asks for a typed LOAD and records it.
 * Pass 2 without the question (one transaction; the BOQ must be locked):
 *   node scripts/siteOpening.js <sheet.xlsx> --boq BOQ/26-27/0006 --date 2026-12-12 \
 *     --map site-opening-review.xlsx --confirm OPEN-<database>
 */
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const XLSX = require('xlsx');
const { pool, one, many, run, tx } = require('../src/config/db');
const env = require('../src/config/env');
const { normKey, sortKey } = require('../src/lib/normKey');
const { nextDocNo } = require('../src/lib/docNo');
const { log } = require('../src/lib/audit');

const GENERAL = 'GENERAL';
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const ask = (q) => new Promise((ok) => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); let said = ''; rl.on('close', () => ok(said)); rl.question(q, (a) => { said = a.trim(); rl.close(); }); });
const say = (s = '') => process.stdout.write(`${s}\n`);
const r3 = (n) => Math.round(n * 1000) / 1000;
const clean = (s) => String(s ?? '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
const compact = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

// a name in the same words however it is written: 4cx25sqmm AL AR Cables is
// 4C X 25 SQ MM ALUMINIUM AR CABLE; XLPE is left out, as the master leaves it
function words(s) {
  let t = clean(s).toUpperCase().replace(/[’‘`]/g, "'").replace(/''|"/g, '"');
  t = t.replace(/\bXLPE\b/g, ' ').replace(/\bCABLES\b/g, 'CABLE').replace(/\bAL\b/g, 'ALUMINIUM')
    .replace(/\bCU\b(?=.*AR CABLE)/g, 'COPPER')
    .replace(/SQ\.?\s*MM/g, ' SQMM ').replace(/(\d)\s*C\s*X\s*/g, '$1C X ').replace(/(\d)\s*X\s*(\d)/g, '$1 X $2')
    .replace(/(\d)\s*(MM)\b/g, '$1$2').replace(/FASTNERS?/g, 'FASTENERS').replace(/BOULT/g, 'BOLT')
    .replace(/\bSPRIT\b/g, 'SPIRIT').replace(/SQUIRE/g, 'SQUARE').replace(/\bPLUM\b/g, 'PLUMB');
  return t.replace(/[^A-Z0-9.]+/g, ' ').trim().split(' ').filter(Boolean);
}
const wordKey = (s) => words(s).join(' ');
const bagKey = (s) => words(s).slice().sort().join(' ');
function likeness(a, b) {
  const x = new Set(words(a)); const y = new Set(words(b));
  let c = 0; x.forEach((w) => { if (y.has(w)) c += 1; });
  return (2 * c) / ((x.size + y.size) || 1);
}
// units: NO's / Nos / N, MTRS / m, Kgs, Ltrs, Pkts, Pairs
const UNIT_ALIAS = { '': 'no', n: 'no', m: 'mtr', meter: 'mtr', metre: 'mtr', mt: 'mtr', kgs: 'kg', ltrs: 'ltr', pr: 'pair', pkts: 'pkt' };
const unitKey = (s) => { const k = String(s ?? '').toLowerCase().replace(/[^a-z]/g, '').replace(/s$/, ''); return UNIT_ALIAS[k] ?? k; };
function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j += 1) d[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return d[a.length][b.length];
}
const NO_MAKE = new Set(['', '-', '--', 'na', 'nil', 'none', 'reputed', 'any', 'consumable', 'consumables']);

function readSheet(file) {
  const wb = XLSX.readFile(file);
  const ws = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null });
  const hi = rows.findIndex((r) => r.some((c) => /desc/i.test(String(c ?? ''))) && r.some((c) => /qty|quantity/i.test(String(c ?? ''))));
  if (hi < 0) throw new Error('no header row with Description and Qty');
  const h = rows[hi].map((c) => clean(c));
  const col = (re) => h.findIndex((x) => re.test(x));
  const cSl = col(/^(sl|s\.?\s*no|sr)/i); const cDesc = col(/desc/i); const cUnit = col(/unit|uom/i); const cQty = col(/qty|quantity/i);
  let cMake = col(/make|brand/i);
  if (cMake < 0) { // the first column after Qty that holds names
    for (let c = cQty + 1; c < h.length && cMake < 0; c += 1) {
      if (rows.slice(hi + 1).filter((r) => typeof r[c] === 'string' && clean(r[c])).length >= 5) cMake = c;
    }
  }
  return rows.slice(hi + 1).filter((r) => clean(r[cDesc])).map((r, i) => {
    const raw = r[cQty];
    const qty = Number(String(raw ?? '').replace(/[^0-9.\-]/g, ''));
    return { sl: r[cSl] ?? i + 1, name: clean(r[cDesc]), unit: clean(r[cUnit]), qty: raw == null || raw === '' || !Number.isFinite(qty) ? null : r3(qty), make: cMake >= 0 ? clean(r[cMake]) : '' };
  });
}

function readMap(file) {
  const ws = XLSX.readFile(file).Sheets.Lines;
  if (!ws) throw new Error(`${file} has no "Lines" sheet: use the review this script wrote`);
  const m = new Map();
  for (const r of XLSX.utils.sheet_to_json(ws, { defval: '' })) {
    m.set(String(r['SL No']), { use: clean(r['Use item']).toUpperCase(), qty: clean(r['Use qty']).toUpperCase() });
  }
  return m;
}

async function main() {
  const file = process.argv[2];
  const boqNo = arg('--boq');
  const date = arg('--date');
  const mapFile = arg('--map');
  const confirm = arg('--confirm');
  if (!file || !fs.existsSync(file) || !boqNo || !/^\d{4}-\d{2}-\d{2}$/.test(date || '')) {
    say('Usage: node scripts/siteOpening.js <sheet.xlsx> --boq BOQ/26-27/0006 --date YYYY-MM-DD [--map review.xlsx --confirm OPEN-<database>]');
    process.exit(2);
  }
  const dbName = env.db.database;

  const boq = await one(
    `SELECT b.id, b.doc_no, b.status, s.id AS site_id, s.name AS site_name, s.code AS site_code, s.branch_id
       FROM boqs b JOIN sites s ON s.id = b.site_id WHERE b.doc_no = ?`, [boqNo]);
  if (!boq) { say(`STOP: no BOQ numbered ${boqNo}.`); process.exit(2); }
  const store = await one(
    `SELECT id, name, code FROM sites WHERE site_type = 'STORE' AND branch_id = ? ORDER BY is_central DESC, id LIMIT 1`, [boq.branch_id]);
  if (!store) { say(`STOP: no central store in ${boq.site_name}'s branch.`); process.exit(2); }

  // the BOQ: each item's lines in order, what each can still take, its makes
  const boqLines = await many(
    `SELECT bl.id, bl.sno, bl.item_id, (bl.boq_qty + COALESCE(bl.var_qty, 0)) AS qty,
            (SELECT COALESCE(SUM(il.qty), 0) FROM indent_lines il JOIN indents i ON i.id = il.indent_id
              WHERE il.boq_line_id = bl.id AND i.status <> 'DRAFT') AS indented,
            (SELECT GROUP_CONCAT(mk.name ORDER BY m.pref SEPARATOR ', ') FROM boq_line_makes m JOIN makes mk ON mk.id = m.make_id
              WHERE m.boq_line_id = bl.id) AS makes,
            (SELECT GROUP_CONCAT(m.make_id) FROM boq_line_makes m WHERE m.boq_line_id = bl.id) AS make_ids
       FROM boq_lines bl WHERE bl.boq_id = ? ORDER BY bl.sno, bl.id`, [boq.id]);
  const onBoq = new Map();
  for (const l of boqLines) onBoq.set(Number(l.item_id), [...(onBoq.get(Number(l.item_id)) || []), l]);

  // the master
  const items = await many(
    `SELECT i.id, i.code, i.name, i.norm_key, i.item_type, i.std_rate, c.code AS cat, c.name AS cat_name, u.code AS unit
       FROM items i JOIN item_categories c ON c.id = i.category_id JOIN uoms u ON u.id = i.uom_id`);
  const byCode = new Map(items.map((i) => [i.code.toUpperCase(), i]));
  const byNorm = new Map(items.map((i) => [i.norm_key, i]));
  const byWords = new Map(); const byBag = new Map();
  for (const i of items) { if (!byWords.has(wordKey(i.name))) byWords.set(wordKey(i.name), i); if (!byBag.has(bagKey(i.name))) byBag.set(bagKey(i.name), i); }
  const boqItems = items.filter((i) => onBoq.has(Number(i.id)));
  const makes = await many(`SELECT id, name FROM makes WHERE name REGEXP '[[:alnum:]]'`);
  const makeBy = new Map(makes.map((m) => [compact(m.name), m]));
  const findMake = (written) => {
    const k = compact(NO_MAKE.has(compact(written)) ? GENERAL : written);
    if (makeBy.has(k)) return makeBy.get(k);
    if (k.length >= 6) {
      for (const [mk, m] of makeBy) if (Math.abs(mk.length - k.length) <= 1 && editDistance(k, mk) <= 1) return m;
    }
    return null;
  };
  const uoms = await many(`SELECT u.id, u.code, COUNT(i.id) AS used FROM uoms u LEFT JOIN items i ON i.uom_id = u.id GROUP BY u.id ORDER BY used DESC`);
  const uomBy = new Map(); for (const u of uoms) if (!uomBy.has(unitKey(u.code))) uomBy.set(unitKey(u.code), u);
  const CONSUMABLE_CATS = new Set(['CNS', 'TLS', 'SAF']);

  const map = mapFile ? readMap(mapFile) : new Map();
  const sheet = readSheet(file);
  const lines = [];
  for (const s of sheet) {
    const m = map.get(String(s.sl)) || { use: '', qty: '' };
    let it = null; let how = '';
    if (m.use && m.use !== 'NEW' && m.use !== 'SKIP') {
      // several, with | between: the one on this site's BOQ, else the first the master has
      const some = m.use.split('|').map(clean).filter(Boolean).map((u) => byCode.get(u) || byNorm.get(normKey(u))).filter(Boolean);
      it = some.find((x) => onBoq.has(Number(x.id))) || some[0]; how = it ? 'chosen' : `no item ${m.use}`;
    } else if (!m.use || m.use === 'NEW') {
      it = byNorm.get(normKey(s.name)); how = it ? 'same name' : '';
      if (!it) { it = byWords.get(wordKey(s.name)); how = it ? 'same words' : ''; }
      if (!it) { it = byBag.get(bagKey(s.name)); how = it ? 'same words, other order' : ''; }
    }
    const near = it || m.use ? '' : [
      ...boqItems.map((i) => [i, likeness(s.name, i.name), 'BOQ']).sort((a, b) => b[1] - a[1]).slice(0, 3),
      ...items.map((i) => [i, likeness(s.name, i.name), '']).sort((a, b) => b[1] - a[1]).slice(0, 3),
    ].filter(([, v]) => v >= 0.4).map(([i, v, w]) => `${i.code} ${i.name}${w ? ' (on the BOQ)' : ''}`).filter((v, k, a) => a.indexOf(v) === k).join(' | ');
    const make = findMake(s.make);
    const unitClash = it && unitKey(s.unit) && unitKey(s.unit) !== unitKey(it.unit);
    const useQty = m.qty && m.qty !== 'OK' ? Number(m.qty) : null;
    const qty = useQty != null && Number.isFinite(useQty) ? r3(useQty) : s.qty;
    const bl = it ? onBoq.get(Number(it.id)) : null;
    let goes; const need = [];
    if (m.use === 'SKIP') goes = 'left out';
    else if (!s.qty && useQty == null) { goes = 'left out'; need.push('no quantity'); }
    else if (m.use === 'NEW' && !it) goes = 'site stock (new consumable)';
    else if (!it) { goes = '?'; need.push(how.startsWith('no item') ? how : 'match an item, NEW or SKIP'); }
    else if (bl) goes = 'PRN + challan';
    else goes = CONSUMABLE_CATS.has(it.cat) || it.item_type === 'CONSUMABLE' ? 'site stock (consumable)' : 'site stock (not on the BOQ)';
    if (it && unitClash && !m.qty) need.push(`sheet says ${s.unit}, the item is in ${it.unit}: give Use qty in ${it.unit}, or OK`);
    const newMake = !make && s.make && !NO_MAKE.has(compact(s.make)) && goes !== 'left out' ? `new make "${s.make}" is added` : '';
    const makeNote = newMake || (bl && make && bl.some((l) => l.make_ids) && !bl.some((l) => String(l.make_ids || '').split(',').map(Number).includes(Number(make.id)))
      ? `the BOQ asks ${bl.map((l) => l.makes).filter(Boolean)[0]}` : '');
    lines.push({ ...s, it, how, near, make, makeName: make ? make.name : (NO_MAKE.has(compact(s.make)) ? GENERAL : s.make), qty, goes, need, makeNote, bl, use: m.use, unitClash });
  }

  // the review workbook
  const wb = XLSX.utils.book_new();
  const head = ['SL No', 'Description', 'Unit', 'Qty', 'Make', 'Item code', 'Item', 'Item unit', 'How matched', 'BOQ line(s)', 'Goes to', 'Needs', 'Note', 'Nearest items', 'Use item', 'Use qty'];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([head, ...lines.map((l) => [
    l.sl, l.name, l.unit, l.qty, l.makeName, l.it?.code || '', l.it?.name || '', l.it?.unit || '', l.how,
    l.bl ? l.bl.map((b) => b.sno).join(', ') : '', l.goes, l.need.join('; '), l.makeNote, l.near, l.use, map.get(String(l.sl))?.qty || '',
  ])]), 'Lines');
  const counts = (g) => lines.filter((l) => l.goes === g).length;
  const review = path.resolve('site-opening-review.xlsx');
  XLSX.writeFile(wb, review);

  const open = lines.filter((l) => l.need.length && l.goes !== 'left out');
  say(`Database: ${dbName} on ${env.db.host}`);
  say(`${boq.site_name} · ${boq.doc_no} (${boq.status}) · from ${store.name} · as on ${date}`);
  say(`${lines.length} lines: PRN + challan ${counts('PRN + challan')} · site stock ${counts('site stock (consumable)') + counts('site stock (new consumable)')} consumables`
    + ` + ${counts('site stock (not on the BOQ)')} other items not on the BOQ · left out ${counts('left out')} · to decide ${counts('?')}`);
  say(`Matched: same name ${lines.filter((l) => l.how === 'same name').length} · same words ${lines.filter((l) => l.how.startsWith('same words')).length} · chosen ${lines.filter((l) => l.how === 'chosen').length}`);
  say(`Lines that need a decision: ${open.length}${open.length ? ` (sheet SL ${open.slice(0, 25).map((l) => l.sl).join(', ')}${open.length > 25 ? ' …' : ''})` : ''}`);
  const offMake = lines.filter((l) => l.makeNote.startsWith('the BOQ'));
  if (offMake.length) say(`Received in a make the BOQ does not list: ${offMake.length} lines (see Note)`);
  const newMakes = [...new Set(lines.filter((l) => l.makeNote.startsWith('new make')).map((l) => l.makeName))];
  if (newMakes.length) say(`New makes for the master: ${newMakes.join(', ')}`);
  // what the system already has at this site: a sheet of everything received would count it twice
  const [before, prior] = await Promise.all([
    one(`SELECT COUNT(*) AS n, COUNT(DISTINCT item_id) AS items FROM stock_movements WHERE site_id = ? AND qty > 0`, [boq.site_id]),
    many(`SELECT doc_no, dc_date, status FROM delivery_challans WHERE to_site_id = ? AND status <> 'CANCELLED' ORDER BY dc_date, id LIMIT 30`, [boq.site_id]),
  ]);
  if (Number(before.n) || prior.length) {
    say(`ALREADY IN THE SYSTEM at this site: ${before.items} items received${prior.length ? `, challans ${prior.map((d) => `${d.doc_no} (${String(d.dc_date).slice(0, 10)}, ${d.status})`).join(', ')}` : ''}. If the sheet counts them too, they would be added twice.`);
  } else say('Nothing is recorded at this site yet, so nothing is counted twice.');
  if (open.length) {
    say('');
    for (const l of open) say(`SL ${l.sl} | ${l.name} | ${l.unit} ${l.qty} | ${l.makeName} | ${l.need.join('; ')}${l.near ? `\n     nearest: ${l.near}` : ''}`);
    say('');
  }
  // a line that was decided by hand and misses the BOQ, though the BOQ has something very like it
  const doubt = lines.filter((l) => l.use && l.use !== 'SKIP' && !l.bl && l.goes !== 'left out').map((l) => [l, boqItems.map((i) => [i, likeness(l.name, i.name)]).sort((a, b) => b[1] - a[1])[0]]).filter(([, b]) => b && b[1] >= 0.7);
  if (doubt.length) {
    say('\nCHECK: these go to the site stock outside the BOQ, but the BOQ has an item much like them:');
    for (const [l, b] of doubt) say(`     SL ${l.sl} ${l.name} (${l.unit} ${l.qty})  ~  ${b[0].code} ${b[0].name}`);
    say('');
  }
  say(`The review is in ${review}`);
  say('');

  const word = `OPEN-${dbName}`;
  let go = confirm === word;
  if (!go && mapFile && !open.length && boq.status === 'LOCKED') {
    const again = Number(before.n) || prior.length ? 'LOAD ON TOP' : 'LOAD';
    go = await ask(`Type ${again} to record all of it at ${boq.site_name}, or press Enter to stop: `) === again;
  }
  if (!go) {
    say('Nothing was changed. This was the review.');
    if (boq.status !== 'LOCKED') say(`${boq.doc_no} is ${boq.status}: Planning locks it first (Lock BOQ on the site's page), then run this again.`);
    await pool.end(); return;
  }
  if (!['LOCKED'].includes(boq.status)) { say(`STOP: ${boq.doc_no} is ${boq.status}. A PRN stands on a locked BOQ: Planning locks it first (Lock BOQ on the site's page). Nothing was changed.`); process.exit(2); }
  if (open.length) { say(`STOP: ${open.length} lines still need a decision (see Needs in the review). Nothing was changed.`); process.exit(2); }
  const done = await one(`SELECT id FROM audit_log WHERE entity = 'SITE' AND entity_id = ? AND action = 'Opening at site' LIMIT 1`, [boq.site_id]);
  if (done) { say(`STOP: ${boq.site_name}'s opening is already recorded. Nothing was changed.`); process.exit(2); }

  const result = await tx(async (conn) => {
    // new makes and new consumable items first
    for (const l of lines) {
      if (l.goes === 'left out' || l.make) continue;
      await run(`INSERT IGNORE INTO makes (name) VALUES (?)`, [l.makeName], conn);
      l.make = await one(`SELECT id, name FROM makes WHERE name = ?`, [l.makeName], conn);
      makeBy.set(compact(l.makeName), l.make);
    }
    const cns = await one(`SELECT id, code FROM item_categories WHERE code = 'CNS'`, [], conn);
    for (const l of lines.filter((x) => x.goes === 'site stock (new consumable)')) {
      const k = normKey(l.name);
      const have = await one(`SELECT id, code, name FROM items WHERE norm_key = ?`, [k], conn);
      if (have) { l.it = have; continue; }
      let u = uomBy.get(unitKey(l.unit));
      if (!u) {
        const name = unitKey(l.unit).charAt(0).toUpperCase() + unitKey(l.unit).slice(1);
        const r = await run(`INSERT INTO uoms (code, name) VALUES (?, ?)`, [name, name], conn);
        u = { id: r.insertId, code: name }; uomBy.set(unitKey(l.unit), u);
      }
      await run(`INSERT INTO item_code_counters (category_code, last_no) VALUES (?, 0) ON DUPLICATE KEY UPDATE last_no = last_no`, [cns.code], conn);
      const ctr = await one(`SELECT last_no FROM item_code_counters WHERE category_code = ? FOR UPDATE`, [cns.code], conn);
      const used = await one(`SELECT COALESCE(MAX(CAST(SUBSTRING(code, ?) AS UNSIGNED)), 0) AS n FROM items WHERE code LIKE ?`, [cns.code.length + 2, `${cns.code}-%`], conn);
      const next = Math.max(Number(ctr.last_no), Number(used.n)) + 1;
      await run(`UPDATE item_code_counters SET last_no = ? WHERE category_code = ?`, [next, cns.code], conn);
      const code = `${cns.code}-${String(next).padStart(4, '0')}`;
      const r = await run(
        `INSERT INTO items (code, name, norm_key, sort_key, category_id, uom_id, item_type, gst_rate, std_rate) VALUES (?, ?, ?, ?, ?, ?, 'CONSUMABLE', 18, 0)`,
        [code, l.name, k, sortKey(l.name), cns.id, u.id], conn);
      l.it = { id: r.insertId, code, name: l.name };
    }
    for (const l of lines) {
      if (l.it && l.make) await run(`INSERT IGNORE INTO item_makes (item_id, make_id) VALUES (?, ?)`, [l.it.id, l.make.id], conn);
    }

    // the rate a store would stamp: its own for the item and make, else the item's anywhere, else the standard rate
    const rateOf = async (itemId, makeId) => {
      const r = await one(
        `SELECT rate FROM stock_movements WHERE item_id = ? AND rate > 0
          ORDER BY (site_id = ?) DESC, (make_id <=> ?) DESC, moved_on DESC, id DESC LIMIT 1`, [itemId, store.id, makeId], conn);
      if (r) return Number(r.rate);
      const s = await one(`SELECT std_rate FROM items WHERE id = ?`, [itemId], conn);
      return Number(s?.std_rate || 0);
    };

    // the PRN and the challan, for the BOQ items
    const toPrn = lines.filter((l) => l.goes === 'PRN + challan');
    let prnNo = null; let dcNo = null; let value = 0;
    if (toPrn.length) {
      prnNo = await nextDocNo(conn, 'PRN', date);
      const ind = await run(
        `INSERT INTO indents (doc_no, site_id, branch_id, boq_id, indent_date, status, raised_by) VALUES (?, ?, ?, ?, ?, 'APPROVED', NULL)`,
        [prnNo, boq.site_id, boq.branch_id, boq.id, date], conn);
      const note = `Opening: material received at the site before the system, from ${path.basename(file)}`;
      await run(`INSERT INTO indent_events (indent_id, action, user_id, note) VALUES (?, 'APPROVED', NULL, ?)`, [ind.insertId, note], conn);
      // its approval, as every PRN has one: signed at one level, as an opening
      const ch = await run(
        `INSERT INTO approval_chains (doc_type, doc_id, doc_no, branch_id, site_id, levels, level, status, level1_at, waiting_since)
         VALUES ('PRN', ?, ?, ?, ?, 1, 1, 'APPROVED', ?, ?)`,
        [ind.insertId, prnNo, boq.branch_id, boq.site_id, `${date} 00:00:00`, `${date} 00:00:00`], conn);
      await run(`INSERT INTO approval_chain_events (chain_id, level, action, user_id, note) VALUES (?, 1, 'APPROVED', NULL, ?)`, [ch.insertId, note], conn);
      dcNo = await nextDocNo(conn, 'DC', date);
      const dc = await run(
        `INSERT INTO delivery_challans (doc_no, branch_id, from_site_id, to_site_id, dc_date, status, note, dispatched_at)
         VALUES (?, ?, ?, ?, ?, 'ACKNOWLEDGED', ?, ?)`,
        [dcNo, boq.branch_id, store.id, boq.site_id, date, `${note}; PRN ${prnNo}`, `${date} 00:00:00`], conn);
      const ack = await run(`INSERT INTO dc_acknowledgements (dc_id, ack_date, note) VALUES (?, ?, ?)`, [dc.insertId, date, note], conn);
      // one challan line per item and make; the PRN lines fill the BOQ lines in order
      const byItemMake = new Map();
      for (const l of toPrn) {
        const k = `${l.it.id}|${l.make.id}`;
        byItemMake.set(k, { ...(byItemMake.get(k) || { it: l.it, make: l.make, qty: 0, unitId: null }), qty: r3((byItemMake.get(k)?.qty || 0) + l.qty) });
      }
      // the PRN: one line per BOQ line (a PRN holds a BOQ line once), the item's
      // makes added together; the line names the make most of it came in, and
      // the challan below keeps every make as received
      const byItem = new Map();
      for (const g of byItemMake.values()) {
        const k = Number(g.it.id);
        const e = byItem.get(k) || { it: g.it, qty: 0, make: g.make, top: 0 };
        e.qty = r3(e.qty + g.qty);
        if (g.qty > e.top) { e.make = g.make; e.top = g.qty; }
        byItem.set(k, e);
      }
      const left = new Map(boqLines.map((b) => [b.id, Math.max(0, r3(Number(b.qty) - Number(b.indented)))]));
      for (const g of byItem.values()) {
        const bls = onBoq.get(Number(g.it.id));
        let rest = g.qty;
        const parts = [];
        bls.forEach((b, k) => {
          if (rest <= 0) return;
          const take = k === bls.length - 1 ? rest : Math.min(rest, left.get(b.id));
          if (take <= 0) return;
          const over = Math.max(0, r3(take - left.get(b.id)));
          left.set(b.id, Math.max(0, r3(left.get(b.id) - take)));
          parts.push({ b, take, over }); rest = r3(rest - take);
        });
        for (const p of parts) {
          await run(`INSERT INTO indent_lines (indent_id, boq_line_id, item_id, make_id, qty, over_qty, remark) VALUES (?, ?, ?, ?, ?, ?, 'Opening')`,
            [ind.insertId, p.b.id, g.it.id, g.make.id, p.take, p.over], conn);
        }
      }
      // the challan: one line per item and make, as received
      for (const g of byItemMake.values()) {
        const rate = await rateOf(g.it.id, g.make.id);
        const uom = await one(`SELECT uom_id FROM items WHERE id = ?`, [g.it.id], conn);
        const dl = await run(`INSERT INTO delivery_challan_lines (dc_id, item_id, make_id, uom_id, qty, rate, remark) VALUES (?, ?, ?, ?, ?, ?, 'Opening')`,
          [dc.insertId, g.it.id, g.make.id, uom.uom_id, g.qty, rate], conn);
        await run(`INSERT INTO dc_line_indents (dc_line_id, indent_id, qty) VALUES (?, ?, ?)`, [dl.insertId, ind.insertId, g.qty], conn);
        await run(`INSERT INTO dc_acknowledgement_lines (ack_id, dc_line_id, qty) VALUES (?, ?, ?)`, [ack.insertId, dl.insertId, g.qty], conn);
        const mv = (siteId, qty, kind, refType, refId) => run(
          `INSERT INTO stock_movements (site_id, item_id, make_id, qty, rate, kind, ref_type, ref_id, ref_no, moved_on) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [siteId, g.it.id, g.make.id, qty, rate, kind, refType, refId, refType === 'DC' ? dcNo : dcNo, date], conn);
        await mv(store.id, g.qty, 'OPENING', 'OPENING', store.id);   // the store held it…
        await mv(store.id, -g.qty, 'DC_OUT', 'DC', dc.insertId);     // …and sent it
        await mv(boq.site_id, g.qty, 'DC_IN', 'DC', dc.insertId);    // the site signed for it
        value += g.qty * rate;
      }
      await log(conn, { entity: 'PRN', entityId: ind.insertId, docNo: prnNo, action: 'Opening', detail: note, user: null });
      await log(conn, { entity: 'DC', entityId: dc.insertId, docNo: dcNo, action: 'Opening', detail: `${byItemMake.size} lines received at ${boq.site_name}`, user: null });
    }
    // everything else: the site's stock, outside the BOQ
    const toStock = lines.filter((l) => l.goes.startsWith('site stock'));
    for (const l of toStock) {
      const rate = await rateOf(l.it.id, l.make.id);
      await run(
        `INSERT INTO stock_movements (site_id, item_id, make_id, qty, rate, kind, ref_type, ref_id, ref_no, moved_on) VALUES (?, ?, ?, ?, ?, 'OPENING', 'OPENING', ?, ?, ?)`,
        [boq.site_id, l.it.id, l.make.id, l.qty, rate, boq.site_id, `OPENING/${boq.site_code}`, date], conn);
    }
    await log(conn, { entity: 'SITE', entityId: boq.site_id, docNo: boq.site_code, action: 'Opening at site',
      detail: `${toPrn.length} lines on ${prnNo || 'no PRN'} / ${dcNo || 'no challan'}, ${toStock.length} lines to site stock, from ${path.basename(file)} as on ${date}`, user: null });
    return { prnNo, dcNo, prn: toPrn.length, stock: toStock.length, value };
  });
  say(`Done: ${result.prn} lines indented and received on ${result.prnNo} / ${result.dcNo}; ${result.stock} lines into ${boq.site_name}'s stock.`);
  await pool.end();
}

main().catch(async (e) => { say(`STOPPED, nothing was changed: ${e.message}`); await pool.end().catch(() => {}); process.exit(1); });
