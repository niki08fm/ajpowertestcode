'use strict';
/**
 * A site's books, item by item: what came to it, what went out, what the
 * raised bills say was used, and what the system holds. Read by the
 * stock audit (REC) and by the bill sheet's line fill (lib/lineFill.js).
 *
 *   received    supplier deliveries to the site + store challans signed for
 *   fromSites   challans signed for from other sites
 *   toSites     challans sent to other sites
 *   toStore     challans sent back to a store
 *   billedUse   raised bills × what one unit of the work takes (BOQ)
 *   system      the site's stock ledger
 */
const { many } = require('../config/db');

const N = (v) => Number(v) || 0;
const r3 = (n) => Math.round(N(n) * 1000) / 1000;

async function books(siteId, conn) {
  const mv = await many(
    `SELECT m.item_id,
            SUM(CASE WHEN m.kind = 'GRN' THEN m.qty
                     WHEN m.kind = 'DC_IN' AND fs.site_type = 'STORE' THEN m.qty ELSE 0 END) AS received,
            SUM(CASE WHEN m.kind = 'DC_IN' AND fs.site_type = 'SITE' THEN m.qty ELSE 0 END)   AS from_sites,
            SUM(CASE WHEN m.kind = 'DC_OUT' AND ts.site_type = 'SITE' THEN -m.qty ELSE 0 END) AS to_sites,
            SUM(CASE WHEN m.kind = 'DC_OUT' AND ts.site_type = 'STORE' THEN -m.qty ELSE 0 END) AS to_store,
            SUM(m.qty) AS system_qty
       FROM stock_movements m
       LEFT JOIN delivery_challans dc ON m.ref_type = 'DC' AND dc.id = m.ref_id
       LEFT JOIN sites fs ON fs.id = dc.from_site_id
       LEFT JOIN sites ts ON ts.id = dc.to_site_id
      WHERE m.site_id = ?
      GROUP BY m.item_id`, [siteId], conn);
  // used as per billing: every raised bill's quantity times what one unit of that work takes, from the BOQ
  const used = await many(
    `SELECT bol.item_id, SUM(bil.qty * bol.item_qty) AS used
       FROM bills b
       JOIN bill_lines bil   ON bil.bill_id = b.id
       JOIN boqs bq          ON bq.site_id = b.site_id AND bq.work_order_id = b.work_order_id
       JOIN boq_wo_lines bwl ON bwl.boq_id = bq.id AND bwl.wo_line_id = bil.wo_line_id
       JOIN boq_lines bol    ON bol.boq_wo_line_id = bwl.id
      WHERE b.site_id = ? AND b.status = 'RAISED'
      GROUP BY bol.item_id`, [siteId], conn);
  const by = new Map();
  for (const m of mv) by.set(Number(m.item_id), { itemId: Number(m.item_id), received: N(m.received), fromSites: N(m.from_sites), toSites: N(m.to_sites), toStore: N(m.to_store), billedUse: 0, system: N(m.system_qty) });
  for (const u of used) {
    const k = Number(u.item_id);
    const x = by.get(k) || { itemId: k, received: 0, fromSites: 0, toSites: 0, toStore: 0, billedUse: 0, system: 0 };
    x.billedUse = r3(u.used);
    by.set(k, x);
  }
  return [...by.values()].filter((x) => x.received || x.fromSites || x.toSites || x.toStore || x.billedUse || Math.abs(x.system) > 0.0005);
}

module.exports = { books };
