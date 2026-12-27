-- =====================================================================
--  056_order_without_rate_approval.sql   (client, 27 Dec 2026)
--
--  A rate comparison needs no approval any more: the purchase order is
--  what is signed, and its approval sheet shows the quotes.
--
--  What was waiting on the day: an order request whose rates were with
--  Management goes back to Procurement as ready to place ("Choose
--  delivery and place"). No order is created without a person.
-- =====================================================================
INSERT INTO audit_log (entity, entity_id, doc_no, action, detail)
SELECT 'COMPARISON', id, doc_no, 'Ready to place', 'Rate comparisons no longer need approval: Procurement places the order' FROM comparisons WHERE status = 'DECIDED';
UPDATE approval_chains SET status = 'CLOSED' WHERE doc_type = 'COMPARISON' AND status = 'PENDING';
UPDATE comparisons SET status = 'APPROVED' WHERE status = 'DECIDED';
