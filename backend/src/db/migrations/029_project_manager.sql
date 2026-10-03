-- =====================================================================
--  The project engineer, and the project manager.
--
--  The person a site names to run it (head_user_id) is now called its
--  project engineer. Only the name changes; the column stays.
--
--  The project manager is a new role. On the projects they manage they
--  do everything a Site login does, and one thing more: a PRN raised
--  there by anybody else is theirs to approve, and theirs alone — one
--  signature, not the GM and then Management. A PRN they raise
--  themselves still goes the GM and then Management, so nobody approves
--  their own (lib/approvals.js).
--
--  Nullable: the sites already here have no project manager, and their
--  PRNs keep going the GM and then Management until Planning names one.
-- =====================================================================

ALTER TABLE sites
  ADD COLUMN pm_user_id INT UNSIGNED NULL AFTER head_user_id,
  ADD CONSTRAINT fk_site_pm FOREIGN KEY (pm_user_id) REFERENCES users (id);

-- One project manager login, so the role can be tried in the trial;
-- Management adds the rest. It takes the next free E-number, because
-- the Users screen has handed out codes past the seeded ones.
INSERT INTO users (emp_code, name, email, department)
SELECT CONCAT('E', LPAD(last_code.n + 1, 3, '0')), 'Meera Iyer', 'meera@ajpower.test', 'Project Manager'
  FROM (SELECT COALESCE(MAX(CAST(SUBSTRING(emp_code, 2) AS UNSIGNED)), 0) AS n
          FROM users WHERE emp_code REGEXP '^E[0-9]+$') last_code
 WHERE NOT EXISTS (SELECT 1 FROM users WHERE email = 'meera@ajpower.test');
