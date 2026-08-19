-- 0067_documents_referrals_certificates.sql
--
-- W7-b / spec Phase F: documents, referrals and certificates.
-- Spec: docs/patient-record-implementation-en.md §3.6 (:440-500), §5.4/§8.4
-- (:938-964), Phase F gate (:1148).
--
-- ── THIS MIGRATION EXTENDS THREE WORKING SUBSYSTEMS AND CREATES TWO TABLES ──
-- §3.6 specifies `patient_document`, `referral`, `medical_certificate` and
-- `document_template` as new tables. Two of those already exist here under
-- different names and are in production use, so they are EXTENDED rather than
-- replaced — the same call the whole programme has made at every step where
-- the spec's shape and the shipped one disagreed:
--
--   spec `patient_document`  →  tier2.lab_documents  (0056), extended below
--   spec `referral`          →  tier2.referral_letters (0040), extended below
--   spec `medical_certificate` → NEW
--   spec `document_template` → NEW
--
-- ── WHY lab_documents IS NOT RENAMED ───────────────────────────────────────
-- It is `patient_document` already: metadata-only, RLS-guarded, with the blob
-- in a private bucket the serving route can only reach THROUGH this row
-- (0056:5-11). What it lacked was a `kind`, so it could hold nothing but lab
-- reports. Adding one costs six columns; renaming would additionally break the
-- serving route, the Analize tab and the isolation suite in exchange for
-- matching a name. The COLUMN names are likewise left alone — file_name is the
-- spec's `title`, storage_path its `file_path`, byte_size its `size_bytes`,
-- physician_id its `uploaded_by`. Renaming those for cosmetic alignment would
-- edit four call sites and change nothing.
--
-- ⚠️ WHAT IS DELIBERATELY NOT DONE HERE: the RLS stays physician-scoped,
-- exactly as 0056 wrote it. Two of the new kinds will eventually need wider
-- visibility — `signed_consent` belongs to the practice, and `patient_upload`
-- arrives through the portal under a PATIENT context that this policy set has
-- no arm for. Those policies belong with the code that creates such rows
-- (W10, the patient portal). Widening them NOW would grant access to rows
-- nothing can yet create — which is how a policy gets written once, forgotten,
-- and never re-examined against the code that finally uses it.
--
-- ── WHY tier2.referral_letters ALREADY ENFORCES THE PHASE F GATE ───────────
-- The gate (:1148) says "referrals generate only from confirmed visits". Ours
-- has enforced that STRUCTURALLY since 0040, more strictly than the spec's own
-- table would: the spec's `referral.visit_id` is a nullable reference to the
-- visit, whereas 0040 declares
--
--     FOREIGN KEY (note_id, practice_id, physician_id)
--       REFERENCES tier2.notes (id, practice_id, physician_id)
--
-- and a tier2.notes row only exists after confirmation. A referral for an
-- unconfirmed visit is therefore not "rejected by a check" — it has no note to
-- point at, so it cannot be inserted. That FK is preserved below, and nothing
-- in W7 may relax it to NULL for the convenience of drafting earlier.
--
-- ── STATUTORY FORMS ARE SCHEMA ONLY, WITH NO ISSUING PATH ──────────────────
-- §8.4 splits the eleven documents into CNAS statutory (D1, D2, D6, D7, D9)
-- and free-form (D3, D4, D5, D8, D10, D11). The statutory series/number
-- ALLOCATION scheme under the new PIAS is unpublished — state-platform-
-- alignment.md §3.5, and still true at the access date. So the columns exist
-- (`is_cnas_form`, `cnas_series`, `cnas_number`, certificate `series`/
-- `number`), a practice can RECORD a number it was issued, and no code
-- anywhere generates one. Guessing a numbering scheme would produce documents
-- that look statutory and reconcile with nothing.
--
-- Run as `postgres`.

-- ---------------------------------------------------------------------------
-- tier1.document_template — document bodies with {{placeholders}} (§8.5)
-- ---------------------------------------------------------------------------
-- tier1, not tier2: a template is practice CONFIGURATION, not patient data.
-- practice_id NULL = platform-provided, the same two-level shape
-- tier1.platform_form_templates has for forms.
CREATE TABLE IF NOT EXISTS tier1.document_template (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id      UUID REFERENCES tier1.practices(id) ON DELETE CASCADE,
  kind             TEXT NOT NULL,
  name             TEXT NOT NULL,

  -- 🔴 A statutory form's layout is PRESCRIBED. §5.4: "the platform fills the
  -- official form and must not restyle it." The flag is what a renderer must
  -- consult before applying any practice letterhead or styling.
  is_official_form BOOLEAN NOT NULL DEFAULT false,

  version          INTEGER NOT NULL DEFAULT 1,
  status           TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'active', 'archived')),

  -- The body, carrying {{placeholders}} from §8.5.
  body             TEXT NOT NULL,

  -- Validated BEFORE rendering (§8.5): "a referral missing the diagnosis or
  -- the clinical summary cannot be issued". Placeholder names, not columns.
  required_fields  TEXT[] NOT NULL DEFAULT '{}',

  status_note      TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT document_template_kind_check CHECK (kind IN (
    -- §8.4's eleven, by their D-numbers.
    'specialist_referral',        -- D1  statutory when reimbursed
    'paraclinical_referral',      -- D2  statutory when reimbursed
    'medical_letter',             -- D3  free-form
    'private_referral',           -- D4  free-form
    'investigation_recommendation', -- D5 free-form
    'hospitalisation_referral',   -- D6  statutory when applicable
    'sick_leave',                 -- D7  statutory
    'medical_attestation',        -- D8  free-form
    'device_recommendation',      -- D9  statutory when reimbursed
    'visit_summary',              -- D10 free-form, plain language
    'second_opinion'              -- D11 free-form
  ))
);

-- One active version per (practice, kind, name). A NULL practice_id is the
-- platform row, and NULLs do not collide in a unique index, so the platform
-- and a practice can both hold a template of the same kind — which is the
-- point of the two levels.
CREATE UNIQUE INDEX IF NOT EXISTS document_template_practice_kind_name_idx
  ON tier1.document_template (COALESCE(practice_id, '00000000-0000-0000-0000-000000000000'::uuid), kind, name);

CREATE INDEX IF NOT EXISTS document_template_kind_idx
  ON tier1.document_template (kind) WHERE status = 'active';

DROP TRIGGER IF EXISTS document_template_set_updated_at ON tier1.document_template;
CREATE TRIGGER document_template_set_updated_at
  BEFORE UPDATE ON tier1.document_template
  FOR EACH ROW EXECUTE FUNCTION tier1.set_updated_at();

-- ---------------------------------------------------------------------------
-- tier2.lab_documents → the spec's patient_document (§3.6 :440-456)
-- ---------------------------------------------------------------------------
ALTER TABLE tier2.lab_documents
  -- The column that turns a lab-report table into a document table. The
  -- default is what every existing row IS, so no backfill is needed.
  ADD COLUMN IF NOT EXISTS kind        TEXT NOT NULL DEFAULT 'lab_report',
  ADD COLUMN IF NOT EXISTS visit_id    UUID REFERENCES tier2.visits(id),
  ADD COLUMN IF NOT EXISTS source      TEXT NOT NULL DEFAULT 'practice',
  -- Content hash. Not a dedup key: two identical scans of the same report are
  -- two legitimate documents. It is here so an issued PDF can be proven
  -- unmodified since issue, which is what makes it evidence.
  ADD COLUMN IF NOT EXISTS sha256      TEXT,
  -- 🔴 §10.3: "Uploaded documents are visibly marked as unreviewed until a
  -- physician reviews them." NULL reviewed_at IS that mark — the absence is
  -- the state, so a document cannot be silently treated as reviewed by
  -- forgetting to set a flag.
  ADD COLUMN IF NOT EXISTS reviewed_by UUID,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;

ALTER TABLE tier2.lab_documents DROP CONSTRAINT IF EXISTS lab_documents_kind_check;
ALTER TABLE tier2.lab_documents
  ADD CONSTRAINT lab_documents_kind_check CHECK (kind IN (
    'lab_report', 'imaging', 'external_letter', 'legacy_record',
    'signed_consent', 'patient_upload', 'issued_document'
  ));

ALTER TABLE tier2.lab_documents DROP CONSTRAINT IF EXISTS lab_documents_source_check;
ALTER TABLE tier2.lab_documents
  ADD CONSTRAINT lab_documents_source_check CHECK (source IN (
    'practice', 'patient_portal', 'migration', 'lab'
  ));

ALTER TABLE tier2.lab_documents DROP CONSTRAINT IF EXISTS lab_documents_review_is_paired;
ALTER TABLE tier2.lab_documents
  ADD CONSTRAINT lab_documents_review_is_paired CHECK (
    (reviewed_by IS NULL) = (reviewed_at IS NULL)
  );

CREATE INDEX IF NOT EXISTS lab_documents_kind_idx
  ON tier2.lab_documents (patient_id, kind, created_at DESC);
-- "What has this patient uploaded that nobody has looked at yet" — the query
-- the unreviewed marker exists to make answerable.
CREATE INDEX IF NOT EXISTS lab_documents_unreviewed_idx
  ON tier2.lab_documents (practice_id, created_at DESC)
  WHERE reviewed_at IS NULL AND source = 'patient_portal';

-- ---------------------------------------------------------------------------
-- tier2.referral_letters → the spec's referral (§3.6 :458-483)
-- ---------------------------------------------------------------------------
-- The note_id FK from 0040 stays exactly as it is: it is what makes
-- "referrals generate only from confirmed visits" structural. See the header.
ALTER TABLE tier2.referral_letters
  ADD COLUMN IF NOT EXISTS kind                  TEXT NOT NULL DEFAULT 'medical_letter',
  -- Statutory vs free-form (§5.4). Recorded, never generated — see the header.
  ADD COLUMN IF NOT EXISTS is_cnas_form          BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS cnas_series           TEXT,
  ADD COLUMN IF NOT EXISTS cnas_number           TEXT,
  ADD COLUMN IF NOT EXISTS target_specialty_code TEXT REFERENCES tier1.specialty(code),
  ADD COLUMN IF NOT EXISTS target_provider       TEXT,
  -- ICD-10 codes carried from the confirmed visit. Populated FROM
  -- tier2.visit_diagnosis (W4) — never typed, never model-generated.
  ADD COLUMN IF NOT EXISTS diagnosis_codes       TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS requested_items       JSONB,
  -- §8.4 D4: "the specific question being asked". A referral that does not say
  -- what it is asking wastes the receiving colleague's appointment.
  ADD COLUMN IF NOT EXISTS question_asked        TEXT,
  ADD COLUMN IF NOT EXISTS document_template_id  UUID REFERENCES tier1.document_template(id),
  ADD COLUMN IF NOT EXISTS rendered_path         TEXT,
  ADD COLUMN IF NOT EXISTS valid_until           DATE,
  ADD COLUMN IF NOT EXISTS confirmed_by          UUID,
  ADD COLUMN IF NOT EXISTS issued_at             TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS delivered_via         TEXT,
  -- The issued PDF as a document row (§5.4: "Rendered PDF is stored in
  -- patient_document (kind issued_document) and linked from the referral").
  ADD COLUMN IF NOT EXISTS document_id           UUID REFERENCES tier2.lab_documents(id);

ALTER TABLE tier2.referral_letters DROP CONSTRAINT IF EXISTS referral_letters_kind_check;
ALTER TABLE tier2.referral_letters
  ADD CONSTRAINT referral_letters_kind_check CHECK (kind IN (
    'specialist', 'paraclinical', 'hospitalisation',
    'medical_letter', 'device_recommendation', 'second_opinion',
    'private_referral', 'investigation_recommendation'
  ));

-- 0040 allowed draft|confirmed. §3.6 adds issued and expired: a confirmed
-- referral that has been handed to the patient is a different thing from one
-- still sitting in the app, and only the first has a delivery to log.
ALTER TABLE tier2.referral_letters DROP CONSTRAINT IF EXISTS referral_letters_status_check;
ALTER TABLE tier2.referral_letters
  ADD CONSTRAINT referral_letters_status_check
  CHECK (status IN ('draft', 'confirmed', 'issued', 'expired'));

ALTER TABLE tier2.referral_letters DROP CONSTRAINT IF EXISTS referral_letters_delivered_via_check;
ALTER TABLE tier2.referral_letters
  ADD CONSTRAINT referral_letters_delivered_via_check CHECK (
    delivered_via IS NULL
    OR delivered_via IN ('printed', 'portal', 'whatsapp', 'email')
  );

-- 🔴 The human-in-the-loop gate, as a constraint rather than a convention.
-- §5.4: "Physician reviews and confirms before issuing — the referral is a
-- clinical artefact, not an automatic export." An issued referral with no
-- confirming physician is therefore not representable.
ALTER TABLE tier2.referral_letters DROP CONSTRAINT IF EXISTS referral_letters_issue_requires_confirmation;
ALTER TABLE tier2.referral_letters
  ADD CONSTRAINT referral_letters_issue_requires_confirmation CHECK (
    status NOT IN ('issued', 'expired')
    OR (confirmed_by IS NOT NULL AND confirmed_at IS NOT NULL AND issued_at IS NOT NULL)
  );

-- ---------------------------------------------------------------------------
-- tier2.medical_certificate — new (§3.6 :485-500)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tier2.medical_certificate (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id       UUID REFERENCES tier2.visits(id),
  patient_id     UUID NOT NULL REFERENCES tier2.patients(id),
  practice_id    UUID NOT NULL,
  physician_id   UUID NOT NULL,

  kind           TEXT NOT NULL,
  -- Statutory numbering, RECORDED not generated — see the header.
  series         TEXT,
  number         TEXT,

  -- ⚠️ Catalogue-only, exactly like every other diagnosis in the product. A
  -- sick-leave certificate carries a diagnosis code with legal and financial
  -- consequence; it must come from tier2.visit_diagnosis, never free text.
  icd10_code     TEXT,

  start_date     DATE,
  end_date       DATE,
  days_count     INTEGER,
  benefit_code   TEXT,
  free_text      TEXT,

  document_template_id UUID REFERENCES tier1.document_template(id),
  rendered_path  TEXT,
  document_id    UUID REFERENCES tier2.lab_documents(id),

  status         TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'confirmed', 'issued', 'expired')),
  confirmed_by   UUID,
  confirmed_at   TIMESTAMPTZ,
  issued_at      TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT medical_certificate_kind_check CHECK (kind IN (
    'sick_leave', 'fitness_work', 'fitness_sport',
    'school_absence', 'attestation', 'disability_file'
  )),
  -- The same gate as referrals: issuing requires a named confirming physician.
  CONSTRAINT medical_certificate_issue_requires_confirmation CHECK (
    status NOT IN ('issued', 'expired')
    OR (confirmed_by IS NOT NULL AND confirmed_at IS NOT NULL AND issued_at IS NOT NULL)
  ),
  -- A period that ends before it starts is a data-entry slip with statutory
  -- consequences — a sick-leave indemnity is computed from these two dates.
  CONSTRAINT medical_certificate_period_ordered CHECK (
    start_date IS NULL OR end_date IS NULL OR end_date >= start_date
  )
);

CREATE INDEX IF NOT EXISTS medical_certificate_patient_idx
  ON tier2.medical_certificate (patient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS medical_certificate_practice_idx
  ON tier2.medical_certificate (practice_id, physician_id);

DROP TRIGGER IF EXISTS medical_certificate_set_updated_at ON tier2.medical_certificate;
CREATE TRIGGER medical_certificate_set_updated_at
  BEFORE UPDATE ON tier2.medical_certificate
  FOR EACH ROW EXECUTE FUNCTION tier2.set_updated_at();

-- RLS mirrors tier2.referral_letters (0040) verbatim: a certificate is the
-- issuing physician's signed clinical artefact, exactly as a referral is, and
-- the two must never have different visibility.
ALTER TABLE tier2.medical_certificate ENABLE ROW LEVEL SECURITY;
ALTER TABLE tier2.medical_certificate FORCE  ROW LEVEL SECURITY;

DROP POLICY IF EXISTS medical_certificate_select_own ON tier2.medical_certificate;
CREATE POLICY medical_certificate_select_own ON tier2.medical_certificate
  FOR SELECT TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  );

DROP POLICY IF EXISTS medical_certificate_insert_own ON tier2.medical_certificate;
CREATE POLICY medical_certificate_insert_own ON tier2.medical_certificate
  FOR INSERT TO tier2_worker
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
    AND tier2.patient_visible(patient_id)
  );

DROP POLICY IF EXISTS medical_certificate_update_own ON tier2.medical_certificate;
CREATE POLICY medical_certificate_update_own ON tier2.medical_certificate
  FOR UPDATE TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
    AND physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid
  )
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
  );

GRANT SELECT, INSERT, UPDATE ON tier2.medical_certificate TO tier2_worker;
