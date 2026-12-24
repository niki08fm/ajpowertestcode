/**
 * The site's own screens (design/prototype: SiteHome, Prns).
 *
 *   GET /sitedesk/prns?siteId=   every PRN of the site(s) this login sees,
 *                                with where it is, how much has reached the
 *                                site and what is still to come
 *   GET /sitedesk/home?siteId=   the site's Home: deliveries on their way,
 *                                PRNs still to receive, drafts and sent back
 *
 * Quantities only, no money: site screens never show it.
 */
const router = require('express').Router();
const { z } = require('zod');
const { many } = require('../config/db');
const { validate, wrap } = require('../middleware/validate');

const N = (v) => Number(v) || 0;
const Q = (v) => (Math.round(N(v) * 1000) / 1000).toLocaleString('en-IN');
const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null);
const itemsText = (ls) => ls.slice(0, 2).map((l) => `${Q(l.qty)} ${l.uom} ${l.name}`).join(', ') + (ls.length > 2 ? ` + ${ls.length - 2} more` : '');
const query = z.object({ siteId: z.coerce.number().int().positive().optional() });

/** The sites asked about, inside what this login may see. */
function sitesOf(req) {
  const scope = req.access?.siteIds || null;
  if (req.query.siteId) return scope && !scope.has(Number(req.query.siteId)) ? [0] : [Number(req.query.siteId)];
  return scope ? [...scope] : null;   // null: every site
}

const STAGE = {
  AT_SITE: ['Fully received', 'done'], PART_AT_SITE: ['On the way', 'info'], IN_TRANSIT: ['On the way', 'info'],
  AT_STORE: ['At store · to dispatch', 'info'], PART_RECEIVED: ['At store · to dispatch', 'info'],
  ORDERED: ['Ordered', 'info'], PART_ORDERED: ['Ordered', 'info'], PO_WITH_GM: ['Being bought', 'attention'],
  AWAITING_PO: ['With procurement', 'info'],
};

async function prnRows(req, today) {
  const ids = sitesOf(req);
  const rows = await many(
    `SELECT i.id, i.doc_no, i.status, i.indent_date, i.needed_by, i.created_at, i.raised_by, i.site_id, i.kind,
            s.name AS site_name, u.name AS raised_by_name, p.stage, p.indented_qty, p.at_site_qty, p.item_count,
            (SELECT e.note FROM indent_events e WHERE e.indent_id = i.id AND e.action = 'RETURNED' ORDER BY e.id DESC LIMIT 1) AS sent_back_note
       FROM indents i
       JOIN sites s ON s.id = i.site_id
       LEFT JOIN users u ON u.id = i.raised_by
       LEFT JOIN v_indent_pipeline p ON p.indent_id = i.id
      WHERE i.kind IN ('DEMAND', 'CONSUMABLE') ${ids ? 'AND i.site_id IN (?)' : ''}
        AND (i.status <> 'DRAFT' OR i.raised_by = ?)
      ORDER BY i.needed_by, i.id`, ids ? [ids.length ? ids : [0], req.user?.id || 0] : [req.user?.id || 0]);
  const IN = rows.length ? rows.map((r) => r.id) : [0];
  const left = await many(
    `SELECT f.indent_id, f.item_name AS name, f.uom,
            GREATEST(f.indented_qty - f.at_site_qty, 0) AS qty
       FROM v_indent_item_flow f WHERE f.indent_id IN (?) ORDER BY f.indent_id, f.item_name`, [IN]);
  const lines = await many(
    `SELECT il.indent_id, it.name, u.code AS uom, il.qty FROM indent_lines il
       JOIN items it ON it.id = il.item_id JOIN uoms u ON u.id = it.uom_id
      WHERE il.indent_id IN (?) ORDER BY il.id`, [IN]);
  return rows.map((r) => {
    const pct = N(r.indented_qty) ? Math.min(100, Math.round((N(r.at_site_qty) / N(r.indented_qty)) * 100)) : 0;
    const full = r.status === 'APPROVED' && r.stage === 'AT_SITE';
    const late = r.status === 'APPROVED' && !full && iso(r.needed_by) < today;
    const st = r.status === 'DRAFT' ? ['Draft · not sent', 'neutral']
      : r.status === 'RETURNED' ? ['Sent back', 'stopped']
        : r.status === 'SUBMITTED' ? ['Waiting for approval', 'info']
          : full ? ['Fully received', 'done']
            : [`${(STAGE[r.stage] || ['With procurement'])[0]}${pct && pct < 100 ? ` · ${pct}% at site` : ''}`, late ? 'stopped' : pct > 0 && pct < 100 ? 'attention' : (STAGE[r.stage] || [0, 'info'])[1]];
    const still = left.filter((x) => x.indent_id === r.id && N(x.qty) > 0.0005);
    return {
      id: r.id, docNo: r.doc_no, kind: r.kind, status: r.status, siteId: r.site_id, site: r.site_name,
      raised: iso(r.indent_date || r.created_at), neededBy: iso(r.needed_by), raisedBy: r.raised_by_name,
      mine: Number(r.raised_by) === Number(req.user?.id),
      items: N(r.item_count) || lines.filter((l) => l.indent_id === r.id).length,
      stage: st, pct, late, full,
      order: r.status === 'RETURNED' ? 0 : r.status === 'DRAFT' ? 1 : full ? 3 : 2,
      stillToCome: r.status === 'APPROVED' ? itemsText(still) : '',
      what: itemsText(lines.filter((l) => l.indent_id === r.id)),
      sentBackNote: r.sent_back_note,
    };
  });
}

router.get('/prns', validate(query, 'query'), wrap(async (req, res) => {
  const today = new Date().toISOString().slice(0, 10);
  res.json(await prnRows(req, today));
}));

router.get('/home', validate(query, 'query'), wrap(async (req, res) => {
  const today = new Date().toISOString().slice(0, 10);
  const ids = sitesOf(req);
  const IN = ids ? (ids.length ? ids : [0]) : null;
  const [prns, dcs, dcLines, pos, poLines] = await Promise.all([
    prnRows(req, today),
    many(`SELECT dc.id, dc.doc_no, dc.status, dc.dc_date, dc.dispatched_at, dc.to_site_id, f.name AS from_name, t.name AS to_name
            FROM delivery_challans dc JOIN sites f ON f.id = dc.from_site_id JOIN sites t ON t.id = dc.to_site_id
           WHERE dc.status IN ('DISPATCHED', 'PART_ACK') ${IN ? 'AND dc.to_site_id IN (?)' : ''}
           ORDER BY dc.dispatched_at`, IN ? [IN] : []),
    many(`SELECT l.dc_id, l.item_name AS name, l.uom, l.in_transit_qty AS qty,
                 (SELECT GROUP_CONCAT(DISTINCT i.doc_no ORDER BY i.doc_no SEPARATOR ', ') FROM dc_line_indents dli
                    JOIN indents i ON i.id = dli.indent_id WHERE dli.dc_line_id = l.dc_line_id) AS prns
            FROM v_dc_line_status l JOIN delivery_challans dc ON dc.id = l.dc_id
           WHERE dc.status IN ('DISPATCHED', 'PART_ACK') AND l.in_transit_qty > 0.0005 ${IN ? 'AND dc.to_site_id IN (?)' : ''}`, IN ? [IN] : []),
    many(`SELECT po.id, po.doc_no, po.status, po.expected_date, po.deliver_to_id, sp.name AS from_name, t.name AS to_name
            FROM purchase_orders po JOIN suppliers sp ON sp.id = po.supplier_id JOIN sites t ON t.id = po.deliver_to_id
           WHERE t.site_type = 'SITE' AND po.status IN ('SUBMITTED', 'APPROVED') ${IN ? 'AND po.deliver_to_id IN (?)' : ''}
           ORDER BY po.expected_date`, IN ? [IN] : []),
    many(`SELECT l.po_id, l.item_name AS name, l.uom, l.pending_qty AS qty,
                 (SELECT GROUP_CONCAT(DISTINCT i.doc_no ORDER BY i.doc_no SEPARATOR ', ') FROM po_line_indents pli
                    JOIN indents i ON i.id = pli.indent_id WHERE pli.po_line_id = l.po_line_id) AS prns
            FROM v_po_line_status l JOIN purchase_orders po ON po.id = l.po_id JOIN sites t ON t.id = po.deliver_to_id
           WHERE t.site_type = 'SITE' AND po.status IN ('SUBMITTED', 'APPROVED') AND l.pending_qty > 0.0005
             ${IN ? 'AND po.deliver_to_id IN (?)' : ''}`, IN ? [IN] : []),
  ]);
  const days = (a, b) => Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 864e5);
  const prnsOf = (ls) => [...new Set(ls.flatMap((l) => (l.prns ? l.prns.split(', ') : [])))];
  const incoming = dcs.map((d) => {
    const ls = dcLines.filter((l) => l.dc_id === d.id);
    const sent = iso(d.dispatched_at || d.dc_date);
    return { key: `DC:${d.id}`, kind: 'DC', id: d.id, doc: d.doc_no, from: d.from_name, to: d.to_name, siteId: d.to_site_id,
      date: sent, ago: days(sent, today), late: Math.max(0, days(sent, today) - 3), ok: true, what: itemsText(ls), prns: prnsOf(ls) };
  }).concat(pos.map((p) => {
    const ls = poLines.filter((l) => l.po_id === p.id);
    if (!ls.length) return null;
    const due = iso(p.expected_date);
    return { key: `PO:${p.id}`, kind: 'PO', id: p.id, doc: p.doc_no, from: p.from_name, to: p.to_name, siteId: p.deliver_to_id,
      date: due, late: p.status === 'APPROVED' && due && due < today ? days(due, today) : 0, ok: p.status === 'APPROVED',
      what: itemsText(ls), prns: prnsOf(ls) };
  }).filter(Boolean));
  // the keeper's last issue and take-back slips (design: SiteHome, Recent slips)
  const ev = req.access?.keeperOf?.length ? await many(
    `SELECT source, doc_id, doc_no, event_date, site_id, person, item_name, uom, qty FROM v_consumption_event
      WHERE ${IN ? 'site_id IN (?)' : '1 = 1'} AND (source, doc_id) IN (SELECT s2, doc_id FROM (
        SELECT source AS s2, doc_id, MAX(created_at) AS at FROM v_consumption_event ${IN ? 'WHERE site_id IN (?)' : ''}
         GROUP BY source, doc_id ORDER BY at DESC LIMIT 8) z)
      ORDER BY event_date DESC, doc_id DESC`, IN ? [IN, IN] : []) : [];
  const slips = [];
  for (const e of ev) {
    let x = slips.find((y) => y.kind === e.source && y.id === e.doc_id);
    if (!x) { x = { kind: e.source, id: e.doc_id, docNo: e.doc_no, date: iso(e.event_date), person: e.person || '—', lines: [] }; slips.push(x); }
    x.lines.push({ name: e.item_name, uom: e.uom, qty: Math.abs(Number(e.qty) || 0) });
  }
  res.json({
    incoming,
    slips: slips.slice(0, 8).map((x) => ({ ...x, what: itemsText(x.lines), lines: undefined })),
    open: prns.filter((r) => r.order === 2).sort((a, b) => (a.neededBy < b.neededBy ? -1 : 1)),
    returned: prns.filter((r) => r.status === 'RETURNED'),
    drafts: prns.filter((r) => r.status === 'DRAFT' && r.mine),
  });
}));

module.exports = router;
module.exports.prnRows = prnRows;
