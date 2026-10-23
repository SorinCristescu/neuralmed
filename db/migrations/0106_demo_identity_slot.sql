-- 0106_demo_identity_slot.sql
-- Each demo cabinet derives its fake patients' CNPs and phones from an
-- identity slot (src/lib/demo/blueprint/identity.ts), so two live demo
-- cabinets never share a patient identity. The slot used to be guarded by
-- the GLOBAL CNP unique index; 0105 made that index per cabinet (ADR 0001),
-- and a global CNP check would tell a cabinet that a CNP exists elsewhere.
-- So a demo cabinet now claims its slot here: one row per slot, one slot per
-- cabinet, no patient data. A deleted cabinet frees its slot.
--
-- Run as `postgres`.

CREATE TABLE IF NOT EXISTS tier1.demo_identity_slot (
  slot        INT PRIMARY KEY CHECK (slot BETWEEN 0 AND 999),
  practice_id UUID NOT NULL UNIQUE REFERENCES tier1.practices(id) ON DELETE CASCADE,
  claimed_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

GRANT SELECT, INSERT ON tier1.demo_identity_slot TO tier1_worker;
