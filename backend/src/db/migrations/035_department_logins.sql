-- =====================================================================
--  035_department_logins.sql
--
--  Switch the trial login emails from person names to department names,
--  so the login screen reads like a role picker, not a staff directory.
--
--  Explicit per-email UPDATEs, not ROW_NUMBER: the number each user gets
--  is fixed by this file and by the seed, so the two never disagree.
--  Seeds run after migrations on a fresh database, so the seed carries
--  the department emails directly (001_reference.sql); this migration
--  handles the users migrations created (027, 028, 029, 032) whose
--  emails still hold the old person names.
--
--  Management has two logins: management1 (Anil, E005) and
--  management2 (Deepak, E006). Site has two: site1 (Ravi, E002) and
--  site2 (Vikram, E004). Every other department has one.
--
--  Each rename is skipped where the department email is already taken,
--  so a live database where someone already made that login keeps it
--  and the server still starts.
-- =====================================================================

UPDATE users SET email = 'management2@ajpower.test' WHERE email = 'deepak@ajpower.test'
   AND NOT EXISTS (SELECT 1 FROM (SELECT email FROM users) u WHERE u.email = 'management2@ajpower.test');
UPDATE users SET email = 'generalmanager@ajpower.test' WHERE email = 'kavya@ajpower.test'
   AND NOT EXISTS (SELECT 1 FROM (SELECT email FROM users) u WHERE u.email = 'generalmanager@ajpower.test');
UPDATE users SET email = 'procurement@ajpower.test' WHERE email = 'prakash@ajpower.test'
   AND NOT EXISTS (SELECT 1 FROM (SELECT email FROM users) u WHERE u.email = 'procurement@ajpower.test');
UPDATE users SET email = 'billing@ajpower.test' WHERE email = 'lakshmi@ajpower.test'
   AND NOT EXISTS (SELECT 1 FROM (SELECT email FROM users) u WHERE u.email = 'billing@ajpower.test');
UPDATE users SET email = 'projectmanager@ajpower.test' WHERE email = 'meera@ajpower.test'
   AND NOT EXISTS (SELECT 1 FROM (SELECT email FROM users) u WHERE u.email = 'projectmanager@ajpower.test');
UPDATE users SET email = 'planning@ajpower.test' WHERE email = 'suresh@ajpower.test'
   AND NOT EXISTS (SELECT 1 FROM (SELECT email FROM users) u WHERE u.email = 'planning@ajpower.test');
UPDATE users SET email = 'site1@ajpower.test' WHERE email = 'ravi@ajpower.test'
   AND NOT EXISTS (SELECT 1 FROM (SELECT email FROM users) u WHERE u.email = 'site1@ajpower.test');
UPDATE users SET email = 'store@ajpower.test' WHERE email = 'imran@ajpower.test'
   AND NOT EXISTS (SELECT 1 FROM (SELECT email FROM users) u WHERE u.email = 'store@ajpower.test');
UPDATE users SET email = 'site2@ajpower.test' WHERE email = 'vikram@ajpower.test'
   AND NOT EXISTS (SELECT 1 FROM (SELECT email FROM users) u WHERE u.email = 'site2@ajpower.test');
UPDATE users SET email = 'management1@ajpower.test' WHERE email = 'anil@ajpower.test'
   AND NOT EXISTS (SELECT 1 FROM (SELECT email FROM users) u WHERE u.email = 'management1@ajpower.test');
