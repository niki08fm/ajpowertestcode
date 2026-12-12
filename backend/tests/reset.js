'use strict';
/**
 * Emptying the transactional tables between suites.
 *
 * One list, in one place, in dependency order — a suite that keeps its
 * own copy falls behind the schema and fails on a foreign key the next
 * time a table is added.
 *
 * Masters (items, users, branches, uoms, makes) are left alone; they are
 * seeded, not written by tests.
 */
const TABLES = [
  'sourcing_reviews',
  // the approval chain first: it points at sites, and at the documents
  // in every list below it
  'approval_chain_events', 'approval_chains',
  // dispatch instructions point at challan lines, PRNs, POs and GRNs
  'site_recon_events', 'site_recon_lines', 'site_recons',
  'stock_loss_photos', 'stock_loss_line_instructions', 'stock_loss_events', 'stock_loss_lines', 'stock_audits', 'stock_loss_notes',
  'procure_cart_entries', 'po_line_store_requests',
  'store_request_cart', 'store_request_lines', 'store_requests',
  'dc_line_instructions', 'dispatch_instructions',
  // the store, newest first
  'dc_acknowledgement_lines', 'dc_acknowledgements',
  'dc_line_indents', 'dc_line_trs', 'delivery_challan_lines', 'delivery_challans',
  // procurement
  'stock_movements',
  'goods_receipt_lines', 'goods_receipts',
  'po_line_indents', 'purchase_order_lines', 'purchase_order_indents',
  'po_events', 'purchase_orders',
  'comparison_quotes', 'comparison_suppliers', 'comparison_items',
  'comparison_indents', 'comparisons',
  'supplier_makes', 'suppliers',
  // billing
  'bill_event_lines', 'bill_events', 'bill_step_qty', 'bill_lines', 'bills',
  // transfer between sites, sourced by the store
  'tr_events', 'transfer_request_lines', 'transfer_requests',
  // site
  'site_expense_photos', 'site_expense_events', 'site_expenses',
  'stock_return_lines', 'stock_returns',
  'consumption_lines', 'consumptions',
  'indent_events', 'indent_lines', 'indents',
  // planning
  'boq_amendment_new_items', 'boq_amendment_new_lines', 'boq_amendment_lines',
  'boq_line_makes', 'boq_lines', 'boq_wo_lines',
  // a line added by an amendment names it, and an amendment names its BOQ
  'work_order_drafts', 'work_order_lines', 'boq_amendments', 'boqs', 'work_orders',
  'site_team', 'sites',
];

async function resetTransactional(pool) {
  for (const t of TABLES) await pool.query(`DELETE FROM ${t}`);
  await pool.query('DELETE FROM doc_counters');
  await pool.query(`DELETE FROM item_code_counters WHERE category_code IN ('ST','GD','SUP')`);
  // An item with two or more makes is never ordered without one (the PRN
  // asks). The suites are about other things and raise PRNs without a make,
  // so their items carry no master makes; tests/prn_makes.test.js gives
  // items makes and checks the rule itself.
  await pool.query('DELETE FROM item_makes');
}

module.exports = { TABLES, resetTransactional };
