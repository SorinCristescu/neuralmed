-- Additional ANMDMR nomenclator fields surfaced in the medicine detail.
-- All are TEXT (faithful to the source). producer/therapeutic_action/
-- prescription/package_volume/package_validity + the 5 symbol markers come
-- from the Excel; reg_type (tip înregistrare) comes from the web "Detalii"
-- (scraped), like the document links.
ALTER TABLE tier1.medicines
  ADD COLUMN IF NOT EXISTS producer            TEXT,
  ADD COLUMN IF NOT EXISTS therapeutic_action  TEXT,
  ADD COLUMN IF NOT EXISTS prescription        TEXT,
  ADD COLUMN IF NOT EXISTS package_volume      TEXT,
  ADD COLUMN IF NOT EXISTS package_validity    TEXT,
  ADD COLUMN IF NOT EXISTS sym_bulina          TEXT,
  ADD COLUMN IF NOT EXISTS sym_diez            TEXT,
  ADD COLUMN IF NOT EXISTS sym_stea            TEXT,
  ADD COLUMN IF NOT EXISTS sym_triunghi        TEXT,
  ADD COLUMN IF NOT EXISTS sym_dreptunghi      TEXT,
  ADD COLUMN IF NOT EXISTS reg_type            TEXT;
