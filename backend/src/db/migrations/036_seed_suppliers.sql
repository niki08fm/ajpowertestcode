-- =====================================================================
--  036_seed_suppliers.sql
--
--  Six realistic suppliers for the Procurement department to use in
--  comparisons and purchase orders straight out of the box.
--  Guarded by norm_key so re-running is safe.
--  norm_key and sort_key are pre-computed by lib/normKey.js.
-- =====================================================================

INSERT INTO suppliers (code, name, norm_key, sort_key, contact_name, contact_phone, address, terms_days, status)
SELECT 'SUP-0001', 'Polycab Distributors Pvt Ltd', 'polycab distributors pvt ltd', 'distributors ltd polycab pvt',
       'Ramesh Gupta', '98490 11001', 'Kukatpally Industrial Area, Hyderabad', 30, 'ACTIVE'
 WHERE NOT EXISTS (SELECT 1 FROM suppliers WHERE norm_key = 'polycab distributors pvt ltd');

INSERT INTO suppliers (code, name, norm_key, sort_key, contact_name, contact_phone, address, terms_days, status)
SELECT 'SUP-0002', 'Hyderabad Cables & Switchgear', 'hyderabad cables switchgear', 'cables hyderabad switchgear',
       'Srinivas Rao', '90000 22002', 'Sanathnagar, Hyderabad', 45, 'ACTIVE'
 WHERE NOT EXISTS (SELECT 1 FROM suppliers WHERE norm_key = 'hyderabad cables switchgear');

INSERT INTO suppliers (code, name, norm_key, sort_key, contact_name, contact_phone, address, terms_days, status)
SELECT 'SUP-0003', 'Deccan Power Traders', 'deccan power traders', 'deccan power traders',
       'Venkat Reddy', '98480 33003', 'Nacharam, Hyderabad', 15, 'ACTIVE'
 WHERE NOT EXISTS (SELECT 1 FROM suppliers WHERE norm_key = 'deccan power traders');

INSERT INTO suppliers (code, name, norm_key, sort_key, contact_name, contact_phone, address, terms_days, status)
SELECT 'SUP-0004', 'South India Electricals', 'south india electricals', 'electricals india south',
       'Mohan Kumar', '99890 44004', 'Uppal, Hyderabad', 60, 'ACTIVE'
 WHERE NOT EXISTS (SELECT 1 FROM suppliers WHERE norm_key = 'south india electricals');

INSERT INTO suppliers (code, name, norm_key, sort_key, contact_name, contact_phone, address, terms_days, status)
SELECT 'SUP-0005', 'Trial Electricals Pvt Ltd', 'trial electricals pvt ltd', 'electricals ltd pvt trial',
       'Anand Joshi', '98490 55005', 'Begumpet, Hyderabad', 30, 'ACTIVE'
 WHERE NOT EXISTS (SELECT 1 FROM suppliers WHERE norm_key = 'trial electricals pvt ltd');

INSERT INTO suppliers (code, name, norm_key, sort_key, contact_name, contact_phone, address, terms_days, status)
SELECT 'SUP-0006', 'Apex Panel Solutions', 'apex panel solutions', 'apex panel solutions',
       'Pradeep Nair', '91000 66006', 'Secunderabad, Hyderabad', 30, 'ACTIVE'
 WHERE NOT EXISTS (SELECT 1 FROM suppliers WHERE norm_key = 'apex panel solutions');

-- Keep the SUP counter ahead of what we just inserted.
INSERT INTO item_code_counters (category_code, last_no) VALUES ('SUP', 6)
  ON DUPLICATE KEY UPDATE last_no = GREATEST(last_no, 6);
