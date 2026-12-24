'use strict';
const router = require('express').Router();
const { z } = require('zod');
const { many, one, run, tx } = require('../config/db');
const { validate, wrap } = require('../middleware/validate');
const { normKey, sortKey } = require('../lib/normKey');
const { nextItemCode } = require('../lib/docNo');
const { log } = require('../lib/audit');
const { conflict, notFound } = require('../lib/errors');

/**
 * The item master. 2,600 items, so everything here is paged and
 * searched server-side — the client never holds the whole list.
 *
 * Adding to it is Store's job and nobody else's. Everyone else picks
 * from it, and raises a remark when something is missing.
 */

const SELECT_ITEM = `
  SELECT i.id, i.code, i.name, i.item_type, i.gst_rate, i.hsn, i.std_rate,
         i.opening_qty, i.status,
         c.id AS category_id, c.code AS category_code, c.name AS category_name,
         u.id AS uom_id, u.code AS uom,
         COALESCE(GROUP_CONCAT(mk.name ORDER BY mk.name SEPARATOR '|'), '') AS makes,
         COALESCE(GROUP_CONCAT(CONCAT(mk.id, ':', mk.name) ORDER BY mk.name SEPARATOR '|'), '') AS make_pairs
    FROM items i
    JOIN item_categories c ON c.id = i.category_id
    JOIN uoms u ON u.id = i.uom_id
    LEFT JOIN item_makes im ON im.item_id = i.id
    LEFT JOIN makes mk ON mk.id = im.make_id`;

const shape = (r) => ({
  id: r.id, code: r.code, name: r.name, type: r.item_type,
  uom: r.uom, uomId: r.uom_id,
  category: { id: r.category_id, code: r.category_code, name: r.category_name },
  gstRate: r.gst_rate, hsn: r.hsn, stdRate: r.std_rate, openingQty: r.opening_qty,
  status: r.status,
  makes: r.makes ? r.makes.split('|') : [],
  // the same makes with their ids, for choosing them in order of preference
  makeList: r.make_pairs ? r.make_pairs.split('|').map((p) => { const i = p.indexOf(':'); return { id: Number(p.slice(0, i)), name: p.slice(i + 1) }; }) : [],
});


/**
 * Every item has a make. An item that comes in no particular make is
 * GENERAL (a make typed as "-" is no make), so nothing is ever blank.
 */
const GENERAL = 'GENERAL';
const makesOrGeneral = (list) => {
  const real = (list || []).filter((m) => /[A-Za-z0-9]/.test(m));
  return real.length ? real : [GENERAL];
};

router.get('/',
  validate(z.object({
    q: z.string().trim().max(120).optional(),
    categoryId: z.coerce.number().int().positive().optional(),
    type: z.enum(['BILLABLE', 'CONSUMABLE']).optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(200).default(60),
  }), 'query'),
  wrap(async (req, res) => {
    const { q, categoryId, type, page, pageSize } = req.query;
    const where = [`i.status = 'ACTIVE'`];
    const params = [];
    if (categoryId) { where.push('i.category_id = ?'); params.push(categoryId); }
    if (type) { where.push('i.item_type = ?'); params.push(type); }
    if (q) {
      // every word must appear somewhere, in any order: "red wire 1.5"
      for (const w of q.split(/\s+/).filter(Boolean).slice(0, 6)) {
        where.push(`CONCAT(i.code, ' ', i.name) LIKE ?`);
        params.push(`%${w}%`);
      }
    }
    const clause = `WHERE ${where.join(' AND ')}`;
    const { total } = await one(`SELECT COUNT(*) AS total FROM items i ${clause}`, params);
    const rows = await many(
      `${SELECT_ITEM} ${clause} GROUP BY i.id ORDER BY i.code LIMIT ? OFFSET ?`,
      [...params, pageSize, (page - 1) * pageSize]
    );
    res.json({ total, page, pageSize, items: rows.map(shape) });
  })
);

/**
 * The whole item master in one answer, for the Item master screen: the
 * table searches, filters, sorts and groups it in the browser, as in the
 * prototype. Active items only; compact rows.
 */
router.get('/all', wrap(async (_req, res) => {
  const rows = await many(`${SELECT_ITEM} WHERE i.status = 'ACTIVE' GROUP BY i.id ORDER BY i.code`);
  res.json(rows.map(shape));
}));

/** The typeahead the BOQ builder uses. Deliberately small and fast. */
router.get('/search',
  validate(z.object({ q: z.string().trim().min(2).max(120), limit: z.coerce.number().int().min(1).max(25).default(12) }), 'query'),
  wrap(async (req, res) => {
    const words = req.query.q.split(/\s+/).filter(Boolean).slice(0, 6);
    const where = words.map(() => `CONCAT(i.code,' ',i.name) LIKE ?`).join(' AND ');
    const rows = await many(
      `${SELECT_ITEM} WHERE i.status='ACTIVE' AND ${where}
       GROUP BY i.id ORDER BY CHAR_LENGTH(i.name) LIMIT ?`,
      [...words.map((w) => `%${w}%`), req.query.limit]
    );
    res.json(rows.map(shape));
  })
);

/** The sites whose BOQ carries this item, for the item's own card. */
router.get('/:id/usage', wrap(async (req, res) => {
  const rows = await many(
    `SELECT DISTINCT s.id, s.name, b.doc_no AS boq_no
       FROM boq_lines bl JOIN boqs b ON b.id = bl.boq_id JOIN sites s ON s.id = b.site_id
      WHERE bl.item_id = ? ORDER BY s.name`, [req.params.id]);
  res.json(rows.map((r) => ({ siteId: r.id, siteName: r.name, boqNo: r.boq_no })));
}));

router.get('/:id', wrap(async (req, res) => {
  const r = await one(`${SELECT_ITEM} WHERE i.id = ? GROUP BY i.id`, [req.params.id]);
  if (!r) throw notFound('No such item');
  res.json(shape(r));
}));

const itemBody = z.object({
  name: z.string().trim().min(3).max(255),
  categoryId: z.coerce.number().int().positive(),
  uomId: z.coerce.number().int().positive(),
  type: z.enum(['BILLABLE', 'CONSUMABLE']).default('BILLABLE'),
  gstRate: z.coerce.number().min(0).max(28).default(18),
  hsn: z.string().trim().max(12).optional(),
  stdRate: z.coerce.number().min(0).default(0),
  makes: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
});

router.post('/', validate(itemBody), wrap(async (req, res) => {
  const b = req.body;
  const key = normKey(b.name);

  // the hard guard: same name, differently typed
  const exact = await one(`SELECT id, code, name FROM items WHERE norm_key = ?`, [key]);
  if (exact) throw conflict(`Already in the master as ${exact.code} — ${exact.name}`, { itemId: exact.id });

  const out = await tx(async (conn) => {
    const cat = await one(`SELECT code FROM item_categories WHERE id = ?`, [b.categoryId], conn);
    if (!cat) throw notFound('No such category');
    const code = await nextItemCode(conn, cat.code);
    const r = await run(
      `INSERT INTO items (code, name, norm_key, sort_key, category_id, uom_id, item_type, gst_rate, hsn, std_rate, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [code, b.name, key, sortKey(b.name), b.categoryId, b.uomId, b.type, b.gstRate, b.hsn || null, b.stdRate, req.user?.id || null],
      conn
    );
    for (const m of makesOrGeneral(b.makes)) {
      await run(`INSERT IGNORE INTO makes (name) VALUES (?)`, [m], conn);
      await run(
        `INSERT IGNORE INTO item_makes (item_id, make_id) VALUES (?, (SELECT id FROM makes WHERE name = ?))`,
        [r.insertId, m], conn
      );
    }
    await log(conn, { entity: 'ITEM', entityId: r.insertId, docNo: code, action: `Added by ${req.user?.department || 'Store'}`, detail: b.name, user: req.user });
    return { id: r.insertId, code };
  });

  // the soft guard: same words, different order. Saved, but say so.
  const similar = await many(
    `SELECT id, code, name FROM items WHERE sort_key = ? AND id <> ? LIMIT 3`,
    [sortKey(b.name), out.id]
  );
  res.status(201).json({
    ...out, name: b.name,
    ...(similar.length ? {
      warning: 'Saved, but these look like the same thing written differently — check before using it',
      similar,
    } : {}),
  });
}));

router.patch('/:id', validate(itemBody.partial()), wrap(async (req, res) => {
  const b = req.body;
  const item = await one(`SELECT * FROM items WHERE id = ?`, [req.params.id]);
  if (!item) throw notFound('No such item');
  if (b.name) {
    const clash = await one(`SELECT id, code, name FROM items WHERE norm_key = ? AND id <> ?`, [normKey(b.name), item.id]);
    if (clash) throw conflict(`Already in the master as ${clash.code} — ${clash.name}`);
  }
  await tx(async (conn) => {
    await run(
      `UPDATE items SET name = COALESCE(?, name), norm_key = COALESCE(?, norm_key), sort_key = COALESCE(?, sort_key),
              category_id = COALESCE(?, category_id), uom_id = COALESCE(?, uom_id), item_type = COALESCE(?, item_type),
              gst_rate = COALESCE(?, gst_rate), hsn = COALESCE(?, hsn), std_rate = COALESCE(?, std_rate)
        WHERE id = ?`,
      [b.name ?? null, b.name ? normKey(b.name) : null, b.name ? sortKey(b.name) : null,
       b.categoryId ?? null, b.uomId ?? null, b.type ?? null,
       b.gstRate ?? null, b.hsn ?? null, b.stdRate ?? null, item.id], conn
    );
    if (b.makes) {
      await run(`DELETE FROM item_makes WHERE item_id = ?`, [item.id], conn);
      for (const m of makesOrGeneral(b.makes)) {
        await run(`INSERT IGNORE INTO makes (name) VALUES (?)`, [m], conn);
        await run(`INSERT IGNORE INTO item_makes (item_id, make_id) VALUES (?, (SELECT id FROM makes WHERE name = ?))`,
          [item.id, m], conn);
      }
    }
    await log(conn, { entity: 'ITEM', entityId: item.id, docNo: item.code, action: 'Edited', detail: b.name || item.name, user: req.user });
  });
  res.json({ ok: true });
}));

/**
 * The makes an item comes in, kept by Planning and the Store (the rest of
 * the item stays with the store's PATCH). The list sent is the whole list:
 * a name not yet in the makes master is created once, and one typed in
 * other letters is the make already there, in its first spelling. An
 * empty list leaves the item GENERAL. Taking a make off changes nothing
 * already ordered, received or in stock under it.
 */
router.put('/:id/makes', validate(z.object({
  makes: z.array(z.string().max(80)).max(20),
})), wrap(async (req, res) => {
  const item = await one(`SELECT id, code, name FROM items WHERE id = ?`, [req.params.id]);
  if (!item) throw notFound('No such item');
  const seen = new Set();
  const wanted = makesOrGeneral(req.body.makes.map((m) => m.replace(/\s+/g, ' ').trim()))
    .filter((m) => { const k = m.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
  const out = await tx(async (conn) => {
    await one(`SELECT id FROM items WHERE id = ? FOR UPDATE`, [item.id], conn);
    const had = await many(`SELECT mk.id, mk.name FROM item_makes im JOIN makes mk ON mk.id = im.make_id WHERE im.item_id = ?`, [item.id], conn);
    const now = [];
    for (const m of wanted) {
      // POLY CAB, Polycab and poly-cab are one make: match on letters and digits only
      const key = m.toLowerCase().replace(/[^a-z0-9]/g, '');
      let mk = await one(`SELECT id, name FROM makes WHERE REGEXP_REPLACE(LOWER(name), '[^a-z0-9]', '') = ? ORDER BY id LIMIT 1`, [key], conn);
      if (!mk) {
        await run(`INSERT IGNORE INTO makes (name) VALUES (?)`, [m], conn);
        mk = await one(`SELECT id, name FROM makes WHERE name = ?`, [m], conn);
      }
      if (!now.some((x) => x.id === mk.id)) now.push(mk);
    }
    const added = now.filter((m) => !had.some((h) => h.id === m.id));
    const removed = had.filter((h) => !now.some((m) => m.id === h.id));
    if (added.length || removed.length) {
      await run(`DELETE FROM item_makes WHERE item_id = ?`, [item.id], conn);
      for (const m of now) await run(`INSERT INTO item_makes (item_id, make_id) VALUES (?, ?)`, [item.id, m.id], conn);
      const say = [added.length ? `added ${added.map((m) => m.name).join(', ')}` : '', removed.length ? `removed ${removed.map((m) => m.name).join(', ')}` : ''].filter(Boolean).join('; ');
      await log(conn, { entity: 'ITEM', entityId: item.id, docNo: item.code, action: 'Makes changed', detail: `${item.name}: ${say}`, user: req.user });
    }
    return now;
  });
  res.json({ id: item.id, makes: out.map((m) => m.name), makeList: out });
}));

module.exports = router;
