-- =====================================================================
-- The purchase order paper (28 Nov 2026).
--
-- Every order carries its own terms and conditions, written (from the
-- house defaults) when Procurement places it — numbered, each a heading
-- and its text — and printed on the order's last page.
--
-- The letterhead and "Bill to" come from the branch placing the order:
-- its GSTIN, address and the person suppliers deal with. Branch rows
-- still holding the placeholders they were seeded with get AJ Power's
-- real Hyderabad and Bengaluru details; anything already set is kept.
-- =====================================================================

ALTER TABLE purchase_orders ADD COLUMN terms_json JSON NULL AFTER notes;

ALTER TABLE branches
  ADD COLUMN contact_name  VARCHAR(120) NULL,
  ADD COLUMN contact_phone VARCHAR(80)  NULL,
  ADD COLUMN email         VARCHAR(120) NULL;

UPDATE branches
   SET gstin = '36ABLFA1015D1Z1',
       address = 'Sy No.33/A, Muppas Green Grandeur, Gopanpally, Serilingampally, RR Dist., Telangana 500046',
       email = COALESCE(email, 'hyd@ajpowersolutions.com')
 WHERE code = 'HYD' AND (gstin IS NULL OR gstin LIKE '%AAAAA0000A%');

UPDATE branches
   SET gstin = '29ABLFA1015D1ZW',
       address = '#234/1, 4th Main Road, NGEF Layout, Sadanandanagar, Benniganahalli, Bengaluru, Karnataka 560038',
       contact_name = COALESCE(contact_name, 'Mr. Vijaykumar / Adarsh'),
       contact_phone = COALESCE(contact_phone, '+91-8861971690 / 63601 65155')
 WHERE code = 'BLR' AND (gstin IS NULL OR gstin LIKE '%AAAAA0000A%');
