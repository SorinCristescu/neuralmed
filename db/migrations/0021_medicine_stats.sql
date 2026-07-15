-- 0021_medicine_stats.sql
-- Anonymous prescription aggregate for the withdrawn_active_medicine check
-- (brief §4.3, §11). The brief permits the sync path ONE tier2 read — an
-- aggregate COUNT — but tier2.prescriptions has FORCE RLS with
-- practice/physician scoping, so a cross-practice count is structurally
-- impossible for any worker role. Stronger design: the CONFIRM flow (which
-- already writes the prescription in tier2) also bumps a tier1 counter of
-- cim_code × month — no patient identifiers, no practice identifiers, no
-- tier2 access from the sync path AT ALL.
-- Run as `postgres`.

CREATE TABLE tier1.medicine_prescription_stats (
  cim_code   TEXT NOT NULL REFERENCES tier1.medicines(cim_code),
  month      DATE NOT NULL,              -- first day of month
  count      INT NOT NULL DEFAULT 0,
  PRIMARY KEY (cim_code, month)
);
