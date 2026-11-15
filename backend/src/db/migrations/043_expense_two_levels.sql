-- =====================================================================
-- A site expense is approved twice (15 Nov 2026): level 1 by the site's
-- General Manager, level 2 by Management.
--
-- The claim stays SUBMITTED while it waits at either level; `level` says
-- which. What the GM allowed at level 1 is kept beside the claim
-- (level1_amount), so Management sees both figures. approved_amount stays
-- NULL until Management decides, so nothing is a cost before then.
--
-- A Management person deciding at level 1 (the site has no GM, or its GM
-- is a Management login) settles the claim in one go, as on every other
-- two-level document.
--
-- Additive only: five new columns. Claims already decided are untouched;
-- claims waiting today stay at level 1, with their GM.
-- =====================================================================

ALTER TABLE site_expenses
  ADD COLUMN level          TINYINT UNSIGNED NOT NULL DEFAULT 1 AFTER status,
  ADD COLUMN level1_by      INT UNSIGNED     NULL AFTER level,
  ADD COLUMN level1_at      DATETIME         NULL AFTER level1_by,
  ADD COLUMN level1_amount  DECIMAL(18,2)    NULL AFTER level1_at,
  ADD COLUMN level1_note    VARCHAR(400)     NULL AFTER level1_amount;
