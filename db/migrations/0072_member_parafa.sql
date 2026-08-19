-- 0072_member_parafa.sql
--
-- W7 UI (plan phase B): the physician's *parafa* code.
-- Spec: docs/patient-record-implementation-en.md §5.4 (:961), §8.5 (:970).
--
-- ── WHY THIS EXISTS, AND WHY IT SURFACED ONLY NOW ──────────────────────────
-- §5.4: "Every issued document carries: issuing physician name and PARAFA
-- code, practice identification, date." §8.5 lists {{physician.parafa}} among
-- the template placeholders, and every free-form document body in
-- features/documents/catalogue.ts references it.
--
-- The W7 server work stored no such field, and nothing noticed, because
-- nothing rendered a document. The moment the UI did, renderDocument refused
-- every template — correctly. Its rule is that an unresolved placeholder is an
-- ERROR, never an empty string, precisely so a legal document cannot go out
-- with holes in it. A blank parafa on a referral is not a cosmetic defect: it
-- is the code identifying the physician who takes responsibility for it, and a
-- receiving colleague or CNAS reads it as absent, not as pending.
--
-- So the fix is the column, not a softening of the renderer.
--
-- ── tier1, AND NOT NULLABLE-BY-ACCIDENT ────────────────────────────────────
-- A parafa identifies a PHYSICIAN, not a patient — it is professional
-- identity, non-PHI, and belongs beside display_name and specialty on
-- tier1.members.
--
-- It is NULLABLE because it must be: an assistant and a receptionist have no
-- parafa, and a practice mid-onboarding has not entered one yet. The
-- enforcement lives where it belongs — renderDocument refuses to issue a
-- document whose template needs a code the physician has not supplied, and
-- says which field is missing. Making the column NOT NULL would instead block
-- creating an assistant.
--
-- ⚠️ NOT the same as audit input I-3. I-3 is `cnas_code` on the SPECIALTY
-- catalogue — which specialty maps to which CNAS reporting code. This is the
-- individual practitioner's stamp number. Neither substitutes for the other.
--
-- Run as `postgres`.

ALTER TABLE tier1.members
  ADD COLUMN IF NOT EXISTS parafa VARCHAR(32);

COMMENT ON COLUMN tier1.members.parafa IS
  'Physician stamp code (cod parafă). Required on every issued document (spec §5.4); NULL for non-physician members.';
