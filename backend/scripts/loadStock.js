#!/usr/bin/env node
'use strict';
/**
 * Opening stock from the stock sheet (AJPS_STOCK_LIST.xlsx), one tab per
 * central store: "Hyd …" → Hyderabad, "Bng …"/"Beng …" → Bengaluru, "Pune" → Pune.
 *
 * The sheet: SR No, Product Name, UOM, Product Type, Category, Sub-Category,
 * GST %, then pairs of Make / Stock (up to eight), and a rate — one "Rates"
 * column for the item, or a "Rate" column after a make's stock (Pune).
 *
 * Every make is kept as it is written: stock of one make is a different
 * thing from stock of another. "-", blank, "NA" and "REPUTED" are GENERAL,
 * the make of an item that comes in no particular make.
 *
 * Item names are matched to the item master the way the master guards
 * duplicates (case, spacing, punctuation). A cable written "… XLPE COPPER AR
 * CABLE" is the master's "… COPPER AR CABLE". A name the master does not have
 * is added to it, with a category from its name (or the sheet's category),
 * the sheet's unit, and its rate as the standard rate. A make the master does
 * not have is added. Rate: the make's own rate, else the item's, else the
 * same item's rate on another tab, else 0.
 *
 * Each stock line goes in as one OPENING movement into its store, on the
 * date given, the way stock always goes in. It refuses to load into a store
 * that already holds anything, so it can never double a shelf.
 *
 *   preview (changes nothing; writes opening-stock-review.csv):
 *     node scripts/loadStock.js <file.xlsx> --date 2026-12-12
 *   load:
 *     node scripts/loadStock.js <file.xlsx> --date 2026-12-12 --confirm LOAD-<database>
 *
 * A corrected sheet replaces the stores' count (--replace): the opening
 * entries this loader wrote (ref OPENING/<store code>) are taken out and the
 * sheet goes in instead; everything that happened since stays. It stops if a
 * make would be left below zero. An item that now has makes and holds no
 * GENERAL anywhere (nor on a BOQ or PRN) no longer offers GENERAL.
 *     node scripts/loadStock.js <file.xlsx> --date 2026-12-12 --replace
 *     node scripts/loadStock.js <file.xlsx> --date 2026-12-12 --replace --confirm REPLACE-<database>
 */
const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');
const mysql = require('mysql2/promise');
const env = require('../src/config/env');
const { normKey, sortKey } = require('../src/lib/normKey');

const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const say = (s = '') => process.stdout.write(`${s}\n`);
const pad = (s, n) => String(s).padEnd(n);
const money = (n) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const r3 = (n) => Math.round(n * 1000) / 1000;

// a make's name without spaces or punctuation: POLYCAB is POLY CAB,
// Power Flex is Powerflex, NEPTUNE BALS is NEPTUNE-BALS
const compact = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j += 1) d[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return d[a.length][b.length];
}
const GENERAL = 'GENERAL';
const NO_MAKE = new Set(['', '-', '--', 'na', 'n a', 'nil', 'none', 'reputed', 'any']);
const STORE_OF = [[/^hyd/i, 'Hyderabad'], [/^(bng|beng|blr|bang)/i, 'Bengaluru'], [/^pune/i, 'Pune']];

// a new item's category: from what it is called first, then the sheet's category
function categoryFor(name, sheetCat, type) {
  const n = name.toUpperCase();
  const c = String(sheetCat || '').toUpperCase();
  if (/AR CABLE|ARMOURED/.test(n)) return 'ARM';
  if (/EARTH/.test(n)) return 'EAR';
  if (/PLUG TOP|INDUSTRIAL SOCKET/.test(n)) return 'ISK';
  if (/HOLESAW|DRILL|HAMMERING|\bBIT\b|STEP (FRP )?LADDER|PLUMB|MEASUREMENT|CRIMP|CRIPP|SPANNER|PLIER|PLYER|SCREW DRIVER/.test(n)) return 'TLS';
  if (/USB|REGULAT/.test(n)) return 'SWS';
  if (/GLAND|\bLUGS?\b/.test(n)) return 'CTM';
  if (/RCCB/.test(n)) return 'RCC';
  if (/RCBO/.test(n)) return 'RCB';
  if (/ISOLATOR/.test(n)) return 'ISO';
  if (/\bMCB\b/.test(n) && !/TEMPORARY/.test(n)) return 'MCB';
  if (/FIRE |BUCKET|MASK|MAT\b|CAUTION|FACESHEILD|FACESHIELD|HELMET|GLOVE/.test(n)) return 'SAF';
  if (/TEMPORARY/.test(n) || /TEMPORARY/.test(c)) return 'CNS';
  if (/(FLX|FLEX)\b|FLX\.|FLEX\./.test(n) && /CABLE/.test(n)) return 'FLC';
  if (/RACEWAY/.test(n)) return 'RWY';
  if (/TRAY|BEND|CLAMP|COUPLER|REDUCER|\bTEE\b|CROSS/.test(n)) return 'CTR';
  if (/FLOOR (MOUNTING |JUNCTION )?BOX|JUNCTION BOX|FLOOR BOX|\bESB\b/.test(n)) return 'JBX';
  if (/ANGLE|BASE PLATE|CHANNEL/.test(n)) return 'SUP';
  if (/SENSOR/.test(n) || /SENSOR|LMS|LIGHT/.test(c)) return 'LIT';
  if (/SOCKET|SWITCH|FRAME|PLATE/.test(n)) return 'SWS';
  if (/\bDB\b|PANEL|LINK/.test(n)) return 'DBM';
  if (/ADAPTOR|CONDUIT|PVC/.test(n) || /CONDUIT/.test(c)) return 'CDT';
  if (/BOLT|NUT\b|TAPE|BRUSH|TRUNK BOX/.test(n)) return 'CNS';
  if (/WIRE/.test(n) && /FLEXIBLE/.test(c)) return 'FLW';
  if (/TOOLS?/.test(c)) return type === 'CONSUMABLE' ? 'CNS' : 'TLS';
  if (/SAFETY/.test(c)) return 'SAF';
  return 'CNS';
}

function readSheet(ws) {
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null });
  const h = (rows[0] || []).map((x) => (x == null ? '' : String(x).trim()));
  const pairs = [];
  h.forEach((x, i) => { if (/^make/i.test(x)) pairs.push({ make: i, stock: i + 1, rate: /^rate$/i.test(h[i + 2] || '') ? i + 2 : null }); });
  const itemRate = h.findIndex((x) => /^rates$/i.test(x));
  return { rows: rows.slice(1).filter((r) => r[1] != null && String(r[1]).trim()), pairs, itemRate };
}

async function main() {
  const file = process.argv[2];
  const date = arg('--date');
  const confirm = arg('--confirm');
  const replace = process.argv.includes('--replace');
  if (!file || !fs.existsSync(file)) { say('Usage: node scripts/loadStock.js <file.xlsx> --date YYYY-MM-DD [--confirm LOAD-<database>]'); process.exit(2); }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) { say('Give the opening date: --date 2026-12-12'); process.exit(2); }

  const db = await mysql.createConnection({ ...env.db });
  const dbName = env.db.database;
  const q = async (sql, p = []) => (await db.query(sql, p))[0];

  // the master as it is now
  const items = await q(`SELECT id, code, name, norm_key FROM items`);
  const byKey = new Map(items.map((i) => [i.norm_key, i]));
  const makes = await q(`SELECT id, name FROM makes`);
  const makeByKey = new Map();
  for (const m of makes) if (compact(m.name) && !NO_MAKE.has(normKey(m.name))) makeByKey.set(compact(m.name), m);
  // a make the sheet spells one letter off a master make is that
  // make (Rajinigandha is RAJNIGANDHA); shown in the preview
  const sameAs = new Map();     // sheet spelling → master make
  const looksLike = new Map();  // sheet spelling → master make it starts with (a part number after it?)
  const masterMake = (written) => {
    const k = compact(written);
    if (makeByKey.has(k)) return makeByKey.get(k);
    if (k.length >= 6) {
      let best = null; let bd = 2;
      for (const [mk, m] of makeByKey) {
        if (Math.abs(mk.length - k.length) > 1) continue;
        const dd = editDistance(k, mk);
        if (dd < bd) { bd = dd; best = m; }
      }
      if (best) { sameAs.set(written, best); makeByKey.set(k, best); return best; }
    }
    for (const [mk, m] of makeByKey) if (mk.length >= 4 && k.startsWith(mk) && k !== mk) { looksLike.set(written, m); break; }
    return null;
  };
  // units are written many ways (NO's, Nos, NO'S, MTRS, m): fold each onto the
  // unit the master uses most for it; a blank unit is a count
  const UNIT_ALIAS = { '': 'no', m: 'mtr', meter: 'mtr', metre: 'mtr', mt: 'mtr', bunle: 'bundle', pr: 'pair', kgs: 'kg' };
  const unitKey = (s) => { const k = String(s ?? '').toLowerCase().replace(/[^a-z]/g, '').replace(/s$/, ''); return UNIT_ALIAS[k] ?? k; };
  const uoms = await q(`SELECT u.id, u.code, COUNT(i.id) AS used FROM uoms u LEFT JOIN items i ON i.uom_id = u.id GROUP BY u.id ORDER BY used DESC, u.id`);
  const uomByKey = new Map();
  for (const u of uoms) if (!uomByKey.has(unitKey(u.code))) uomByKey.set(unitKey(u.code), u);
  const newUnits = new Map();   // unit key → name to add
  const cats = new Map((await q(`SELECT id, code, name FROM item_categories`)).map((c) => [c.code, c]));

  // the stores, one per tab
  const wb = XLSX.readFile(file);
  const tabs = [];
  for (const sn of wb.SheetNames) {
    const branch = STORE_OF.find(([re]) => re.test(sn.trim()))?.[1];
    if (!branch) { say(`Tab "${sn}" is not a store tab (Hyd / Bng / Pune) — left out.`); continue; }
    const [store] = await q(
      `SELECT s.id, s.name, s.code FROM sites s JOIN branches b ON b.id = s.branch_id
        WHERE s.site_type = 'STORE' AND b.name LIKE ? ORDER BY s.is_central DESC, s.id LIMIT 1`, [`%${branch.slice(0, 5)}%`]);
    if (!store) { say(`STOP: no store in the ${branch} branch for tab "${sn}". Nothing was changed.`); process.exit(2); }
    tabs.push({ sn, branch, store, ...readSheet(wb.Sheets[sn]) });
  }

  // an item's rate on any tab, for a tab that gives none
  const rateByName = new Map();
  for (const t of tabs) {
    if (t.itemRate < 0) continue;
    for (const r of t.rows) {
      const v = Number(r[t.itemRate]);
      if (v > 0 && !rateByName.has(normKey(r[1]))) rateByName.set(normKey(r[1]), v);
    }
  }

  const findItem = (name) => byKey.get(normKey(name))
    || byKey.get(normKey(String(name).replace(/\bXLPE\b/gi, ' ')));
  const newItems = new Map();   // normKey → { name, uom, cat, type, rate }
  const newMakes = new Map();   // normKey → name as written
  const lines = [];             // { tab, store, key, name, makeKey, makeName, qty, rate }

  for (const t of tabs) {
    for (const r of t.rows) {
      const name = String(r[1]).replace(/\s+/g, ' ').trim();
      for (const p of t.pairs) {
        const qty = Number(r[p.stock]);
        if (r[p.stock] == null || r[p.stock] === '' || !Number.isFinite(qty) || qty <= 0) continue;
        const own = p.rate != null && Number(r[p.rate]) > 0 ? Number(r[p.rate])
          : t.itemRate >= 0 && Number(r[t.itemRate]) > 0 ? Number(r[t.itemRate]) : null;
        const rate = own ?? rateByName.get(normKey(name)) ?? 0;
        const makeName = String(r[p.make] ?? '').replace(/\s+/g, ' ').trim();
        // no make written ("-", blank, REPUTED) is the make GENERAL
        const written = NO_MAKE.has(normKey(makeName)) ? GENERAL : makeName;
        const makeKey = compact(written);
        if (!masterMake(written) && !newMakes.has(makeKey)) newMakes.set(makeKey, written);
        const it = findItem(name);
        const key = it ? it.norm_key : normKey(name);
        if (!it && !newItems.has(key)) {
          const type = /consumable/i.test(String(r[3] || '')) ? 'CONSUMABLE' : 'BILLABLE';
          const uk = unitKey(r[2]);
          if (!uomByKey.has(uk) && !newUnits.has(uk)) newUnits.set(uk, uk.charAt(0).toUpperCase() + uk.slice(1));
          newItems.set(key, { name, uk, cat: categoryFor(name, r[4], type), type, rate, sheetCat: r[4] });
        }
        lines.push({ tab: t.sn, store: t.store, key, name, item: it, makeKey, makeName: written, qty: r3(qty), rate });
      }
    }
  }

  // the same item and make twice on one tab is one shelf: add them up
  const merged = new Map();
  for (const l of lines) {
    const k = `${l.store.id}|${l.key}|${l.makeKey || ''}`;
    const m = merged.get(k);
    if (m) { m.qty = r3(m.qty + l.qty); if (!m.rate && l.rate) m.rate = l.rate; } else merged.set(k, { ...l });
  }
  const shelf = [...merged.values()];

  // anything already on these shelves stops it
  const storeIds = [...new Set(tabs.map((t) => t.store.id))];
  const already = await q(`SELECT site_id, COUNT(*) AS n FROM stock_movements WHERE site_id IN (?) GROUP BY site_id`, [storeIds.length ? storeIds : [0]]);
  // with --replace: the count this loader wrote before, and what has moved since
  const counted = replace ? await q(
    `SELECT sm.id, sm.site_id, sm.qty, sm.rate FROM stock_movements sm JOIN sites s ON s.id = sm.site_id
      WHERE sm.site_id IN (?) AND sm.kind = 'OPENING' AND sm.ref_type = 'OPENING' AND sm.ref_no = CONCAT('OPENING/', s.code)`,
    [storeIds.length ? storeIds : [0]]) : [];
  const countedIds = new Set(counted.map((c) => Number(c.id)));
  const since = replace ? (await q(
    `SELECT sm.id, sm.site_id, sm.item_id, sm.make_id, sm.qty FROM stock_movements sm WHERE sm.site_id IN (?)`,
    [storeIds.length ? storeIds : [0]])).filter((m) => !countedIds.has(Number(m.id))) : [];
  const generalId = makeByKey.get(compact(GENERAL))?.id;
  const below = [];
  if (replace) {
    const bal = new Map();
    const add = (site, item, make, q) => { const k = `${site}|${item}|${make || 0}`; bal.set(k, r3((bal.get(k) || 0) + q)); };
    for (const m of since) add(m.site_id, m.item_id, m.make_id, Number(m.qty));
    for (const l of shelf) if (l.item) add(l.store.id, l.item.id, makeByKey.get(l.makeKey)?.id, l.qty);
    const names = new Map(items.map((i) => [Number(i.id), i.name]));
    const mkName = new Map([...makeByKey.values()].map((m) => [Number(m.id), m.name]));
    for (const [k, v] of bal) {
      if (v < -0.0005) { const [st, it, mk] = k.split('|').map(Number); below.push(`${tabs.find((t) => t.store.id === st)?.store.name} · ${names.get(it)} · ${mkName.get(mk) || 'no make'} ${v}`); }
    }
  }

  // the preview
  say(`Database: ${dbName} on ${env.db.host}   Opening date: ${date}`);
  say('');
  for (const t of tabs) {
    const mine = shelf.filter((l) => l.store.id === t.store.id);
    const has = already.find((a) => Number(a.site_id) === Number(t.store.id));
    const was = counted.filter((c) => Number(c.site_id) === Number(t.store.id));
    const moved = since.filter((m) => Number(m.site_id) === Number(t.store.id)).length;
    say(`${pad(t.sn, 12)} → ${t.store.name} (${t.store.code})${replace
      ? `   REPLACES the count: ${was.length} lines, ${money(was.reduce((x, c) => x + Number(c.qty) * Number(c.rate), 0))}; ${moved} movements since stay`
      : has ? `   ALREADY HOLDS ${has.n} movements` : ''}`);
    say(`   ${mine.length} stock lines, ${new Set(mine.map((l) => l.key)).size} items, ${money(mine.reduce((s, l) => s + l.qty * l.rate, 0))}`
      + `   (no rate: ${mine.filter((l) => !l.rate).length}, new items: ${mine.filter((l) => !l.item).length})`);
  }
  say('');
  say(`New items for the master: ${newItems.size}`);
  const byCat = {};
  for (const n of newItems.values()) byCat[n.cat] = (byCat[n.cat] || 0) + 1;
  say(`   by category: ${Object.entries(byCat).map(([c, n]) => `${cats.get(c)?.name || c} ${n}`).join(' · ')}`);
  if (sameAs.size) say(`Makes taken as the master's (spelt differently): ${[...sameAs].map(([w, m]) => `${w} → ${m.name}`).join(', ')}`);
  say(`New makes for the master: ${newMakes.size ? [...newMakes.values()].map((n) => (looksLike.has(n) ? `${n} (looks like ${looksLike.get(n).name} + a part number)` : n)).join(', ') : 'none'}`);
  if (newUnits.size) say(`New units for the master: ${[...newUnits.values()].join(', ')}`);
  const noRate = shelf.filter((l) => !l.rate);
  if (noRate.length) say(`Loading at ₹0 (no rate in the sheet): ${noRate.map((l) => `${l.name}${l.makeName ? ` [${l.makeName}]` : ''}`).join('; ')}`);
  say(`TOTAL: ${shelf.length} stock lines, ${money(shelf.reduce((s, l) => s + l.qty * l.rate, 0))}`);

  // the review file: every line, what it matched, and every new item's category
  const csv = [['Tab', 'Store', 'Item code', 'Item name', 'New item', 'Category', 'Unit', 'Make', 'Qty', 'Rate', 'Value']];
  for (const l of shelf) {
    const n = newItems.get(l.key);
    csv.push([l.tab, l.store.name, l.item?.code || '(new)', l.item?.name || l.name, n ? 'yes' : '',
      n ? (cats.get(n.cat)?.name || n.cat) : '', n ? (uomByKey.get(n.uk)?.code || newUnits.get(n.uk)) : '', l.makeName || '-', l.qty, l.rate, r3(l.qty * l.rate)]);
  }
  const out = path.resolve('opening-stock-review.csv');
  fs.writeFileSync(out, csv.map((r) => r.map((c) => (/[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : c)).join(',')).join('\n'));
  say(`Every line is in ${out}`);
  say('');

  if (already.length && !replace) { say('STOP: a store above already holds stock. Nothing was changed. (To put a corrected sheet in its place, add --replace.)'); process.exit(2); }
  if (below.length) { say(`STOP: replacing the count would leave these below zero (stock that moved since under another make):\n  ${below.join('\n  ')}\nNothing was changed.`); process.exit(2); }
  const word = `${replace ? 'REPLACE' : 'LOAD'}-${dbName}`;
  if (confirm !== word) {
    say('Nothing was changed. This was the preview.');
    say('To load, run exactly:');
    say(`  node scripts/loadStock.js "${file}" --date ${date}${replace ? ' --replace' : ''} --confirm ${word}`);
    await db.end(); return;
  }

  // the load: all or nothing
  await db.beginTransaction();
  try {
    if (replace && counted.length) {
      await db.query(`DELETE FROM stock_movements WHERE id IN (?)`, [counted.map((c) => c.id)]);
    }
    for (const [k, name] of newMakes) {
      await db.query(`INSERT IGNORE INTO makes (name) VALUES (?)`, [name]);
      const [m] = await q(`SELECT id, name FROM makes WHERE name = ?`, [name]);
      makeByKey.set(k, m);
    }
    for (const [uk, name] of newUnits) {
      const [r] = await db.query(`INSERT INTO uoms (code, name) VALUES (?, ?)`, [name, name]);
      uomByKey.set(uk, { id: r.insertId, code: name });
    }
    for (const [k, n] of newItems) {
      const cat = cats.get(n.cat);
      await db.query(`INSERT INTO item_code_counters (category_code, last_no) VALUES (?, 0) ON DUPLICATE KEY UPDATE last_no = last_no`, [cat.code]);
      const [ctr] = await q(`SELECT last_no FROM item_code_counters WHERE category_code = ? FOR UPDATE`, [cat.code]);
      // never reuse a code already in the master, even if the counter lags
      const [used] = await q(`SELECT COALESCE(MAX(CAST(SUBSTRING(code, ?) AS UNSIGNED)), 0) AS n FROM items WHERE code LIKE ?`, [cat.code.length + 2, `${cat.code}-%`]);
      const next = Math.max(Number(ctr.last_no), Number(used.n)) + 1;
      await db.query(`UPDATE item_code_counters SET last_no = ? WHERE category_code = ?`, [next, cat.code]);
      const code = `${cat.code}-${String(next).padStart(4, '0')}`;
      const [r] = await db.query(
        `INSERT INTO items (code, name, norm_key, sort_key, category_id, uom_id, item_type, gst_rate, std_rate)
         VALUES (?, ?, ?, ?, ?, ?, ?, 18, ?)`,
        [code, n.name, k, sortKey(n.name), cat.id, uomByKey.get(n.uk).id, n.type, n.rate || 0]);
      byKey.set(k, { id: r.insertId, code, name: n.name, norm_key: k });
    }
    let value = 0;
    for (const l of shelf) {
      const it = byKey.get(l.key);
      const mk = l.makeKey ? makeByKey.get(l.makeKey) : null;
      await db.query(
        `INSERT INTO stock_movements (site_id, item_id, make_id, qty, rate, kind, ref_type, ref_id, ref_no, moved_on)
         VALUES (?, ?, ?, ?, ?, 'OPENING', 'OPENING', ?, ?, ?)`,
        [l.store.id, it.id, mk?.id || null, l.qty, l.rate, l.store.id, `OPENING/${l.store.code}`, date]);
      if (mk) await db.query(`INSERT IGNORE INTO item_makes (item_id, make_id) VALUES (?, ?)`, [it.id, mk.id]);
      value += l.qty * l.rate;
    }
    // an item that now has real makes and holds no GENERAL anywhere — nor
    // asks for it on a BOQ or a PRN — stops offering GENERAL
    let dropped = 0;
    const gid = makeByKey.get(compact(GENERAL))?.id;
    if (replace && gid) {
      const ids = [...new Set(shelf.filter((l) => l.makeKey !== compact(GENERAL)).map((l) => byKey.get(l.key)?.id).filter(Boolean))];
      if (ids.length) {
        const [drop] = await db.query(
          `SELECT im.item_id FROM item_makes im
            WHERE im.make_id = ? AND im.item_id IN (?)
              AND (SELECT COUNT(*) FROM item_makes o WHERE o.item_id = im.item_id) > 1
              AND NOT EXISTS (SELECT 1 FROM stock_movements sm WHERE sm.item_id = im.item_id AND sm.make_id = im.make_id)
              AND NOT EXISTS (SELECT 1 FROM boq_line_makes bm JOIN boq_lines bl ON bl.id = bm.boq_line_id WHERE bl.item_id = im.item_id AND bm.make_id = im.make_id)
              AND NOT EXISTS (SELECT 1 FROM indent_lines il WHERE il.item_id = im.item_id AND il.make_id = im.make_id)`, [gid, ids]);
        if (drop.length) {
          const [r] = await db.query(`DELETE FROM item_makes WHERE make_id = ? AND item_id IN (?)`, [gid, drop.map((d) => d.item_id)]);
          dropped = r.affectedRows;
        }
      }
    }
    for (const t of tabs) {
      const mine = shelf.filter((l) => l.store.id === t.store.id);
      await db.query(
        `INSERT INTO audit_log (entity, entity_id, doc_no, action, detail, user_id) VALUES ('STORE', ?, ?, ?, ?, NULL)`,
        [t.store.id, `OPENING/${t.store.code}`, replace ? 'Opening stock replaced' : 'Opening stock',
          `${mine.length} lines, ${money(mine.reduce((s, l) => s + l.qty * l.rate, 0))}, from ${path.basename(file)} as on ${date}`]);
    }
    if (newItems.size || newMakes.size || newUnits.size) {
      await db.query(
        `INSERT INTO audit_log (entity, entity_id, doc_no, action, detail, user_id) VALUES ('SYSTEM', 0, NULL, 'Master from stock sheet', ?, NULL)`,
        [`${newItems.size} items, ${newMakes.size} makes and ${newUnits.size} units added from ${path.basename(file)}`]);
    }
    await db.commit();
    say(`Done: ${shelf.length} stock lines, ${money(value)}, ${replace ? 'now the count of' : 'into'} ${tabs.map((t) => t.store.name).join(', ')}. ${newItems.size} items and ${newMakes.size} makes added to the master.${replace ? ` ${dropped} items no longer offer GENERAL.` : ''}`);
  } catch (e) {
    await db.rollback();
    say(`STOPPED, nothing was changed: ${e.message}`);
    process.exit(1);
  }
  await db.end();
}

main().catch((e) => { say(`Failed: ${e.message}`); process.exit(1); });
