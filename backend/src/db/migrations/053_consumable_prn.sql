-- =====================================================================
--  053_consumable_prn.sql
--
--  The consumables PRN (CPRN/…). A site asks for tape, cable ties, screws
--  and other items used up on site. They are not on the BOQ, so the PRN
--  names items of the item master and no BOQ line, and nothing on it is
--  ever counted against the BOQ or billed.
--
--  One approval: the site's project manager; the GM when the project
--  manager raised it or the site has none (approval_chains.gm_only).
--  From there it is a PRN like any other: Procurement decides, the store
--  sends, the site receives.
--
--  Additive: a third kind of PRN, two columns that may now be empty, one
--  new column, and the roll-up view keeps lines that have no BOQ line.
-- =====================================================================
ALTER TABLE indents
  MODIFY COLUMN kind ENUM('DEMAND','REPLACEMENT','CONSUMABLE') NOT NULL DEFAULT 'DEMAND',
  MODIFY COLUMN boq_id INT UNSIGNED NULL;

ALTER TABLE indent_lines
  MODIFY COLUMN boq_line_id INT UNSIGNED NULL;

ALTER TABLE approval_chains
  ADD COLUMN gm_only TINYINT(1) NOT NULL DEFAULT 0 AFTER levels;

INSERT IGNORE INTO makes (name) VALUES ('GENERAL');

-- as in 007, but a line with no BOQ line stays
CREATE OR REPLACE VIEW v_indent_rollup AS
SELECT
  il.indent_id,
  il.item_id,
  il.make_id,
  it.code AS item_code,
  it.name AS item_name,
  u.code  AS uom,
  mk.name AS make_name,
  SUM(il.qty) AS qty,
  COUNT(*)    AS from_lines,
  GROUP_CONCAT(bl.sno ORDER BY bl.sno SEPARATOR ', ') AS boq_snos
FROM indent_lines il
LEFT JOIN boq_lines bl ON bl.id = il.boq_line_id
JOIN items it     ON it.id = il.item_id
JOIN uoms u       ON u.id  = it.uom_id
LEFT JOIN makes mk ON mk.id = il.make_id
GROUP BY il.indent_id, il.item_id, il.make_id, it.code, it.name, u.code, mk.name;
