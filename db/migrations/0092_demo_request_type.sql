-- 0092_demo_request_type.sql
-- The "Programează o demonstrație" form now asks what kind of demo the
-- prospect wants. Everyone gets the demo-cabinet access link; `online` adds
-- a call (days + hour slots required), `onsite` a visit to the practice
-- (address + days required, București only for now). The form and the
-- requestDemo action enforce which fields each type needs.

ALTER TABLE tier1.demo_requests
  ADD COLUMN demo_type VARCHAR(8) NOT NULL DEFAULT 'link'
    CHECK (demo_type IN ('link','online','onsite')),
  ADD COLUMN preferred_slots TEXT[] NOT NULL DEFAULT '{}'
    CHECK (preferred_slots <@ ARRAY['09-12','12-15','15-18']::TEXT[]);

-- Requests sent before 0092 always picked days for a 30-minute online demo.
UPDATE tier1.demo_requests SET demo_type = 'online' WHERE cardinality(preferred_dates) > 0;
