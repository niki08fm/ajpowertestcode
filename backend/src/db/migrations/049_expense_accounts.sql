-- =====================================================================
-- An expense claim passes three desks (28 Nov 2026): the site's General
-- Manager, then Accounts, then Management.
--
--   level 1  the site's GM
--   level 2  Accounts
--   level 3  Management               settles it; only now is it a cost
--
-- At every desk the claim can be approved in full, approved for less
-- (or more, up to what was claimed) than the desk before allowed,
-- refused, or sent back to the site; and anyone on the way can write a
-- comment without deciding. What the GM allowed stays in level1_*, what
-- Accounts allowed in level2_*, so Management sees every figure.
--
-- Additive: four new columns. A claim that was waiting with Management
-- (old level 2) stays with Management, now level 3; a claim with the GM
-- stays with the GM and goes on to Accounts after.
-- =====================================================================

ALTER TABLE site_expenses
  ADD COLUMN level2_by      INT UNSIGNED  NULL AFTER level1_note,
  ADD COLUMN level2_at      DATETIME      NULL AFTER level2_by,
  ADD COLUMN level2_amount  DECIMAL(18,2) NULL AFTER level2_at,
  ADD COLUMN level2_note    VARCHAR(400)  NULL AFTER level2_amount;

UPDATE site_expenses SET level = 3 WHERE status = 'SUBMITTED' AND level = 2;
