-- =====================================================================
--  A work order line is the client's wording, and some clients write a
--  page for one line. 500 characters cut them off, so there is no
--  limit now beyond what MEDIUMTEXT holds (16 MB).
-- =====================================================================

ALTER TABLE work_order_lines MODIFY COLUMN description MEDIUMTEXT NOT NULL;
