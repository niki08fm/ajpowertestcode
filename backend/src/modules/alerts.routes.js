'use strict';
const router = require('express').Router();
const { many } = require('../config/db');
const { wrap } = require('../middleware/validate');
const { ROLES } = require('../lib/access');

/**
 * Alerts: what has gone wrong or is late, for the people who oversee.
 *
 * Nothing here is stored. Every alert is worked out from the documents
 * as they stand right now, so it appears the moment something slips and
 * goes away by itself the moment it is put right — nobody has to clear
 * it, and it can never say something that is no longer true.
 *
 *   Challan not signed for  dispatched, and the site has entered nothing
 *                           a day later                       Management,
 *   Short delivery          the site signed for less than was sent  Management, GM,
 *                                                             Store, Procurement
 *   PRN past needed-by      approved, and not all of it at site by the
 *                           date the site asked for           Management, GM, Store
 *   PRN not ordered         past its needed-by date and some of it on
 *                           no purchase order yet             Procurement
 *   Anything received short goes to Procurement too (28 Nov 2026): it is
 *   Procurement that chases the supplier or buys again, so each short alert
 *   names the items short and by how much.
 *
 *   Supplier delivered short  a PO part received, the rest not yet in,
 *                           before its date                   Management, Procurement, GM
 *   Supplier delivery late  a PO past its expected date, not fully
 *                           received                          Management, Procurement,
 *                                                             GM (a PO for their project)
 *
 * Management sees every project; a GM sees the challans for the
 * projects they are GM of; the store sees every challan it sent.
 */

const WHO = {
  challans: [ROLES.MANAGEMENT, ROLES.GM, ROLES.STORE],
  // a challan signed for short: Procurement hears of it as well (only the short ones)
  shortDc: [ROLES.PROCUREMENT],
  prns: [ROLES.MANAGEMENT, ROLES.GM, ROLES.STORE],
  unordered: [ROLES.PROCUREMENT],
  pos: [ROLES.MANAGEMENT, ROLES.PROCUREMENT, ROLES.GM],
  // a stock audit Billing asked for, waiting on the site's count
  audits: [ROLES.SITE, ROLES.PM],
};

async function alertsFor(req) {
  const role = req.user?.department;
  const scope = req.access?.siteIds || null;   // null: every site
  const out = [];
  // each alert says which branch it is in, so the branch picker can
  // narrow them the way it narrows everything else
  const siteBranch = new Map((await many(`SELECT id, branch_id FROM sites`))
    .map((s) => [Number(s.id), Number(s.branch_id)]));

  // the items short on each document, by name and quantity, for the alert's detail
  const shortItems = (rows) => {
    const m = new Map();
    for (const r of rows) {
      const k = Number(r.doc_id);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(`${r.item_name} ${Number(r.short_qty)} ${r.uom}`);
    }
    return (id) => { const ls = m.get(Number(id)) || []; return ls.length ? ` · short: ${ls.slice(0, 4).join(', ')}${ls.length > 4 ? ` + ${ls.length - 4} more` : ''}` : ''; };
  };

  const procShort = WHO.shortDc.includes(role);
  if (WHO.challans.includes(role) || procShort) {
    const dcs = await many(
      `SELECT dc_id, doc_no, state, dc_date, dispatched_at, from_name, to_name, to_site_id,
              sent_qty, acked_qty, in_transit_qty, days_out,
              TIMESTAMPDIFF(HOUR, dispatched_at, NOW()) AS hours_out
         FROM v_dc_status
        WHERE (state = 'IN_TRANSIT' AND dispatched_at <= NOW() - INTERVAL 1 DAY)
           OR state = 'PART_ACK'
        ORDER BY dispatched_at`);
    const part = dcs.filter((d) => d.state === 'PART_ACK').map((d) => d.dc_id);
    const shortOf = shortItems(part.length ? await many(
      `SELECT dc_id AS doc_id, item_name, uom, in_transit_qty AS short_qty FROM v_dc_line_status
        WHERE dc_id IN (?) AND in_transit_qty > 0.0005 ORDER BY dc_id, item_name`, [part]) : []);
    for (const d of dcs) {
      if (scope && !scope.has(Number(d.to_site_id))) continue;
      const short = d.state === 'PART_ACK';
      // Procurement: only what was received short, not a challan still waiting to be signed for
      if (procShort && !short) continue;
      out.push({
        key: `dc-${d.dc_id}`,
        kind: short ? 'SHORT_DELIVERY' : 'NOT_SIGNED',
        tone: 'stopped',
        title: short
          ? `${d.doc_no} short delivered at ${d.to_name}`
          : `${d.doc_no} not signed for at ${d.to_name}`,
        detail: short
          ? `${Number(d.acked_qty)} of ${Number(d.sent_qty)} signed for · ${Number(d.in_transit_qty)} not received${shortOf(d.dc_id)}`
          : `Dispatched from ${d.from_name} ${Math.floor(Number(d.hours_out) / 24)} day(s) ago · nothing entered by the site`,
        since: d.dispatched_at,
        link: `/challans/${d.dc_id}`,
        siteIds: [Number(d.to_site_id)],
        branchId: siteBranch.get(Number(d.to_site_id)) || null,
      });
    }
  }

  if (WHO.prns.includes(role)) {
    const prns = await many(
      `SELECT p.indent_id, p.doc_no, p.site_id, p.needed_by, p.indented_qty, p.at_site_qty,
              p.to_deliver_qty, s.name AS site_name,
              DATEDIFF(CURDATE(), p.needed_by) AS days_late
         FROM v_indent_pipeline p JOIN sites s ON s.id = p.site_id
        WHERE p.status = 'APPROVED' AND p.to_deliver_qty > 0
          AND p.needed_by IS NOT NULL AND p.needed_by < CURDATE()
        ORDER BY p.needed_by`);
    for (const r of prns) {
      if (scope && !scope.has(Number(r.site_id))) continue;
      out.push({
        key: `prn-${r.indent_id}`,
        kind: 'PRN_LATE',
        tone: 'attention',
        title: `${r.doc_no} for ${r.site_name} is ${r.days_late} day(s) past its needed-by date`,
        detail: `Needed by ${String(r.needed_by).slice(0, 10)} · ${Number(r.at_site_qty)} of `
          + `${Number(r.indented_qty)} at site · ${Number(r.to_deliver_qty)} still to reach the site`,
        since: r.needed_by,
        link: `/indents/${r.indent_id}`,
        indentId: r.indent_id,
        siteIds: [Number(r.site_id)],
        branchId: siteBranch.get(Number(r.site_id)) || null,
      });
    }
  }

  // for the buyer: past the date and not even ordered yet
  if (WHO.unordered.includes(role)) {
    const prns = await many(
      `SELECT p.indent_id, p.doc_no, p.site_id, p.needed_by, p.indented_qty, p.ordered_qty,
              p.pending_gm_qty, p.to_order_qty, s.name AS site_name,
              DATEDIFF(CURDATE(), p.needed_by) AS days_late
         FROM v_indent_pipeline p JOIN sites s ON s.id = p.site_id
        WHERE p.status = 'APPROVED' AND p.to_order_qty > 0
          AND p.needed_by IS NOT NULL AND p.needed_by < CURDATE()
        ORDER BY p.needed_by`);
    for (const r of prns) {
      out.push({
        key: `prnorder-${r.indent_id}`,
        kind: 'PRN_NOT_ORDERED',
        tone: 'stopped',
        title: `${r.doc_no} for ${r.site_name} is ${r.days_late} day(s) past its needed-by date and not fully ordered`,
        detail: `Needed by ${String(r.needed_by).slice(0, 10)} · ${Number(r.to_order_qty)} of `
          + `${Number(r.indented_qty)} on no purchase order yet`
          + (Number(r.pending_gm_qty) > 0 ? ` · ${Number(r.pending_gm_qty)} on an order awaiting approval` : ''),
        since: r.needed_by,
        link: `/indents/${r.indent_id}`,
        indentId: r.indent_id,
        siteIds: [Number(r.site_id)],
        branchId: siteBranch.get(Number(r.site_id)) || null,
      });
    }
  }

  if (WHO.pos.includes(role)) {
    const pos = await many(
      `SELECT po_id, doc_no, supplier_name, deliver_to_id, deliver_to_name, expected_date,
              ordered_qty, received_qty, pending_qty, receipt_state,
              (SELECT po.branch_id FROM purchase_orders po WHERE po.id = v_po_status.po_id) AS branch_id,
              DATEDIFF(CURDATE(), expected_date) AS days_late,
              -- the projects it is buying for: the sites of the PRNs behind it
              (SELECT GROUP_CONCAT(DISTINCT i.site_id)
                 FROM purchase_order_lines pol
                 JOIN po_line_indents pli ON pli.po_line_id = pol.id
                 JOIN indents i ON i.id = pli.indent_id
                WHERE pol.po_id = v_po_status.po_id) AS for_sites
         FROM v_po_status
        WHERE status = 'APPROVED' AND pending_qty > 0
          AND expected_date IS NOT NULL AND expected_date < CURDATE()
        ORDER BY expected_date`);
    for (const p of pos) {
      // a GM hears about an order that buys for one of their projects,
      // or goes straight to one of their sites
      if (scope) {
        const sites = String(p.for_sites || '').split(',').filter(Boolean).map(Number);
        const mine = sites.some((id) => scope.has(id))
          || (p.deliver_to_id && scope.has(Number(p.deliver_to_id)) && !sites.length);
        if (!mine) continue;
      }
      out.push({
        key: `po-${p.po_id}`,
        kind: 'PO_LATE',
        tone: 'attention',
        title: `${p.doc_no} from ${p.supplier_name} is ${p.days_late} day(s) late`,
        detail: `Due ${String(p.expected_date).slice(0, 10)} at ${p.deliver_to_name} · `
          + `${Number(p.received_qty)} of ${Number(p.ordered_qty)} received`,
        since: p.expected_date,
        link: `/purchase-orders/${p.po_id}`,
        siteIds: String(p.for_sites || '').split(',').filter(Boolean).map(Number)
          .concat(p.deliver_to_id ? [Number(p.deliver_to_id)] : []),
        branchId: p.branch_id ? Number(p.branch_id) : null,
      });
    }
  }

  // a supplier delivered less than was ordered and the rest has not come: said at once,
  // before the order is late (a late order is PO_LATE above)
  if (WHO.pos.includes(role)) {
    const short = await many(
      `SELECT v.po_id, v.doc_no, v.supplier_name, v.deliver_to_id, v.deliver_to_name, v.expected_date,
              v.ordered_qty, v.received_qty, v.pending_qty, v.branch_id,
              (SELECT MAX(g.receipt_date) FROM goods_receipts g WHERE g.po_id = v.po_id) AS last_grn,
              (SELECT GROUP_CONCAT(DISTINCT i.site_id)
                 FROM purchase_order_lines pol
                 JOIN po_line_indents pli ON pli.po_line_id = pol.id
                 JOIN indents i ON i.id = pli.indent_id
                WHERE pol.po_id = v.po_id) AS for_sites
         FROM v_po_status v
        WHERE v.status = 'APPROVED' AND v.pending_qty > 0 AND v.received_qty > 0
          AND (v.expected_date IS NULL OR v.expected_date >= CURDATE())
        ORDER BY last_grn`);
    const shortOf = shortItems(short.length ? await many(
      `SELECT po_id AS doc_id, item_name, uom, pending_qty AS short_qty FROM v_po_line_status
        WHERE po_id IN (?) AND pending_qty > 0.0005 ORDER BY po_id, item_name`, [short.map((p) => p.po_id)]) : []);
    for (const p of short) {
      const sites = String(p.for_sites || '').split(',').filter(Boolean).map(Number);
      if (scope && !(sites.some((id) => scope.has(id)) || (p.deliver_to_id && scope.has(Number(p.deliver_to_id)) && !sites.length))) continue;
      out.push({
        key: `pos-${p.po_id}`,
        kind: 'SUPPLIER_SHORT',
        tone: 'attention',
        title: `${p.doc_no}: ${p.supplier_name} delivered short at ${p.deliver_to_name}`,
        detail: `${Number(p.received_qty)} of ${Number(p.ordered_qty)} received · ${Number(p.pending_qty)} still to come${shortOf(p.po_id)}`
          + (p.expected_date ? ` · due ${new Date(`${String(p.expected_date instanceof Date ? p.expected_date.toISOString() : p.expected_date).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}` : ''),
        since: p.last_grn || p.expected_date,
        link: `/purchase-orders/${p.po_id}`,
        siteIds: sites.concat(p.deliver_to_id ? [Number(p.deliver_to_id)] : []),
        branchId: p.branch_id ? Number(p.branch_id) : null,
      });
    }
  }

  if (WHO.audits.includes(role)) {
    const recs = await many(
      `SELECT r.id, r.doc_no, r.site_id, r.branch_id, r.due_on, r.created_at, s.name AS site_name,
              COUNT(l.id) AS items, MAX(l.round) AS round
         FROM site_recons r JOIN sites s ON s.id = r.site_id
         JOIN site_recon_lines l ON l.recon_id = r.id AND l.stage = 'COUNT'
        WHERE r.status = 'OPEN' GROUP BY r.id`);
    for (const r of recs) {
      if (scope && !scope.has(Number(r.site_id))) continue;
      const again = Number(r.round) > 1;
      out.push({
        key: `rec-${r.id}-${r.round}`,
        kind: 'STOCK_AUDIT',
        tone: 'attention',
        title: again ? `${r.doc_no}: count again at ${r.site_name}` : `${r.doc_no}: stock audit asked for at ${r.site_name}`,
        detail: `${Number(r.items)} ${Number(r.items) === 1 ? 'item' : 'items'} to count physically`
          + (r.due_on ? ` · by ${new Date(`${String(r.due_on instanceof Date ? r.due_on.toISOString() : r.due_on).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}` : ''),
        since: r.created_at,
        link: '/site/audit',
        siteIds: [Number(r.site_id)],
        branchId: Number(r.branch_id),
      });
    }
  }

  // the worst first: a delivery gone missing before a late supplier
  const rank = { stopped: 0, attention: 1 };
  return out.sort((a, b) => rank[a.tone] - rank[b.tone]
    || String(a.since).localeCompare(String(b.since)));
}

/** Alerts in one branch when the picker says so, every branch otherwise. */
const inBranch = async (req) => {
  const bId = Number(req.query.branchId) || null;
  return (await alertsFor(req)).filter((a) => !bId || a.branchId === bId);
};

router.get('/', wrap(async (req, res) => {
  const rows = await inBranch(req);
  res.json({ rows, count: rows.length });
}));

router.get('/count', wrap(async (req, res) => {
  res.json({ count: (await inBranch(req)).length });
}));

module.exports = router;
module.exports.alertsFor = alertsFor;
