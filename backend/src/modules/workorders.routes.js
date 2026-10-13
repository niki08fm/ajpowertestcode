'use strict';
const router = require('express').Router();
const multer = require('multer');
const { z } = require('zod');
const { many, one, run, tx } = require('../config/db');
const { validate, wrap } = require('../middleware/validate');
const { nextDocNo } = require('../lib/docNo');
const { parseWorkOrder } = require('../lib/woImport');
const { log } = require('../lib/audit');
const { conflict, notFound, badRequest } = require('../lib/errors');

/**
 * The work order is the client's document: their wording, their
 * quantity, their rate. Planning may correct a line or take it off —
 * no approval is asked, the audit trail records who — but a line the
 * site has already raised a PRN against stays, because the PRN stands
 * on it. (Quantity growth after the BOQ is locked is still an amendment.)
 */

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = /\.(xlsx|xls|csv|txt)$/i.test(file.originalname);
    cb(ok ? null : badRequest('Upload an .xlsx, .xls or .csv file'), ok);
  },
});

/** Read a client's sheet and hand back the lines. Nothing is saved here. */
router.post('/parse', upload.single('file'),
  wrap(async (req, res) => {
    if (!req.file) throw badRequest('No file came through');
    const uoms = (await many(`SELECT code FROM uoms ORDER BY code`)).map((u) => u.code);
    const parsed = parseWorkOrder(req.file.buffer, { uomCodes: uoms });
    if (!parsed.lines.length) {
      throw badRequest('No work order lines found — check there is a description column and a quantity column');
    }
    const value = parsed.lines.reduce((a, l) => a + (l.qty || 0) * (l.supplyRate + l.instRate), 0);
    res.json({
      ...parsed,
      value: Math.round(value * 100) / 100,
      // a quantity of 0 is RA, rate only, and complete; no quantity at all is not
      incomplete: parsed.lines.filter((l) => l.qty == null || (!l.supplyRate && !l.instRate)).length,
      rateOnly: parsed.lines.filter((l) => l.qty === 0).length,
      unknownUoms: [...new Set(parsed.lines.map((l) => l.uom).filter((u) => u && !uoms.includes(u)))],
    });
  })
);

const woBody = z.object({
  siteId: z.coerce.number().int().positive(),
  clientWoNo: z.string().trim().max(64).optional(),
  woDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  lines: z.array(z.object({
    description: z.string().trim().min(2),   // the client's wording, however long
    uom: z.string().trim().min(1).max(12),
    qty: z.coerce.number().min(0),   // 0 is RA: a rate agreed, no quantity
    supplyRate: z.coerce.number().min(0).default(0),
    instRate: z.coerce.number().min(0).default(0),
  })).min(1).max(2000),
}).refine((v) => v.lines.every((l) => l.supplyRate > 0 || l.instRate > 0),
  { message: 'Every line needs a supply rate or an installation rate', path: ['lines'] });

router.post('/', validate(woBody),
  wrap(async (req, res) => {
    const b = req.body;
    const site = await one(`SELECT * FROM sites WHERE id = ? AND site_type = 'SITE'`, [b.siteId]);
    if (!site) throw notFound('No such site');
    const existing = await one(`SELECT doc_no FROM work_orders WHERE site_id = ?`, [b.siteId]);
    if (existing) throw conflict(`This site already has work order ${existing.doc_no}`);

    const out = await tx(async (conn) => {
      const docNo = await nextDocNo(conn, 'WO', b.woDate);
      const wo = await run(
        `INSERT INTO work_orders (doc_no, site_id, branch_id, client_wo_no, wo_date, created_by)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [docNo, b.siteId, site.branch_id, b.clientWoNo || null, b.woDate, req.user?.id || null], conn
      );
      let sno = 0;
      for (const l of b.lines) {
        // a unit the client used that we do not stock yet becomes one we do
        await run(`INSERT IGNORE INTO uoms (code, name) VALUES (?, ?)`, [l.uom, l.uom], conn);
        await run(
          `INSERT INTO work_order_lines (work_order_id, sno, description, uom_id, qty, supply_rate, inst_rate)
           VALUES (?, ?, ?, (SELECT id FROM uoms WHERE code = ?), ?, ?, ?)`,
          [wo.insertId, ++sno, l.description, l.uom, l.qty, l.supplyRate, l.instRate], conn
        );
      }
      const v = await one(`SELECT wo_value FROM v_work_order_value WHERE work_order_id = ?`, [wo.insertId], conn);
      await log(conn, {
        entity: 'WO', entityId: wo.insertId, docNo, action: 'Loaded and locked',
        detail: `${sno} lines · ${v.wo_value} · ${site.name}`, user: req.user,
      });
      return { id: wo.insertId, docNo, lineCount: sno, value: v.wo_value };
    });
    res.status(201).json(out);
  })
);

/**
 * What stands on each line: the PRNs raised against it, bills that
 * name it, an amendment recorded on it. Any of them keeps the line.
 * Returns Map(woLineId -> { prns, bills, amendments }).
 */
async function usageOf(woLineIds, conn) {
  const out = new Map(woLineIds.map((id) => [id, { prns: 0, bills: 0, amendments: 0 }]));
  if (!woLineIds.length) return out;
  const ph = woLineIds.map(() => '?').join(',');
  const fill = async (sql, key) => {
    for (const r of await many(sql, woLineIds, conn)) out.get(r.wo_line_id)[key] = Number(r.n);
  };
  await fill(
    `SELECT bwl.wo_line_id, COUNT(DISTINCT il.indent_id) AS n
       FROM boq_wo_lines bwl
       JOIN boq_lines bl ON bl.boq_wo_line_id = bwl.id
       JOIN indent_lines il ON il.boq_line_id = bl.id
      WHERE bwl.wo_line_id IN (${ph}) GROUP BY bwl.wo_line_id`, 'prns');
  await fill(`SELECT wo_line_id, COUNT(*) AS n FROM bill_lines WHERE wo_line_id IN (${ph}) GROUP BY wo_line_id`, 'bills');
  await fill(
    `SELECT bwl.wo_line_id, COUNT(*) AS n
       FROM boq_wo_lines bwl JOIN boq_amendment_lines bal ON bal.boq_wo_line_id = bwl.id
      WHERE bwl.wo_line_id IN (${ph}) GROUP BY bwl.wo_line_id`, 'amendments');
  return out;
}

/** Why a line cannot be deleted, in the words Planning reads; null when it can. */
function whyKept(u, sno) {
  if (u.prns) return `Line ${sno} has ${u.prns === 1 ? 'a PRN' : `${u.prns} PRNs`} raised against it, so it cannot be deleted`;
  if (u.bills) return `Line ${sno} is on a bill already raised, so it cannot be deleted`;
  if (u.amendments) return `Line ${sno} has an amendment recorded against it, so it cannot be deleted`;
  return null;
}

router.get('/site/:siteId', wrap(async (req, res) => {
  const wo = await one(
    `SELECT wo.*, v.wo_value, v.supply_value, v.inst_value, v.line_count
       FROM work_orders wo
       LEFT JOIN v_work_order_value v ON v.work_order_id = wo.id
      WHERE wo.site_id = ?`, [req.params.siteId]
  );
  if (!wo) throw notFound('This site has no work order yet');
  const lines = await many(
    `SELECT wol.id, wol.sno, wol.description, u.code AS uom, wol.qty,
            wol.supply_rate, wol.inst_rate, wol.supply_amount, wol.inst_amount, wol.line_total
       FROM work_order_lines wol JOIN uoms u ON u.id = wol.uom_id
      WHERE wol.work_order_id = ? ORDER BY wol.sno`, [wo.id]
  );
  const use = await usageOf(lines.map((l) => l.id));
  for (const l of lines) {
    const u = use.get(l.id);
    l.prnCount = u.prns;
    l.deleteBlocked = whyKept(u, l.sno);
  }
  res.json({
    id: wo.id, docNo: wo.doc_no, clientWoNo: wo.client_wo_no, woDate: wo.wo_date,
    status: wo.status, value: wo.wo_value, supplyValue: wo.supply_value, instValue: wo.inst_value,
    lineCount: wo.line_count, lines,
  });
}));

const lineBody = z.object({
  description: z.string().trim().min(2),
  uom: z.string().trim().min(1).max(12),
  qty: z.coerce.number().min(0),
  supplyRate: z.coerce.number().min(0).default(0),
  instRate: z.coerce.number().min(0).default(0),
}).refine((v) => v.supplyRate > 0 || v.instRate > 0,
  { message: 'The line needs a supply rate or an installation rate', path: ['supplyRate'] });

async function loadLine(id, conn) {
  const l = await one(
    `SELECT wol.*, wo.doc_no AS wo_doc_no, u.code AS uom_code
       FROM work_order_lines wol
       JOIN work_orders wo ON wo.id = wol.work_order_id
       JOIN uoms u ON u.id = wol.uom_id
      WHERE wol.id = ?`, [id], conn);
  if (!l) throw notFound('No such work order line');
  return l;
}

/** Correct a line. A new quantity carries into the BOQ quantities under it. */
router.put('/lines/:id', validate(lineBody),
  wrap(async (req, res) => {
    const b = req.body;
    const out = await tx(async (conn) => {
      const was = await loadLine(req.params.id, conn);
      await run(`INSERT IGNORE INTO uoms (code, name) VALUES (?, ?)`, [b.uom, b.uom], conn);
      await run(
        `UPDATE work_order_lines
            SET description = ?, uom_id = (SELECT id FROM uoms WHERE code = ?),
                qty = ?, supply_rate = ?, inst_rate = ?
          WHERE id = ?`,
        [b.description, b.uom, b.qty, b.supplyRate, b.instRate, was.id], conn
      );
      if (Number(was.qty) !== b.qty) {
        // BOQ qty is item qty x work order qty; keep it true to the new quantity
        await run(
          `UPDATE boq_lines bl JOIN boq_wo_lines bwl ON bwl.id = bl.boq_wo_line_id
              SET bl.boq_qty = ROUND(bl.item_qty * ?, 3)
            WHERE bwl.wo_line_id = ?`, [b.qty, was.id], conn
        );
      }
      const changed = [];
      if (was.description !== b.description) changed.push('description');
      if (was.uom_code !== b.uom) changed.push(`unit ${was.uom_code} -> ${b.uom}`);
      if (Number(was.qty) !== b.qty) changed.push(`qty ${Number(was.qty)} -> ${b.qty}`);
      if (Number(was.supply_rate) !== b.supplyRate) changed.push(`supply rate ${Number(was.supply_rate)} -> ${b.supplyRate}`);
      if (Number(was.inst_rate) !== b.instRate) changed.push(`inst. rate ${Number(was.inst_rate)} -> ${b.instRate}`);
      if (changed.length) {
        await log(conn, {
          entity: 'WO', entityId: was.work_order_id, docNo: was.wo_doc_no, action: 'Line edited',
          detail: `Line ${was.sno} · ${changed.join(' · ')}`, user: req.user,
        });
      }
      return { ok: true, changed: changed.length };
    });
    res.json(out);
  })
);

/** Take a line off the work order — unless a PRN (or a bill) stands on it. */
router.delete('/lines/:id',
  wrap(async (req, res) => {
    await tx(async (conn) => {
      const l = await loadLine(req.params.id, conn);
      const why = whyKept((await usageOf([l.id], conn)).get(l.id), l.sno);
      if (why) throw conflict(why);
      const left = await one(`SELECT COUNT(*) AS n FROM work_order_lines WHERE work_order_id = ?`, [l.work_order_id], conn);
      if (Number(left.n) <= 1) throw conflict('A work order needs at least one line — this is the last one');
      // its preparation on the BOQ (and the items under it) goes with it
      await run(`DELETE FROM boq_wo_lines WHERE wo_line_id = ?`, [l.id], conn);
      await run(`DELETE FROM work_order_lines WHERE id = ?`, [l.id], conn);
      await log(conn, {
        entity: 'WO', entityId: l.work_order_id, docNo: l.wo_doc_no, action: 'Line deleted',
        detail: `Line ${l.sno} · ${l.description}`, user: req.user,
      });
    });
    res.json({ ok: true });
  })
);

module.exports = router;
