-- =====================================================================
--  055_site_without_gm.sql   (client, 27 Dec 2026)
--
--  A project may have no general manager, as it may have no project
--  manager. Whoever a project does not have is skipped in its
--  approvals and the next level signs directly (lib/approvals.js, 3c).
--  Nothing that exists changes: every project has its GM until Planning
--  sets it to None.
-- =====================================================================
ALTER TABLE sites DROP CHECK ck_site_gm;
