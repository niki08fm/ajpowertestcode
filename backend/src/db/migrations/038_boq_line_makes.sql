-- =====================================================================
--  038_boq_line_makes.sql
--
--  Makes in order of preference. Planning picks one or more makes for
--  each BOQ item; they are numbered Preference 1, 2, 3 … in the order
--  picked. A PRN takes Preference 1 unless the site picks another make
--  from the same list, and Procurement buys the make on the PRN.
--
--  boq_lines.make_id stays, and always holds Preference 1, so anything
--  that reads the single make keeps working.
--
--  Additive only; safe to re-run.
-- =====================================================================
CREATE TABLE IF NOT EXISTS boq_line_makes (
  boq_line_id INT UNSIGNED     NOT NULL,
  make_id     INT UNSIGNED     NOT NULL,
  pref        TINYINT UNSIGNED NOT NULL,
  PRIMARY KEY (boq_line_id, pref),
  UNIQUE KEY uq_blm_make (boq_line_id, make_id),
  CONSTRAINT fk_blm_line FOREIGN KEY (boq_line_id) REFERENCES boq_lines (id) ON DELETE CASCADE,
  CONSTRAINT fk_blm_make FOREIGN KEY (make_id)     REFERENCES makes (id)
) ENGINE=InnoDB;

-- every make already chosen becomes that item's Preference 1
INSERT IGNORE INTO boq_line_makes (boq_line_id, make_id, pref)
SELECT id, make_id, 1 FROM boq_lines WHERE make_id IS NOT NULL;
