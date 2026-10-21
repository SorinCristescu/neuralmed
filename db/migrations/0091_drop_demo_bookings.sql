-- 0091_drop_demo_bookings.sql
-- The /contact demo form now writes to tier1.demo_requests (0090).
-- tier1.demo_bookings (0045) is no longer read or written; it held only the
-- rows an isolation-test run left behind.

DROP TABLE IF EXISTS tier1.demo_bookings;
