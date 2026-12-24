'use strict';
const { many, one } = require('../config/db');
const { badRequest } = require('./errors');

/**
 * The makes each item comes in, [{ id, name }] by item id. An item with no
 * make in the master is GENERAL, so every item has at least one.
 */
async function makesOfItems(conn, itemIds) {
  const out = new Map();
  if (!itemIds.length) return out;
  const rows = await many(
    `SELECT im.item_id, mk.id, mk.name FROM item_makes im JOIN makes mk ON mk.id = im.make_id
      WHERE im.item_id IN (?) ORDER BY mk.name`, [itemIds], conn);
  let general = null;
  for (const id of itemIds) {
    const ms = rows.filter((r) => r.item_id === id).map((r) => ({ id: r.id, name: r.name }));
    if (!ms.length) {
      general = general || await one(`SELECT id, name FROM makes WHERE name = 'GENERAL'`, [], conn);
      if (general) ms.push({ id: general.id, name: general.name });
    }
    out.set(id, ms);
  }
  return out;
}

/** The make a line goes with (a store indent, a consumables PRN): the one picked, or the item's only make. More than one and none picked is refused. */
async function makeFor(conn, it, makeId) {
  const ms = (await makesOfItems(conn, [it.id])).get(it.id);
  if (makeId) {
    const m = ms.find((x) => x.id === makeId);
    if (!m) throw badRequest(`${it.code} does not come in that make. Pick one of: ${ms.map((x) => x.name).join(', ')}`);
    return m;
  }
  if (ms.length === 1) return ms[0];
  throw badRequest(`Pick a make for ${it.code} ${it.name}: ${ms.map((x) => x.name).join(', ')}`, { itemId: it.id, makes: ms });
}

module.exports = { makesOfItems, makeFor };
