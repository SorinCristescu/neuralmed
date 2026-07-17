-- Official document links per medicine, scraped from the ANMDMR nomenclator
-- web listing (the "Detalii" modal exposes them as data-* attributes; they are
-- NOT in the downloadable Excel). rcp_url already exists on tier1.medicines;
-- add the patient leaflet (prospect) and packaging (ambalaj) PDFs.
ALTER TABLE tier1.medicines
  ADD COLUMN IF NOT EXISTS prospect_url TEXT,
  ADD COLUMN IF NOT EXISTS ambalaj_url  TEXT;
