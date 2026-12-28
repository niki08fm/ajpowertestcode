'use strict';
/**
 * What the approval sheet shows for one document (design/prototype:
 * SCR.ApprovalSheet): the facts, the lines, anything past an estimate or
 * an indent, the signatures, and whether this person can sign it now.
 * Composed here, so the sheet is one screen for eight kinds of paper.
 */
const { many, one } = require('../config/db');
const { notFound } = require('./errors');
const chain = require('./approvals');

const N = (v) => Number(v) || 0;
const r3 = (n) => Math.round(N(n) * 1000) / 1000;
const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null);
const Q = (v) => r3(v).toLocaleString('en-IN');
const inr = (n) => `₹${Math.round(N(n)).toLocaleString('en-IN')}`;
const money = (n) => {
  const v = N(n); const a = Math.abs(v);
  const s = a >= 1e7 ? `₹${(a / 1e7).toFixed(2)} Cr` : a >= 1e5 ? `₹${(a / 1e5).toFixed(2)} L` : `₹${Math.round(a).toLocaleString('en-IN')}`;
  return v < 0 ? `−${s}` : s;
};
const policy = (b) => (!b ? '—' : !Number(b.over_allow) ? 'Hard stop at the estimate' : N(b.over_pct) > 0 ? `Warn, up to ${N(b.over_pct)}% over the estimate` : 'No limit');
const TYPE = { AMENDMENT: 'WO amendment', BOQ: 'BOQ', PRN: 'PRN', COMPARISON: 'Rate comparison', PO: 'Purchase order', BILL: 'RA bill', EXPENSE: 'Expense claim', TRANSFER: 'Transfer request', SITE_TRANSFER: 'Site transfer request', STORE_TRANSFER: 'Store transfer', DAMAGE: 'Damage / missing note' };

/** The quotes an order was chosen from: every supplier, what they land at, and why this one. */
async function quotesOf(c) {
  const sups = await many(`SELECT v.*, cs.delivery_days, cs.freight_gst FROM v_comparison_supplier v JOIN comparison_suppliers cs ON cs.id = v.comparison_supplier_id WHERE v.comparison_id = ? ORDER BY v.landed`, [c.id]);
  const full = sups.filter((s) => Number(s.quoted_lines) >= Number(s.total_lines));
  const best = (full.length ? full : sups)[0];
  return {
    lowest: best ? best.supplier_name : '—',
    reason: c.decided_note || (best && Number(best.supplier_id) === Number(c.chosen_supplier_id) ? 'Lowest landed cost' : '—'),
    table: { title: 'Quotes', minw: 520, tools: true,
      cols: [{ k: 's', label: 'Supplier' }, { k: 'b', label: 'Quoted', al: 'r' }, { k: 'l', label: 'Landed', al: 'r' }, { k: 't', label: 'Terms' }],
      rows: sups.map((s) => ({ s: `${s.supplier_name}${Number(s.supplier_id) === Number(c.chosen_supplier_id) ? ' · chosen' : ''}`, b: money(s.basic), l: money(s.landed),
        lTone: best && s.supplier_id === best.supplier_id ? 'good' : '',
        t: `${N(s.discount_pct) ? `${N(s.discount_pct)}% off · ` : ''}₹${Math.round(N(s.freight))} freight${N(s.freight) && N(s.freight_gst) ? ` + ${N(s.freight_gst)}% GST` : ''} · ${N(s.credit_days)} days credit · ${s.delivery_days || '?'} days`, _key: s.comparison_supplier_id })) },
  };
}

async function sheet(type, id, user) {
  const me = Number(user?.id || 0);
  const out = { type, typeName: TYPE[type], id: Number(id), kv: [], banners: [], tables: [], text: null, plan: null, photos: null, open: null };
  let trail = null; let can = false; let pending = false; let siteName = ''; let waiting = [];

  if (['BOQ', 'PRN', 'COMPARISON', 'PO', 'BILL', 'AMENDMENT'].includes(type)) {
    trail = await chain.trail(type, id, me);
    pending = trail?.status === 'PENDING';
    can = !!trail?.canApprove;
    waiting = trail?.waitingOnNames || [];
  }

  if (type === 'PRN') {
    const r = await one(`SELECT i.*, s.name AS site, u.name AS by_name, b.doc_no AS boq_no, b.over_allow, b.over_pct
                           FROM indents i JOIN sites s ON s.id = i.site_id LEFT JOIN users u ON u.id = i.raised_by
                           LEFT JOIN boqs b ON b.id = (SELECT MAX(b2.id) FROM boqs b2 WHERE b2.site_id = i.site_id) WHERE i.id = ?`, [id]);
    if (!r) throw notFound('No such PRN');
    out.docNo = r.doc_no; siteName = r.site;
    const rep = r.kind === 'REPLACEMENT'; const con = r.kind === 'CONSUMABLE';
    out.kv = [['Project', r.site], ['Against', rep ? 'Replacement for what was sent to another site' : con ? 'Consumables' : r.boq_no || '—'], ['Raised by', r.by_name || '—', iso(r.indent_date)], ['Needed by', iso(r.needed_by) || '—']];
    const ls = await many(`SELECT il.qty, il.over_qty, it.code, it.name, u.code AS uom, bl.sno, bl.est_qty, bl.var_qty, bl.item_qty,
                                  (SELECT wol.qty + bwl.var_qty FROM boq_wo_lines bwl JOIN work_order_lines wol ON wol.id = bwl.wo_line_id WHERE bwl.id = bl.boq_wo_line_id) AS wo_qty
                             FROM indent_lines il JOIN items it ON it.id = il.item_id JOIN uoms u ON u.id = it.uom_id
                             LEFT JOIN boq_lines bl ON bl.id = il.boq_line_id WHERE il.indent_id = ? ORDER BY il.id`, [id]);
    if (con) {
      out.tables.push({ title: 'What it asks for',
        cols: [{ k: 'i', label: 'Item', sub: 'c' }, { k: 'q', label: 'Asked', al: 'r' }],
        rows: ls.map((l, i) => ({ i: l.name, c: l.code, q: `${Q(l.qty)} ${l.uom}`, _key: i })) });
    } else if (rep) {
      out.tables.push({ title: 'What it asks for', sub: 'Replaces stock this site sent to another site — it does not count against the BOQ',
        cols: [{ k: 'i', label: 'Item', sub: 'c' }, { k: 'q', label: 'Asked', al: 'r' }],
        rows: ls.map((l, i) => ({ i: l.name, c: l.code, q: `${Q(l.qty)} ${l.uom}`, _key: i })) });
    } else {
      const est = (l) => N(l.est_qty) + N(l.var_qty);
      const over = ls.filter((l) => N(l.over_qty) > 0.0005);
      const pctOf = (l) => (est(l) ? (N(l.over_qty) / est(l)) * 100 : 0);
      const bad = (l) => !Number(r.over_allow) || (N(r.over_pct) > 0 && pctOf(l) > N(r.over_pct));
      if (over.length) {
        out.banners.push({ tone: over.some(bad) ? 'bad' : 'warn',
          text: `${over.length} ${over.length === 1 ? 'line' : 'lines'} past the BOQ estimate — ${Math.max(...over.map(pctOf)).toFixed(1)}% at the worst. ${policy(r)}. Approve only if the extra quantity is really needed; the BOQ will need an amendment.` });
      }
      out.tables.push({ title: 'The PRN as raised', sub: 'One row per BOQ line, against its estimate',
        cols: [{ k: 'sn', label: 'Sl no' }, { k: 'i', label: 'Item', sub: 'c' }, { k: 'e', label: 'Estimate', al: 'r' }, { k: 'q', label: 'This PRN', al: 'r' }, { k: 'f', label: 'Against estimate', kind: 'tag' }],
        rows: ls.map((l, i) => {
          const ra = N(l.wo_qty) === 0 && l.sno != null;
          return { sn: l.sno || '—', i: l.name, c: l.code, e: ra ? 'RA' : Q(est(l)), q: `${Q(l.qty)} ${l.uom}`,
            f: N(l.over_qty) > 0.0005 ? [`${Q(l.over_qty)} over · ${pctOf(l).toFixed(1)}%`, bad(l) ? 'stopped' : 'attention'] : [ra ? 'RA · rate only' : 'Within estimate', 'neutral'], _key: i };
        }) });
    }
    out.open = `/indents/${id}`;
  } else if (type === 'BOQ') {
    const b = await one(`SELECT b.*, s.name AS site, wo.doc_no AS wo_no, wo.client_wo_no FROM boqs b JOIN sites s ON s.id = b.site_id
                           JOIN work_orders wo ON wo.id = b.work_order_id WHERE b.id = ?`, [id]);
    if (!b) throw notFound('No such BOQ');
    out.docNo = b.doc_no; siteName = b.site;
    const [wl, comps, val] = await Promise.all([
      many(`SELECT wol.id, wol.sno, wol.description, wol.qty, u.code AS uom, v.effective_est AS est, bwl.id AS bwl_id
              FROM boq_wo_lines bwl JOIN work_order_lines wol ON wol.id = bwl.wo_line_id JOIN uoms u ON u.id = wol.uom_id
              LEFT JOIN v_boq_wo_line v ON v.boq_wo_line_id = bwl.id WHERE bwl.boq_id = ? ORDER BY wol.sno`, [id]),
      many(`SELECT bl.boq_wo_line_id, bl.item_qty, it.name FROM boq_lines bl JOIN items it ON it.id = bl.item_id WHERE bl.boq_id = ? ORDER BY bl.id`, [id]),
      one(`SELECT SUM(contract_value) AS v FROM v_billing_line WHERE work_order_id = ?`, [b.work_order_id]),
    ]);
    out.kv = [['Project', b.site], ['Work order', b.client_wo_no || b.wo_no], ['Past the estimate', policy(b)], ['Contract value', money(val?.v)]];
    out.tables.push({ title: 'The BOQ, line by line', sub: 'Items making up each work-order line, with item qty and estimate', minw: 560,
      cols: [{ k: 'd', label: 'Line', sub: 'its', clamp: true }, { k: 'q', label: 'WO qty', al: 'r' }, { k: 'e', label: 'Estimate', al: 'r' }, { k: 'pc', label: 'Estimate vs WO', al: 'r' }],
      rows: wl.map((l) => {
        const cs = comps.filter((c) => Number(c.boq_wo_line_id) === Number(l.bwl_id));
        const e = N(l.est); const q = N(l.qty);
        return { d: `${l.sno}. ${l.description}`, its: cs.map((c) => `${c.name} × ${Q(c.item_qty)}`).join(' + ') || 'no item',
          q: q ? `${Q(q)} ${l.uom}` : 'RA', e: q ? Q(e) : 'RA', pc: q ? `${Math.round((e / q) * 100)}%` : '—', pcTone: q && e < q * 0.7 ? 'warn' : '', _key: l.id };
      }) });
    out.open = `/boq?open=${id}`;
  } else if (type === 'AMENDMENT') {
    // quantity changes and new lines with their BOQ items, as one document
    const am = await require('../modules/boq.routes').amendmentOf(id);
    out.docNo = am.docNo; siteName = am.site.name;
    const value = am.newLines.reduce((a, l) => a + l.value, 0) + am.lines.reduce((a, l) => a + l.qty * l.rate, 0);
    out.kv = [['Project', am.site.name], ['BOQ', am.boqNo], ['Work order', am.workOrder.clientWoNo || am.workOrder.docNo],
      ['Raised by', am.by || '—', iso(am.submittedAt || am.at)], ['Contract value it moves', money(value)]];
    out.text = am.reason;
    if (am.lines.length) {
      out.tables.push({ title: 'Quantity changes', sub: 'The BOQ items under each line recompute on their own: item qty × the line', minw: 520,
        cols: [{ k: 'd', label: 'Work-order line', sub: 'n', clamp: true }, { k: 'f', label: 'Now', al: 'r' }, { k: 'c', label: 'Change', al: 'r' }, { k: 't', label: 'Becomes', al: 'r' }],
        rows: am.lines.map((l) => ({ d: `${l.sno}. ${l.description}`, n: `${l.items} BOQ ${l.items === 1 ? 'item follows' : 'items follow'}`,
          f: `${Q(l.from)} ${l.uom}`, c: `${l.qty > 0 ? '+' : '−'}${Q(Math.abs(l.qty))}`, cTone: l.qty < 0 ? 'warn' : '', t: `${Q(l.to)} ${l.uom}`, _key: l.id })) });
    }
    for (const [n, nl] of am.newLines.entries()) {
      out.tables.push({ title: `New line ${n + 1}`, lead: nl.description,
        sub: `${nl.qty ? `${Q(nl.qty)} ${nl.uom}` : `RA, rate only (${nl.uom})`} · supply ${inr(nl.supplyRate)} + installation ${inr(nl.instRate)} a unit · ${money(nl.value)} · estimate ${nl.qty ? Q(nl.estQty) : '—'}`,
        minw: 520,
        cols: [{ k: 'i', label: 'BOQ item', sub: 'c' }, { k: 'q', label: 'Item qty', al: 'r' }, { k: 'b', label: 'BOQ qty', al: 'r' }, { k: 'e', label: 'Estimate', al: 'r' }, { k: 'm', label: 'Makes' }],
        rows: nl.items.map((i) => ({ i: i.name, c: i.code, q: Q(i.itemQty), b: nl.qty ? `${Q(i.boqQty)} ${i.uom}` : 'RA', e: nl.qty ? Q(i.est) : '—',
          m: i.makes.map((m, k) => `${k + 1}. ${m.name}`).join('  ') || 'any', _key: `${nl.id}-${i.itemId}` })) });
    }
    out.open = `/boq?open=${am.boqId}`;
  } else if (type === 'COMPARISON') {
    const c = await one(`SELECT c.*, sp.name AS chosen FROM comparisons c LEFT JOIN suppliers sp ON sp.id = c.chosen_supplier_id WHERE c.id = ?`, [id]);
    if (!c) throw notFound('No such rate comparison');
    out.docNo = c.doc_no; siteName = 'Buying';
    const items = await many(`SELECT ci.item_id, ci.make_id, ci.qty, it.name, u.code AS uom FROM comparison_items ci JOIN items it ON it.id = ci.item_id JOIN uoms u ON u.id = it.uom_id WHERE ci.comparison_id = ?`, [id]);
    const qs = await quotesOf(c);
    out.kv = [['Items', items.map((x) => `${Q(x.qty)} ${x.uom} ${x.name}`).join(', ')], ['Chosen', c.chosen || '—'], ['Lowest landed', qs.lowest], ['Reason', qs.reason]];
    out.tables.push(qs.table);
    const plan = typeof c.plan_json === 'string' ? JSON.parse(c.plan_json) : c.plan_json;
    if (plan) {
      const P = require('./procure');
      const store = await one(`SELECT id, name FROM sites WHERE site_type = 'STORE' AND branch_id = ? ORDER BY is_central DESC, id LIMIT 1`, [c.branch_id]);
      const groups = await P.cartGroups(null, { branchId: c.branch_id });
      const qty = {}; for (const x of items) qty[P.keyOf(c.branch_id, x.item_id, x.make_id)] = N(x.qty);
      const sp = P.planSplit(groups, qty, plan.direct || {}, store?.id);
      const nameOf = new Map((await many(`SELECT id, name FROM sites WHERE id IN (?)`, [[...sp.keys(), 0]])).map((s) => [Number(s.id), s.name]));
      const itemOf = (k) => items.find((x) => P.keyOf(c.branch_id, x.item_id, x.make_id) === k);
      const places = [...sp.entries()].sort((a, b) => (a[0] === store?.id ? 1 : b[0] === store?.id ? -1 : 0))
        .map(([pl, o]) => ({ name: nameOf.get(Number(pl)) || 'Central store', items: [...o.items.entries()].map(([k, q]) => { const it = itemOf(k); return `${Q(q)} ${it?.uom || ''} ${it?.name || ''}`; }).join(', ') }));
      const ch = await one(`SELECT level, levels FROM approval_chains WHERE doc_type = 'COMPARISON' AND doc_id = ?`, [id]);
      out.plan = { title: 'The order your signature places',
        sub: ch && Number(ch.level) < Number(ch.levels) ? `After the second Management signature the order to ${c.chosen} is placed on its own` : `Signing places the order to ${c.chosen} now`,
        places, note: `Delivers in about ${plan.days || 7} days. The order then goes to the GM of the project it serves (if it has one), then Management, before the supplier can deliver.${plan.notes ? ` Note to supplier: “${plan.notes}”` : ''}` };
    }
    out.open = `/comparisons/${id}`;
  } else if (type === 'PO') {
    const po = await one(`SELECT po.*, sp.name AS sup, d.name AS to_name, v.po_value, c.doc_no AS cmp_no FROM purchase_orders po JOIN suppliers sp ON sp.id = po.supplier_id
                            JOIN sites d ON d.id = po.deliver_to_id JOIN v_po_status v ON v.po_id = po.id LEFT JOIN comparisons c ON c.id = po.comparison_id WHERE po.id = ?`, [id]);
    if (!po) throw notFound('No such order');
    out.docNo = po.doc_no; siteName = po.to_name;
    const ls = await many(`SELECT pl.item_id, pl.qty, pl.rate, it.name, u.code AS uom FROM purchase_order_lines pl JOIN items it ON it.id = pl.item_id JOIN uoms u ON u.id = it.uom_id WHERE pl.po_id = ? ORDER BY pl.id`, [id]);
    const last = await require('./procure').lastPaid(null, ls.map((l) => l.item_id));
    out.kv = [['Supplier', po.sup], ['Value incl. GST', inr(po.po_value)], ...(N(po.freight) ? [['Freight', `${inr(po.freight)} + ${N(po.freight_gst)}% GST`]] : []), ['Expected', iso(po.expected_date) || '—'], ['From comparison', po.cmp_no || 'none']];
    out.tables.push({ title: 'Lines', minw: 460, tools: true,
      cols: [{ k: 'i', label: 'Item' }, { k: 'q', label: 'Qty', al: 'r' }, { k: 'r', label: 'Rate', al: 'r' }, { k: 'lp', label: 'Last paid', al: 'r' }],
      rows: ls.map((l) => { const lp = last.get(Number(l.item_id))?.rate || 0; return { i: l.name, q: `${Q(l.qty)} ${l.uom}`, r: inr(l.rate), lp: lp ? inr(lp) : '—', rTone: lp && N(l.rate) > lp ? 'warn' : '', _key: l.item_id }; }) });
    // the rates are checked here, on the order: the quotes it was chosen from
    const cmp = po.comparison_id ? await one(`SELECT id, chosen_supplier_id, decided_note FROM comparisons WHERE id = ?`, [po.comparison_id]) : null;
    if (cmp) {
      const qs = await quotesOf(cmp);
      out.kv.push(['Lowest landed', qs.lowest], ['Why this supplier', qs.reason]);
      out.tables.push(qs.table);
    }
    out.plan = { title: 'Delivers to', places: [{ name: po.to_name, items: ls.map((l) => `${Q(l.qty)} ${l.uom} ${l.name}`).join(', ') }] };
    out.open = `/purchase-orders/${id}`;
  } else if (type === 'BILL') {
    const b = await one(`SELECT v.* FROM v_bill_status v WHERE v.bill_id = ?`, [id]);
    if (!b) throw notFound('No such bill');
    out.docNo = b.doc_no; siteName = b.site_name;
    out.kv = [['Project', b.site_name], ['Client', b.client_name || '—'], ['RA number', b.ra_no], ['Value', inr(b.bill_value)]];
    const sh = await require('../modules/billdesk.routes').sheetOf(b.site_id, id);
    const ls = (sh?.lines || []).filter((l) => l.cur > 0);
    const flag = (l) => { const after = l.till + l.cur; return after > l.contract + 0.0005 ? { k: 'contract', by: after - l.contract } : after > l.ind + 0.0005 ? { k: 'indent', by: after - l.ind } : null; };
    const flags = ls.filter(flag);
    if (flags.length && b.status !== 'RAISED') {
      out.banners.push({ tone: 'warn', text: `${flags.length} ${flags.length === 1 ? 'line is' : 'lines are'} billed past what is indented: ${flags.map((l) => { const f = flag(l); return `line ${l.ln} by ${Q(f.by)} ${l.unit}${f.k === 'contract' ? ' (past the contract too)' : ''}`; }).join(', ')}.` });
    }
    const prevName = sh?.prev ? `RA-${sh.prev.ra}` : null;
    out.tables.push({ title: 'Lines', sub: `Quantities in each line’s unit · billed till date is every bill raised before RA-${b.ra_no}`, minw: 820,
      cols: [{ k: 'd', label: 'Line', sub: 'u', clamp: true }, { k: 'i', label: 'Indented till date', al: 'r' }, { k: 'pv', label: prevName ? `Previous · ${prevName}` : 'Previous bill', al: 'r' }, { k: 't', label: 'Billed till date', al: 'r' }, { k: 'q', label: 'This bill', al: 'r' }, { k: 'a', label: 'Amount', al: 'r' }],
      rows: ls.map((l) => { const f = flag(l); return { d: `${l.ln}. ${l.desc}`, u: `${l.unit} · ${inr(l.rate)} a ${l.unit}${f ? ` · ${Q(f.by)} past the ${f.k}` : ''}`, i: Q(l.ind), pv: l.prev ? Q(l.prev) : '—', t: Q(l.till), q: Q(l.cur), qTone: f ? (f.k === 'contract' ? 'bad' : 'warn') : '', a: inr(l.cur * l.rate), _key: l.woLineId }; }) });
    out.open = `/billing/bills/${id}`;
  } else if (type === 'EXPENSE') {
    const e = await one(`SELECT v.*, s.gm_user_id, gu.name AS gm, x.level, x.level1_amount, x.level1_note, x.level1_at, l1.name AS level1_by_name,
                                x.level2_amount, x.level2_note, x.level2_at, l2.name AS level2_by_name
                           FROM v_site_expense v JOIN site_expenses x ON x.id = v.expense_id JOIN sites s ON s.id = v.site_id
                           LEFT JOIN users gu ON gu.id = s.gm_user_id LEFT JOIN users l1 ON l1.id = x.level1_by
                           LEFT JOIN users l2 ON l2.id = x.level2_by WHERE v.expense_id = ?`, [id]);
    if (!e) throw notFound('No such claim');
    out.docNo = e.doc_no; siteName = e.site_name;
    out.kv = [['Project', e.site_name], ['Claimed by', e.raised_by_name || '—', iso(e.spent_on)], ['Category', e.category], ['Claimed', inr(e.claimed_amount)]];
    if (e.paid_to) out.kv.push(['Paid to', e.paid_to]);
    if (e.bill_no) out.kv.push(['Bill number', e.bill_no]);
    out.text = e.description;
    out.photos = await many(`SELECT name, mime AS type, data AS src, added_on AS at FROM site_expense_photos WHERE expense_id = ? ORDER BY sort_no, id`, [id]);
    // three desks, one after another: the site's GM, Accounts, then Management
    pending = e.status === 'SUBMITTED';
    const lv = Number(e.level || 1);
    const [mgmt, acc] = await Promise.all([
      many(`SELECT name FROM users WHERE department = 'Management' AND is_active = 1 ORDER BY id`),
      many(`SELECT name FROM users WHERE department = 'Accounts' AND is_active = 1 ORDER BY id`)]);
    can = pending && ((lv === 1 && (e.gm_user_id ? Number(e.gm_user_id) === me : user?.department === 'Management'))
      || (lv === 2 && user?.department === 'Accounts') || (lv >= 3 && user?.department === 'Management'));
    waiting = !pending ? [] : lv === 1 ? [e.gm || 'the GM'] : lv === 2 ? acc.map((u) => u.name) : mgmt.map((u) => u.name);
    // a project with no GM: the claim starts at Accounts, and two desks decide it
    const noGm = !e.gm_user_id && !e.level1_at && lv > 1;
    out.level = noGm ? lv - 1 : lv; out.levels = noGm ? 2 : 3;
    out.next = lv === 1 ? 'Accounts' : lv === 2 ? 'Management' : null;
    const fin = e.status === 'APPROVED' || e.status === 'REJECTED';
    const stepState = (n) => (lv > n || (e.status === 'APPROVED' && n <= 3) ? 'APPROVED' : pending && lv === n ? 'WAITING'
      : !pending && lv === n && !fin ? e.status : e.status === 'REJECTED' && lv === n ? 'REJECTED' : 'NOT_YET');
    out.chainSteps = [
      { level: 1, role: 'General Manager', by: e.level1_by_name || e.gm || 'the GM', state: e.level1_at ? 'APPROVED' : stepState(1), at: e.level1_at },
      { level: 2, role: 'Accounts', by: e.level2_by_name || acc.map((u) => u.name).join(' or ') || 'Accounts', state: e.level2_at ? 'APPROVED' : stepState(2), at: e.level2_at },
      { level: 3, role: 'Management', by: fin ? (e.decided_by_name || 'Management') : mgmt.map((u) => u.name).join(' or '),
        state: e.status === 'APPROVED' ? 'APPROVED' : e.status === 'REJECTED' && lv === 3 ? 'REJECTED' : pending && lv === 3 ? 'WAITING' : 'NOT_YET', at: fin ? e.decided_at : null },
    ].slice(noGm ? 1 : 0).map((x, n) => ({ ...x, level: n + 1 }));
    out.trail = { waitingSince: lv === 3 ? (e.level2_at || e.level1_at) : lv === 2 ? (e.level1_at || e.submitted_at) : e.submitted_at, status: e.status };
    // every figure on the way, so the next desk starts from the last one allowed
    out.steps = [
      { k: 'claimed', label: 'Claimed by the site', amount: N(e.claimed_amount), by: e.raised_by_name || null },
      e.level1_amount != null ? { k: 'gm', label: 'Allowed by the GM', amount: N(e.level1_amount), by: e.level1_by_name, note: e.level1_note, at: e.level1_at } : null,
      e.level2_amount != null ? { k: 'acc', label: 'Allowed by Accounts', amount: N(e.level2_amount), by: e.level2_by_name, note: e.level2_note, at: e.level2_at } : null,
      e.approved_amount != null ? { k: 'final', label: e.status === 'REJECTED' ? 'Refused' : 'Approved by Management', amount: N(e.approved_amount), by: e.decided_by_name, note: e.decision_note, at: e.decided_at } : null,
    ].filter(Boolean);
    const last = e.level2_amount ?? e.level1_amount;
    if (last != null) { out.allowed = N(last); out.allowedNote = e.level2_note || e.level1_note || null; }
    out.amount = N(e.claimed_amount);
    out.incoming = last != null ? N(last) : N(e.claimed_amount);
    out.history = (await many(
      `SELECT ev.id, ev.action, ev.amount, ev.note, ev.created_at AS at, u.name AS by_name, u.department AS dept
         FROM site_expense_events ev LEFT JOIN users u ON u.id = ev.user_id WHERE ev.expense_id = ? ORDER BY ev.id`, [id]))
      .map((h) => ({ ...h, amount: h.amount == null ? null : N(h.amount) }));
    out.canComment = !!user && e.status !== 'DRAFT';
    out.open = '/site/expenses';
  } else if (type === 'DAMAGE') {
    const n = await one(`SELECT n.*, s.name AS store, u.name AS by_name FROM stock_loss_notes n JOIN sites s ON s.id = n.store_id LEFT JOIN users u ON u.id = n.reported_by WHERE n.id = ?`, [id]);
    if (!n) throw notFound('No such note');
    out.docNo = n.doc_no; siteName = n.store;
    const lv = Number(n.level);
    out.kv = [['Store', n.store], ['Reported by', n.by_name || '—', iso(n.reported_on)],
      ['How it was found', { AUDIT: `Stock audit ${n.ref_no || ''}`.trim(), DISPATCH: `While packing ${n.ref_no || 'a challan'}`, DIRECT: 'Reported at the store' }[n.source] || '—'],
      ['What happens', lv === 1 ? 'Procurement checks it; PRN quantities go back to buy again' : 'Management approves; then the stock comes off']];
    const ls = await many(`SELECT l.kind, l.qty, it.name, it.code, u.code AS uom, i.doc_no AS prn FROM stock_loss_lines l JOIN items it ON it.id = l.item_id JOIN uoms u ON u.id = it.uom_id LEFT JOIN indents i ON i.id = l.indent_id WHERE l.note_id = ? ORDER BY l.id`, [id]);
    out.tables.push({ title: 'What was found', cols: [{ k: 'k', label: 'Kind', kind: 'tag' }, { k: 'i', label: 'Item', sub: 'c' }, { k: 'q', label: 'Qty', al: 'r' }, { k: 'p', label: 'Set aside for' }],
      rows: ls.map((l, i) => ({ k: [{ DAMAGED: 'Damaged', MISSING: 'Missing', EXTRA: 'Found extra' }[l.kind], l.kind === 'EXTRA' ? 'info' : 'stopped'], i: l.name, c: l.code, q: `${Q(l.qty)} ${l.uom}`, p: l.prn || '—', _key: i })) });
    pending = n.status === 'PENDING';
    const procs = await many(`SELECT id, name FROM users WHERE department = ? AND is_active = 1 ORDER BY name`, [lv === 1 ? 'Procurement' : 'Management']);
    const ok = procs.filter((u) => lv === 1 || Number(u.id) !== Number(n.checked_by || 0));
    can = pending && ok.some((u) => Number(u.id) === me);
    waiting = pending ? ok.map((u) => u.name) : [];
    out.level = lv; out.levels = 2;
    out.chainSteps = [
      { level: 1, role: 'Procurement', who: lv === 1 && pending ? waiting : [], by: n.checked_by ? (await one(`SELECT name FROM users WHERE id = ?`, [n.checked_by]))?.name : null, at: n.checked_at,
        state: n.checked_by ? 'APPROVED' : n.status === 'REFUSED' && lv === 1 ? 'RETURNED' : pending ? 'WAITING' : 'LATER' },
      { level: 2, role: 'Management', who: lv === 2 && pending ? waiting : [], by: n.decided_by && n.status === 'APPROVED' ? (await one(`SELECT name FROM users WHERE id = ?`, [n.decided_by]))?.name : null, at: n.decided_at,
        state: n.status === 'APPROVED' ? 'APPROVED' : n.status === 'REFUSED' && lv === 2 ? 'RETURNED' : pending && lv === 2 ? 'WAITING' : 'LATER' }];
    out.open = `/store/losses/${id}`;
  } else if (type === 'TRANSFER') {
    const r = await one(`SELECT v.*, f.head_user_id, f.keeper_user_id, f.pm_user_id, u.name AS head FROM v_tr_status v JOIN sites f ON f.id = v.from_site_id LEFT JOIN users u ON u.id = f.head_user_id WHERE v.tr_id = ?`, [id]);
    if (!r) throw notFound('No such request');
    out.docNo = r.doc_no; siteName = r.from_name;
    const ls = await many(`SELECT l.item_id, l.qty, it.name, u.code AS uom,
                                  (SELECT COALESCE(SUM(m.qty), 0) FROM stock_movements m WHERE m.site_id = ? AND m.item_id = l.item_id) AS hand
                             FROM transfer_request_lines l JOIN items it ON it.id = l.item_id JOIN uoms u ON u.id = it.uom_id WHERE l.tr_id = ?`, [r.from_site_id, id]).catch(() => []);
    out.kv = [['Send', ls.map((l) => `${Q(l.qty)} ${l.uom} ${l.name}`).join(', ') || '—'], ['From', r.from_name], ['To', r.to_name], ['For', r.indent_no || `${r.to_name}'s own request, approved by Procurement`],
      ['Your site holds', ls.map((l) => `${Q(l.hand)} ${l.uom}`).join(', ') || '—'], ['Asked by', r.raised_by_name || '—', iso(r.request_date)]];
    out.text = r.note ? `“${r.note}”` : null;
    pending = r.status === 'SUBMITTED';
    can = pending && [r.head_user_id, r.keeper_user_id, r.pm_user_id].map(Number).includes(me);
    waiting = pending ? [r.from_name] : [];
    out.open = `/site/transfers?tab=send`;
  } else if (type === 'SITE_TRANSFER') {
    // TI: a site asks another site for material; Procurement approves it first
    const r = await one(`SELECT v.* FROM v_tr_status v WHERE v.tr_id = ?`, [id]);
    if (!r) throw notFound('No such request');
    out.docNo = r.doc_no; siteName = r.to_name;
    const ls = await many(`SELECT l.qty, it.code, it.name, u.code AS uom,
                                  (SELECT COALESCE(SUM(m.qty), 0) FROM stock_movements m WHERE m.site_id = ? AND m.item_id = l.item_id) AS there,
                                  (SELECT COALESCE(SUM(m.qty), 0) FROM stock_movements m WHERE m.site_id = ? AND m.item_id = l.item_id) AS here,
                                  l.remark
                             FROM transfer_request_lines l JOIN items it ON it.id = l.item_id JOIN uoms u ON u.id = it.uom_id
                            WHERE l.tr_id = ? ORDER BY it.name`, [r.from_site_id, r.to_site_id, id]);
    out.kv = [['Asked by', r.to_name, r.raised_by_name || null], ['Asks', r.from_name], ['Raised', iso(r.request_date)], ['Needed by', iso(r.needed_by) || '—']];
    out.text = r.note ? `“${r.note}”` : null;
    const short = ls.filter((l) => N(l.qty) > N(l.there) + 0.0005);
    if (short.length) out.banners.push({ tone: 'warn', text: `${r.from_name} now holds less than is asked of ${short.length} ${short.length === 1 ? 'item' : 'items'}. It can send only what it has.` });
    out.tables.push({ title: 'What it asks for', sub: `Quantities only · no PRN behind it`,
      cols: [{ k: 'i', label: 'Item', sub: 'c' }, { k: 'q', label: 'Asked', al: 'r' }, { k: 't', label: `${r.from_name} holds`, al: 'r' }, { k: 'h', label: `${r.to_name} holds`, al: 'r' }],
      rows: ls.map((l, i) => ({ i: l.name, c: l.remark ? `${l.code} · ${l.remark}` : l.code, q: `${Q(l.qty)} ${l.uom}`, t: Q(l.there), tTone: N(l.qty) > N(l.there) + 0.0005 ? 'bad' : '', h: Q(l.here), _key: i })) });
    pending = r.status === 'PENDING';
    can = pending && user?.department === 'Procurement';
    waiting = pending ? ['Procurement'] : [];
    out.open = `/site/transfers/${id}`;
  } else if (type === 'STORE_TRANSFER') {
    // ST: one central store sends stock to another; Procurement approves it first
    const r = await one(`SELECT v.* FROM v_tr_status v WHERE v.tr_id = ? AND v.origin = 'STORES'`, [id]);
    if (!r) throw notFound('No such store transfer');
    out.docNo = r.doc_no; siteName = r.from_name;
    const ls = await many(`SELECT l.qty, l.item_id, it.code, it.name, u.code AS uom, l.remark,
                                  (SELECT COALESCE(SUM(m.qty), 0) FROM stock_movements m WHERE m.site_id = ? AND m.item_id = l.item_id) AS there,
                                  (SELECT COALESCE(SUM(m.qty), 0) FROM stock_movements m WHERE m.site_id = ? AND m.item_id = l.item_id) AS here,
                                  -- what the receiving store's branch is still waiting for on approved PRNs
                                  (SELECT COALESCE(SUM(f.to_deliver_qty), 0) FROM v_indent_item_flow f JOIN indents i ON i.id = f.indent_id
                                    JOIN sites s ON s.id = i.site_id JOIN sites ts ON ts.id = ?
                                    WHERE f.item_id = l.item_id AND i.status = 'APPROVED' AND s.branch_id = ts.branch_id) AS wanted
                             FROM transfer_request_lines l JOIN items it ON it.id = l.item_id JOIN uoms u ON u.id = it.uom_id
                            WHERE l.tr_id = ? ORDER BY it.name`, [r.from_site_id, r.to_site_id, r.to_site_id, id]);
    out.kv = [['From', r.from_name], ['To', r.to_name], ['Raised by', r.raised_by_name || '—', iso(r.request_date)], ['Needed by', iso(r.needed_by) || '—']];
    out.text = r.note ? `“${r.note}”` : null;
    out.tables.push({ title: 'What goes', sub: `Held at ${r.from_name} from the moment it was raised · quantities only`,
      cols: [{ k: 'i', label: 'Item', sub: 'c' }, { k: 'q', label: 'To send', al: 'r' }, { k: 't', label: `${r.from_name} holds`, al: 'r' },
        { k: 'h', label: `${r.to_name} holds`, al: 'r' }, { k: 'w', label: 'Its branch still needs', al: 'r' }],
      rows: ls.map((l, i) => ({ i: l.name, c: l.remark ? `${l.code} · ${l.remark}` : l.code, q: `${Q(l.qty)} ${l.uom}`, t: Q(l.there),
        h: Q(l.here), w: N(l.wanted) > 0.0005 ? Q(l.wanted) : '—', _key: i })) });
    pending = r.status === 'PENDING';
    can = pending && user?.department === 'Procurement';
    waiting = pending ? ['Procurement'] : [];
    out.open = `/store/transfers/${id}`;
  } else {
    throw notFound('No such kind of document');
  }

  out.sub = `${siteName}${type === 'DAMAGE' || type === 'EXPENSE' ? ' · level ' + out.level + ' of ' + (out.levels || 2) : trail && Number(trail.levels) > 1 ? ` · level ${trail.level} of ${trail.levels}` : ' · one signature'}`;
  out.trail = trail || out.trail || null;
  out.can = can;
  // a Management person at level 1 of two may sign both at once; once done, the sheet says one person signed
  out.canBoth = !!trail?.canBoth;
  out.oneSigner = !!trail?.oneSigner;
  out.pending = pending;
  out.waiting = waiting;
  out.level = out.level || (trail ? Number(trail.level) : 1);
  out.levels = out.levels || (trail ? Number(trail.levels) : 1);
  out.signedMe = !!trail && trail.steps?.some((s) => s.state === 'APPROVED' && s.byId === me);
  if (trail && !out.signedMe) {
    const c = await one(`SELECT level1_by FROM approval_chains WHERE doc_type = ? AND doc_id = ?`, [type, id]);
    out.signedMe = Number(c?.level1_by || 0) === me && me > 0;
  }
  return out;
}

module.exports = { sheet, TYPE };
