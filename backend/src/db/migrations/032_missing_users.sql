-- =====================================================================
--  032_missing_users.sql
--
--  Migration 028 inserted kavya (E007), deepak (E008 implied), and
--  meera (from 029_project_manager) guarded by emp_code uniqueness.
--  Those emp_codes were already taken by other users in this deployment,
--  so the three accounts were silently skipped.
--
--  This migration re-inserts them, guarded by email so re-running is
--  safe. Each takes the next free E-number at the moment it is added:
--  an emp_code written into this file (E010 …) can already belong to
--  somebody in a live database, and the insert then fails on the unique
--  key and stops the server from starting.
--  The setup.js startup script will assign the trial password to any
--  user whose password_hash is NULL.
-- =====================================================================

INSERT INTO users (emp_code, name, email, department)
SELECT CONCAT('E', LPAD(n.next_no, 3, '0')), 'Kavya Reddy', 'kavya@ajpower.test', 'General Manager'
  FROM (SELECT COALESCE(MAX(CAST(SUBSTRING(emp_code, 2) AS UNSIGNED)), 0) + 1 AS next_no
          FROM users WHERE emp_code REGEXP '^E[0-9]+$') n
 WHERE NOT EXISTS (SELECT 1 FROM (SELECT email FROM users) u WHERE u.email = 'kavya@ajpower.test');

INSERT INTO users (emp_code, name, email, department)
SELECT CONCAT('E', LPAD(n.next_no, 3, '0')), 'Deepak Shetty', 'deepak@ajpower.test', 'Management'
  FROM (SELECT COALESCE(MAX(CAST(SUBSTRING(emp_code, 2) AS UNSIGNED)), 0) + 1 AS next_no
          FROM users WHERE emp_code REGEXP '^E[0-9]+$') n
 WHERE NOT EXISTS (SELECT 1 FROM (SELECT email FROM users) u WHERE u.email = 'deepak@ajpower.test');

INSERT INTO users (emp_code, name, email, department)
SELECT CONCAT('E', LPAD(n.next_no, 3, '0')), 'Meera Iyer', 'meera@ajpower.test', 'Project Manager'
  FROM (SELECT COALESCE(MAX(CAST(SUBSTRING(emp_code, 2) AS UNSIGNED)), 0) + 1 AS next_no
          FROM users WHERE emp_code REGEXP '^E[0-9]+$') n
 WHERE NOT EXISTS (SELECT 1 FROM (SELECT email FROM users) u WHERE u.email = 'meera@ajpower.test');
