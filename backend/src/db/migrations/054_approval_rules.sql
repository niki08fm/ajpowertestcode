-- =====================================================================
--  054_approval_rules.sql   (client's rules, 27 Dec 2026)
--
--  1. A BOQ needs no approval. Planning locks it, and the site can raise
--     PRNs. Who locked it and when is kept on the BOQ. (A change after
--     that is a work order amendment, still signed by GM and Management.)
--  2. Every PRN ends with Management: the site's project manager, or the
--     GM when the project manager raised it or the site has none, and
--     then Management. Consumables PRNs too.
--
--  What was under way on the day:
--   - a BOQ waiting for its approvers goes back to Planning as a draft,
--     to be locked by them; its approval is closed, nothing on it changes
--   - a PRN waiting for its one signature now waits for Management after it
--   - PRNs already approved stay approved
-- =====================================================================
ALTER TABLE approval_chains
  MODIFY COLUMN status ENUM('PENDING','APPROVED','RETURNED','CLOSED') NOT NULL DEFAULT 'PENDING',
  ADD COLUMN pm_first TINYINT(1) NOT NULL DEFAULT 0 AFTER gm_only;

ALTER TABLE boqs
  ADD COLUMN locked_at DATETIME NULL AFTER submitted_at,
  ADD COLUMN locked_by INT UNSIGNED NULL AFTER locked_at;

-- the PRNs that went to a project manager, done or not
UPDATE approval_chains SET pm_first = 1 WHERE doc_type = 'PRN' AND levels = 1 AND gm_only = 0;
UPDATE approval_chains SET levels = 2, gm_only = 0 WHERE doc_type = 'PRN' AND levels = 1 AND status = 'PENDING';

-- BOQs locked so far: on their last signature
UPDATE boqs b JOIN approval_chains ac ON ac.doc_type = 'BOQ' AND ac.doc_id = b.id
   SET b.locked_at = COALESCE(ac.level2_at, b.submitted_at), b.updated_at = b.updated_at WHERE b.status = 'LOCKED';
UPDATE boqs SET locked_at = COALESCE(submitted_at, updated_at), updated_at = updated_at WHERE status = 'LOCKED' AND locked_at IS NULL;

INSERT INTO audit_log (entity, entity_id, doc_no, action, detail)
SELECT 'BOQ', id, doc_no, 'Back to draft', 'BOQs no longer need approval: Planning locks it' FROM boqs WHERE status = 'SUBMITTED';
UPDATE approval_chains SET status = 'CLOSED' WHERE doc_type = 'BOQ' AND status = 'PENDING';
UPDATE boqs SET status = 'DRAFT' WHERE status = 'SUBMITTED';
