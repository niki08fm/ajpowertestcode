-- =====================================================================
--  Work order drafts.
--
--  A long work order takes days to type. Planning's screen saves the
--  lines here on its own every few seconds, so nothing is lost when a
--  browser closes. One draft per site; a site not created yet keeps its
--  draft against the person typing it (site_id NULL, created_by).
--  The draft is deleted when it becomes the work order.
-- =====================================================================

CREATE TABLE IF NOT EXISTS work_order_drafts (
  id            INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  site_id       INT UNSIGNED  NULL,
  client_wo_no  VARCHAR(64)   NULL,
  project_json  JSON          NULL,     -- step 1 of a new site, before it exists
  lines_json    JSON          NOT NULL,
  created_by    INT UNSIGNED  NULL,
  updated_by    INT UNSIGNED  NULL,
  created_at    TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_wod_site (site_id),
  KEY ix_wod_by (created_by, updated_at),
  CONSTRAINT fk_wod_site FOREIGN KEY (site_id)    REFERENCES sites (id) ON DELETE CASCADE,
  CONSTRAINT fk_wod_cby  FOREIGN KEY (created_by) REFERENCES users (id),
  CONSTRAINT fk_wod_uby  FOREIGN KEY (updated_by) REFERENCES users (id)
) ENGINE=InnoDB;
