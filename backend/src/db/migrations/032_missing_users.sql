-- =====================================================================
--  032_missing_users.sql
--
--  Migration 028 inserted kavya (E007), deepak (E008 implied), and
--  meera (from 029_project_manager) guarded by emp_code uniqueness.
--  Those emp_codes were already taken by other users in this deployment,
--  so the three accounts were silently skipped.
--
--  This migration re-inserts them using the next available emp_codes,
--  guarded by email so re-running is safe.
--  The setup.js startup script will assign the trial password to any
--  user whose password_hash is NULL.
-- =====================================================================

INSERT INTO users (emp_code, name, email, department)
SELECT 'E010', 'Kavya Reddy', 'kavya@ajpower.test', 'General Manager'
 WHERE NOT EXISTS (SELECT 1 FROM users WHERE email = 'kavya@ajpower.test');

INSERT INTO users (emp_code, name, email, department)
SELECT 'E011', 'Deepak Shetty', 'deepak@ajpower.test', 'Management'
 WHERE NOT EXISTS (SELECT 1 FROM users WHERE email = 'deepak@ajpower.test');

INSERT INTO users (emp_code, name, email, department)
SELECT 'E012', 'Meera Iyer', 'meera@ajpower.test', 'Project Manager'
 WHERE NOT EXISTS (SELECT 1 FROM users WHERE email = 'meera@ajpower.test');
