-- =====================================================================
-- Supplier invoices, and the Accounts login (26 Nov 2026).
--
-- Whoever receives against an order (the store, or a site for a direct
-- order) types the supplier's challan / invoice number on the goods
-- receipt, as always (goods_receipts.supplier_dc). That number is the
-- invoice: Procurement and Accounts read every one, with the items on it
-- at the rates the order agreed, by date and by supplier. A number left
-- blank at the gate is added on the GRN later.
--
-- Nothing is stored that can be worked out: an invoice's lines and
-- value are its GRNs' lines priced at the order's rates (v_grn_line).
-- One invoice may cover more than one delivery; it is one supplier's
-- invoice number, and every GRN that carries it.
--
-- No schema change: the number was always on the receipt. Additive:
-- one login.
-- =====================================================================

-- The Accounts login. Its password starts as the trial password, like
-- every other; Logins and access renames it or switches it off.
INSERT INTO users (emp_code, name, email, department)
SELECT CONCAT('E', LPAD(last_code.n + 1, 3, '0')), 'Accounts', 'accounts@ajpower.test', 'Accounts'
  FROM (SELECT COALESCE(MAX(CAST(SUBSTRING(emp_code, 2) AS UNSIGNED)), 0) AS n
          FROM users WHERE emp_code REGEXP '^E[0-9]+$') last_code
 WHERE NOT EXISTS (SELECT 1 FROM users WHERE email = 'accounts@ajpower.test');
