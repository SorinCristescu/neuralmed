-- 0139: drop tier1.invoices (ticket #176, 7.10 step 2).
--
-- Cabinets no longer invoice patients. Step 1 (#211) removed every reader and
-- writer; 7.11 (#177) removed the financial reports, the last readers. Before
-- this ran, the table was exported read-only from production and the demo
-- (all rows were drafts). Nothing references the table. Run as `postgres`.

DROP TABLE IF EXISTS tier1.invoices;
