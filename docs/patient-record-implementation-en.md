# Patient record — implementation brief

> Specification for implementing the patient medical record (*fișa pacientului*) across the practice application and the patient portal. Covers the database schema, the form and template catalogue, the full list of Romanian medical specialties, and the referral/certificate documents a practice issues.
>
> Read `VISION.md`, `functional-spec-en.md`, `process-flows-en.md` (§6 HITL matrix), `claude-code-brief-medicines-db.md` and `claude-code-brief-lab-catalogue.md` first — this record binds to those subsystems and inherits their safety rules.

---

## 0. Assumptions taken (change these if wrong)

| Decision | Assumption |
|---|---|
| Specialty coverage | Full list of Romanian specialties in the catalogue (§9); **detailed clinical templates for 10 priority specialties** (§8.3), the rest start from a generic clinical template |
| Patient input | The patient **fills** pre-visit forms by selecting from **controlled lists** (allergies, conditions, procedures — §4). Declarations enter the record as `patient_declared`, unconfirmed, and become record on physician confirmation (§4.5) — with one deliberate safety exception for allergies |
| Library model | Everything (lists, forms, templates) is authored at **platform** scope and inherited by each practice, which may fork and extend but never weaken (§5) |
| DES (national Electronic Health Record) | Fields designed **structured and DES-compatible now**; the export itself built later (§11.5) |

---

## 1. The central principle — three axes

The patient record is **not one form**. It is composed along three axes at once.

### Axis 1 — what is fixed vs. what varies

```
CORE          — identical in every practice, defined by the platform, not editable
                (identity, insurance, consents, allergies, chronic medication, history, vitals)
      +
CLINICAL      — varies by specialty, built by the physician in the form builder
                (the examination and assessment structure)
      +
ACCUMULATION  — everything previous visits confirmed
```

**Why this split matters:** the platform's thesis is *form schema = extraction contract*. The physician must be free to shape the clinical part (a cardiologist and a dermatologist document different things) but must **not** be able to reshape identity, consent, or allergy structure — those are legally and safety fixed. A practice cannot build an unsafe record because the unsafe parts are not theirs to build.

### Axis 2 — where an artefact comes from

```
PLATFORM LIBRARY   — terminology lists, core forms, specialty templates, documents
        ↓ fork
PRACTICE LIBRARY   — the practice's own versioned copies: may ADD, never weaken
        ↓ fill
PATIENT RECORD     — filled instances, pinned to the version used
```

No practice starts from a blank page, and no practice can weaken what it inherited. Detailed in §5.

### Axis 3 — cumulative vs. per-encounter

| Cumulative (lives on the patient) | Per-encounter (lives on the visit) |
|---|---|
| Identity, contact, insurance | Reason for presentation |
| Consents | History of present illness |
| Allergies | Physical examination |
| Chronic medication | Diagnoses (this visit) |
| Personal / family / surgical history | Prescription (this visit) |
| Risk factors | Investigations ordered |
| Documents | Referrals issued, certificates |

Today's history of present illness becomes tomorrow's personal history — the model must support promoting an encounter finding into the cumulative record, always through explicit physician confirmation.

---

## 2. Tier placement (non-negotiable)

| Tier | Contents |
|---|---|
| **`tier1`** (non-PHI) | Specialty catalogue, form templates, document templates, visit types, ICD-10 / medicines / lab catalogues |
| **`tier2`** (PHI) | Everything attached to an identified patient: demographics, consents, clinical content, documents, referrals, certificates |

A form *template* is Tier 1. A form *filled in for a patient* is Tier 2. Uploaded bulletins and signed consents are Tier 2 objects in controlled storage, never a general bucket.

---

## 3. Database schema

### 3.1 Tier 1 — reference and configuration

```sql
-- Medical specialties (full catalogue, §6)
CREATE TABLE tier1.specialty (
  code            text PRIMARY KEY,          -- stable internal code, e.g. 'cardiologie'
  name_ro         text NOT NULL,
  name_en         text,
  category        text NOT NULL,             -- 'clinical'|'surgical'|'paraclinical'
                                             -- |'dental'|'pharmacy'
  parent_code     text REFERENCES tier1.specialty(code),  -- subspecialty / pediatric variant
  is_pediatric    boolean NOT NULL DEFAULT false,
  cnas_code       text,                      -- code used in CNAS/SIUI reporting
  default_template_id uuid,                  -- platform starter clinical template
  active          boolean NOT NULL DEFAULT true
);

-- Complementary competences (atestate) — not specialties, but they change what a
-- physician documents (e.g. ultrasound, digestive endoscopy)
CREATE TABLE tier1.competence (
  code            text PRIMARY KEY,
  name_ro         text NOT NULL,
  applies_to      text[]                     -- specialty codes it commonly attaches to
);

-- Form templates (the form builder output) — versioned, first-class objects
CREATE TABLE tier1.form_template (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id     uuid,                      -- NULL = platform starter template
  physician_id    uuid,                      -- NULL = practice-wide
  specialty_code  text REFERENCES tier1.specialty(code),
  kind            text NOT NULL,             -- 'clinical_note'|'previsit_intake'
                                             -- |'followup'|'consent'|'admin'
  name            text NOT NULL,
  version         int  NOT NULL DEFAULT 1,
  status          text NOT NULL,             -- 'draft'|'active'|'archived'
  schema          jsonb NOT NULL,            -- field definitions (§3.4)
  created_by      uuid,
  created_at      timestamptz NOT NULL DEFAULT now(),
  activated_at    timestamptz,
  UNIQUE (practice_id, physician_id, kind, name, version)
);

-- Document templates (referrals, letters, certificates — §5.4)
CREATE TABLE tier1.document_template (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id     uuid,                      -- NULL = platform-provided
  kind            text NOT NULL,             -- see §8.4 catalogue
  name            text NOT NULL,
  is_official_form boolean NOT NULL DEFAULT false,  -- CNAS statutory form → layout locked
  version         int NOT NULL DEFAULT 1,
  status          text NOT NULL,
  body            text NOT NULL,             -- template with {{placeholders}}
  required_fields text[] NOT NULL,           -- validated before issuing
  status_note     text
);

-- Visit types (per practice, drives duration, price, default template)
CREATE TABLE tier1.visit_type (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id     uuid NOT NULL,
  specialty_code  text REFERENCES tier1.specialty(code),
  name            text NOT NULL,
  duration_min    int NOT NULL,
  price           numeric(10,2),
  cnas_service_code text,
  default_note_template_id uuid REFERENCES tier1.form_template(id),
  default_previsit_template_id uuid REFERENCES tier1.form_template(id)
);
```

### 3.2 Tier 2 — the patient core

```sql
-- The patient is platform-global, NOT owned by a practice
CREATE TABLE tier2.patient (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cnp             text,                      -- checksum-validated; NULL for foreigners
  cnp_valid       boolean,
  id_doc_type     text,                      -- 'CI'|'passport'|'other'
  id_doc_number   text,
  last_name       text NOT NULL,
  first_name      text NOT NULL,
  birth_date      date NOT NULL,
  sex             text,                      -- 'M'|'F'|'unspecified'
  citizenship     text,
  phone           text,                      -- E.164
  email           text,
  address_line    text,
  address_city    text,
  address_county  text,
  address_postcode text,
  legal_guardian  jsonb,                     -- for minors: name, relation, contact, ID
  created_at      timestamptz NOT NULL DEFAULT now(),
  deceased_date   date
);
CREATE UNIQUE INDEX ON tier2.patient (cnp) WHERE cnp IS NOT NULL AND cnp_valid;

-- Relationship to each practice (a patient may attend several)
CREATE TABLE tier2.practice_patient (
  practice_id     uuid NOT NULL,
  patient_id      uuid NOT NULL REFERENCES tier2.patient(id),
  first_seen_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at    timestamptz,
  family_doctor   text,                      -- referring GP, if any
  internal_code   text,                      -- legacy record number from a migrated system
  status          text NOT NULL DEFAULT 'active',
  PRIMARY KEY (practice_id, patient_id)
);

-- Insurance status — drives reimbursement and service package
CREATE TABLE tier2.patient_insurance (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id      uuid NOT NULL REFERENCES tier2.patient(id),
  insured         boolean NOT NULL,
  house_code      text,                      -- county health insurance house (CJAS)
  category        text,                      -- 'salariat'|'pensionar'|'copil'|'student'
                                             -- |'gravida'|'somaj'|'veteran'|'coasigurat'|...
  exemption_basis text,                      -- statutory exemption category, if any
  valid_from      date,
  valid_to        date,
  verified_at     timestamptz,               -- last SIUI/CEAS check
  verified_source text
);

-- Consents — separate rows, separate legal bases (process-flows §2.3)
CREATE TABLE tier2.patient_consent (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id      uuid NOT NULL REFERENCES tier2.patient(id),
  practice_id     uuid,                      -- NULL = platform-level consent
  consent_type    text NOT NULL,             -- 'contact_data'|'health_data'|'audio_recording'
                                             -- |'informed_treatment'|'communication'|'research'
  legal_basis     text NOT NULL,             -- 'gdpr_6_1_a'|'gdpr_9_2_h'|'law_46_2003'|...
  granted         boolean NOT NULL,
  granted_at      timestamptz,
  revoked_at      timestamptz,
  document_version text NOT NULL,            -- which consent text version was shown
  evidence_path   text,                      -- signed document / audit reference
  collected_by    uuid,
  channel         text                       -- 'in_office'|'portal'|'whatsapp'
);
```

### 3.3 Tier 2 — cumulative clinical record

```sql
-- ⚠️ SAFETY-CRITICAL. Structured, prominent, surfaced at every prescribing action.
CREATE TABLE tier2.patient_allergy (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id      uuid NOT NULL REFERENCES tier2.patient(id),
  allergen_type   text NOT NULL,             -- 'medication'|'substance'|'food'
                                             -- |'environmental'|'other'
  cim_code        text,                      -- medicines catalogue link, when a medicine
  atc_code        text,                      -- for class-level allergy (e.g. penicillins)
  allergen_text   text NOT NULL,             -- always human-readable, even when coded
  reaction        text,                      -- as described/recorded
  severity        text,                      -- 'mild'|'moderate'|'severe'|'anaphylaxis'
                                             -- ⚠️ RECORDED BY THE PHYSICIAN, never computed
  status          text NOT NULL DEFAULT 'active',  -- 'active'|'resolved'|'refuted'
  onset_date      date,
  source          text NOT NULL,             -- 'physician'|'patient_proposed'|'migration'
  recorded_by     uuid,
  recorded_at     timestamptz NOT NULL DEFAULT now(),
  confirmed_by    uuid,                      -- 🔴 nothing is active without this
  confirmed_at    timestamptz
);
CREATE INDEX ON tier2.patient_allergy (patient_id) WHERE status = 'active';

-- Personal / family / surgical history, risk factors
CREATE TABLE tier2.patient_history_item (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id      uuid NOT NULL REFERENCES tier2.patient(id),
  category        text NOT NULL,             -- 'family'|'personal_pathological'
                                             -- |'personal_physiological'|'surgical'
                                             -- |'risk_factor'|'immunisation'
  icd10_code      text,                      -- when codeable (autocomplete only)
  description     text NOT NULL,
  onset_date      date,
  resolved_date   date,
  status          text NOT NULL DEFAULT 'active',
  source          text NOT NULL,             -- 'physician'|'scribe'|'patient_proposed'
                                             -- |'migration'
  origin_visit_id uuid,                      -- if promoted from an encounter
  recorded_by     uuid,
  confirmed_by    uuid,
  confirmed_at    timestamptz
);

-- Current / chronic medication (binds to the medicines subsystem)
CREATE TABLE tier2.patient_medication (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id      uuid NOT NULL REFERENCES tier2.patient(id),
  cim_code        text,                      -- medicines catalogue; NULL if unmatched
  free_text       text,                      -- what was stated, when unmatched
  dci             text,
  dose            text,
  frequency       text,
  route           text,
  started_on      date,
  ended_on        date,
  prescribed_externally boolean NOT NULL DEFAULT false,
  status          text NOT NULL DEFAULT 'active',
  source          text NOT NULL,             -- 'prescription'|'physician'|'patient_proposed'
  confirmed_by    uuid,
  confirmed_at    timestamptz
);

-- Supplements are a SEPARATE entity type (medicines brief §8) — never a prescription line
CREATE TABLE tier2.patient_supplement (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id      uuid NOT NULL REFERENCES tier2.patient(id),
  supplement_id   uuid,                      -- tier1.supplements, when matched
  free_text       text NOT NULL,
  started_on      date, ended_on date,
  status          text NOT NULL DEFAULT 'active',
  recorded_by     uuid, recorded_at timestamptz NOT NULL DEFAULT now()
);
```

### 3.4 Tier 2 — the encounter

```sql
CREATE TABLE tier2.visit (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id      uuid NOT NULL REFERENCES tier2.patient(id),
  practice_id     uuid NOT NULL,
  physician_id    uuid NOT NULL,
  appointment_id  uuid,
  visit_type_id   uuid REFERENCES tier1.visit_type(id),
  specialty_code  text REFERENCES tier1.specialty(code),
  -- the schema this note follows — pinned, so a historical note is reproducible
  note_template_id uuid NOT NULL REFERENCES tier1.form_template(id),
  note_template_version int NOT NULL,
  started_at      timestamptz,
  ended_at        timestamptz,
  setting         text NOT NULL DEFAULT 'office',   -- 'office'|'telemedicine'|'home'
  status          text NOT NULL,             -- 'scheduled'|'in_progress'|'processing'
                                             -- |'pending_review'|'confirmed'|'cancelled'
  reason_text     text,                      -- chief complaint, free text
  reason_category text,                      -- structured, from the practice's list
  confirmed_by    uuid,                      -- 🔴 the visit becomes record only here
  confirmed_at    timestamptz,
  recording_consent_shown boolean NOT NULL DEFAULT false
);

-- Note values at FIELD level — enables per-field confirmation and quality metrics
CREATE TABLE tier2.visit_note_field (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id        uuid NOT NULL REFERENCES tier2.visit(id) ON DELETE CASCADE,
  field_key       text NOT NULL,             -- from the pinned template schema
  field_type      text NOT NULL,             -- §3.5
  value_text      text,
  value_num       numeric,
  value_date      date,
  value_json      jsonb,
  ai_suggested    boolean NOT NULL DEFAULT false,
  ai_value        jsonb,                     -- the original draft, kept for audit + metrics
  edited          boolean NOT NULL DEFAULT false,
  confirmed       boolean NOT NULL DEFAULT false,   -- 🔴 per field
  confirmed_by    uuid,
  confirmed_at    timestamptz,
  UNIQUE (visit_id, field_key)
);

-- Vitals: kept as a dedicated table so values can be trended across visits
CREATE TABLE tier2.visit_vitals (
  visit_id        uuid PRIMARY KEY REFERENCES tier2.visit(id) ON DELETE CASCADE,
  systolic_mmhg   int,  diastolic_mmhg int,
  heart_rate_bpm  int,  resp_rate      int,
  temperature_c   numeric(4,1),
  spo2_percent    int,
  weight_kg       numeric(5,2),
  height_cm       numeric(5,1),
  bmi             numeric(5,2),              -- deterministic formula only; NO classification
  glycemia_mgdl   numeric(6,1),
  measured_at     timestamptz,
  recorded_by     uuid,
  confirmed       boolean NOT NULL DEFAULT false
);

CREATE TABLE tier2.visit_diagnosis (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id        uuid NOT NULL REFERENCES tier2.visit(id) ON DELETE CASCADE,
  icd10_code      text NOT NULL,             -- autocomplete ONLY, never free text
  icd10_label     text NOT NULL,
  rank            text NOT NULL,             -- 'principal'|'secondary'
  certainty       text,                      -- 'suspected'|'confirmed'
  confirmed_by    uuid,
  confirmed_at    timestamptz
);

CREATE TABLE tier2.prescription (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id        uuid NOT NULL REFERENCES tier2.visit(id),
  patient_id      uuid NOT NULL,
  physician_id    uuid NOT NULL,
  kind            text NOT NULL,             -- 'simple'|'compensated'
  cnas_series     text, cnas_number text,
  issued_at       timestamptz,
  confirmed_by    uuid, confirmed_at timestamptz
);

CREATE TABLE tier2.prescription_line (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prescription_id uuid NOT NULL REFERENCES tier2.prescription(id) ON DELETE CASCADE,
  line_no         int NOT NULL,
  cim_code        text NOT NULL,             -- medicines catalogue
  commercial_name text NOT NULL,             -- denormalised snapshot at issue time
  dci             text,
  dose            text NOT NULL,
  frequency       text NOT NULL,
  duration_days   int,
  quantity        numeric,
  route           text,
  -- point-in-time snapshots so a historical prescription is reproducible
  sublist         text,
  reference_price numeric(12,4),
  retail_price    numeric(12,4),
  confirmed       boolean NOT NULL DEFAULT false,  -- 🔴 PER LINE. No bulk confirm.
  confirmed_by    uuid, confirmed_at timestamptz,
  UNIQUE (prescription_id, line_no)
);

-- Investigations ordered (binds to the lab catalogue subsystem)
CREATE TABLE tier2.investigation_order (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id        uuid NOT NULL REFERENCES tier2.visit(id),
  patient_id      uuid NOT NULL,
  test_id         uuid,                      -- tier1.lab_test_catalogue
  imaging_code    text,
  cnas_code       text,
  cnas_tariff     numeric(10,2),             -- resolved at order date
  referral_id     uuid,                      -- the referral document that carries it
  clinical_note   text,
  urgency         text NOT NULL DEFAULT 'routine',
  ordered_at      timestamptz,
  confirmed_by    uuid, confirmed_at timestamptz
);
```

### 3.5 Field safety types (form builder)

The template `schema` jsonb defines fields. **The safety behaviour travels with the type** — a practice cannot build an unsafe form:

| Type | Behaviour |
|---|---|
| `text_short`, `text_long` | Free text |
| `number`, `date`, `boolean`, `scale` | Structured primitives |
| `single_select`, `multi_select` | Practice-defined option list |
| `icd10` | Autocomplete against the ICD-10 catalogue **only**; free text impossible |
| `medication` | Bound to the medicines catalogue; **per-line confirmation enforced** |
| `lab_test` | Bound to the lab catalogue |
| `allergy` | Writes to `patient_allergy`; safety-critical rendering; requires confirmation |
| `vitals_*` | Writes to `visit_vitals`; plausibility bounds checked on entry |
| `red_flag` | Marked answers trigger 🟡 escalation routing |
| `attachment` | File upload into `patient_document` |
| `section`, `note` | Layout only, no data |

### 3.6 Documents, referrals and certificates

```sql
CREATE TABLE tier2.patient_document (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id      uuid NOT NULL REFERENCES tier2.patient(id),
  practice_id     uuid,
  visit_id        uuid,
  kind            text NOT NULL,             -- 'lab_report'|'imaging'|'external_letter'
                                             -- |'legacy_record'|'signed_consent'
                                             -- |'patient_upload'|'issued_document'
  title           text NOT NULL,
  file_path       text NOT NULL,             -- Tier 2 controlled storage
  mime_type       text, size_bytes int, sha256 text,
  source          text NOT NULL,             -- 'practice'|'patient_portal'|'migration'|'lab'
  uploaded_by     uuid, uploaded_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by     uuid,                      -- patient uploads need review before clinical use
  reviewed_at     timestamptz
);

-- Referral letters and recommendations (§5.4)
CREATE TABLE tier2.referral (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id        uuid REFERENCES tier2.visit(id),
  patient_id      uuid NOT NULL REFERENCES tier2.patient(id),
  practice_id     uuid NOT NULL,
  issuing_physician_id uuid NOT NULL,
  kind            text NOT NULL,             -- 'specialist'|'paraclinical'|'hospitalisation'
                                             -- |'medical_letter'|'device_recommendation'
                                             -- |'second_opinion'
  is_cnas_form    boolean NOT NULL DEFAULT false,   -- statutory form vs. free-form letter
  cnas_series     text, cnas_number text,
  target_specialty_code text REFERENCES tier1.specialty(code),
  target_provider text,                      -- named clinic/lab, when specified
  diagnosis_codes text[],                    -- ICD-10, from the visit
  clinical_summary text NOT NULL,            -- the narrative the receiving doctor needs
  requested_items jsonb,                     -- tests / investigations requested
  question_asked  text,                      -- what this referral is actually asking
  document_template_id uuid REFERENCES tier1.document_template(id),
  rendered_path   text,                      -- generated PDF
  valid_until     date,
  status          text NOT NULL,             -- 'draft'|'confirmed'|'issued'|'expired'
  confirmed_by    uuid,                      -- 🔴 mandatory review before issuing
  confirmed_at    timestamptz,
  issued_at       timestamptz,
  delivered_via   text                       -- 'printed'|'portal'|'whatsapp'|'email'
);

CREATE TABLE tier2.medical_certificate (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id        uuid REFERENCES tier2.visit(id),
  patient_id      uuid NOT NULL,
  practice_id     uuid NOT NULL,
  physician_id    uuid NOT NULL,
  kind            text NOT NULL,             -- 'sick_leave'|'fitness_work'|'fitness_sport'
                                             -- |'school_absence'|'attestation'|'disability_file'
  series          text, number text,
  icd10_code      text,
  start_date      date, end_date date, days_count int,
  benefit_code    text,                      -- sick-leave indemnity code
  free_text       text,
  rendered_path   text,
  status          text NOT NULL,
  confirmed_by    uuid, confirmed_at timestamptz, issued_at timestamptz
);

-- Patient-proposed changes from the portal — never write directly to the record
CREATE TABLE tier2.patient_proposed_update (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id      uuid NOT NULL REFERENCES tier2.patient(id),
  practice_id     uuid NOT NULL,
  target          text NOT NULL,             -- 'allergy'|'medication'|'history'
                                             -- |'demographics'|'supplement'
  payload         jsonb NOT NULL,
  submitted_at    timestamptz NOT NULL DEFAULT now(),
  status          text NOT NULL DEFAULT 'pending',  -- 'pending'|'accepted'|'rejected'
  reviewed_by     uuid, reviewed_at timestamptz, review_note text
);
```

### 3.7 Tier 1 — controlled terminology (the dropdown lists)

```sql
-- A list (allergens, conditions, procedures, ...) — see §4
CREATE TABLE tier1.terminology (
  code            text PRIMARY KEY,          -- 'allergen'|'condition'|'procedure'|...
  name_ro         text NOT NULL,
  name_en         text,
  coding_system   text,                      -- 'icd10'|'atc'|'cim'|'internal'
  allows_practice_extension boolean NOT NULL DEFAULT true,
  allows_free_text          boolean NOT NULL DEFAULT true,  -- "other, specify"
  patient_facing  boolean NOT NULL DEFAULT true
);

-- Platform-maintained entries — the shared vocabulary
CREATE TABLE tier1.terminology_item (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  terminology_code text NOT NULL REFERENCES tier1.terminology(code),
  code            text NOT NULL,             -- stable, never reused
  label_patient   text NOT NULL,             -- plain language, shown in the portal
  label_clinical  text NOT NULL,             -- clinical term, shown to the physician
  label_en        text,
  synonyms        text[],                    -- search aid (lay terms, abbreviations)
  icd10_code      text,
  atc_code        text,
  cim_code        text,
  parent_id       uuid REFERENCES tier1.terminology_item(id),  -- class hierarchy
  category        text,
  patient_selectable   boolean NOT NULL DEFAULT true,
  physician_selectable boolean NOT NULL DEFAULT true,
  active          boolean NOT NULL DEFAULT true,
  version         int NOT NULL DEFAULT 1,
  source          text,                      -- provenance of the entry
  UNIQUE (terminology_code, code)
);
CREATE INDEX ON tier1.terminology_item USING gin (
  to_tsvector('simple', label_patient || ' ' || label_clinical || ' ' ||
              coalesce(array_to_string(synonyms,' '),''))
);

-- Practice-added entries — extend the vocabulary without forking it
CREATE TABLE tier1.practice_terminology_item (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id     uuid NOT NULL,
  terminology_code text NOT NULL REFERENCES tier1.terminology(code),
  base_item_id    uuid REFERENCES tier1.terminology_item(id),  -- NULL = brand new
  label_patient   text NOT NULL,
  label_clinical  text NOT NULL,
  icd10_code      text, atc_code text, cim_code text,
  active          boolean NOT NULL DEFAULT true,
  promotion_status text NOT NULL DEFAULT 'local',  -- 'local'|'proposed'|'promoted'
  created_by      uuid, created_at timestamptz NOT NULL DEFAULT now()
);

-- Free-text entries awaiting coding — the "other, specify" escape hatch
CREATE TABLE tier1.terminology_uncoded (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  terminology_code text NOT NULL,
  practice_id     uuid,
  raw_text        text NOT NULL,
  occurrences     int NOT NULL DEFAULT 1,     -- how often it recurs → promotion signal
  mapped_item_id  uuid REFERENCES tier1.terminology_item(id),
  status          text NOT NULL DEFAULT 'unmapped',
  first_seen_at   timestamptz NOT NULL DEFAULT now()
);
```

### 3.8 Tier 1 — platform library and practice lineage

```sql
-- Every template and list is authored at platform scope, then forked per practice (§5)
ALTER TABLE tier1.form_template
  ADD COLUMN scope             text NOT NULL DEFAULT 'practice',  -- 'platform'|'practice'
  ADD COLUMN source_template_id uuid REFERENCES tier1.form_template(id),
  ADD COLUMN source_version    int,
  ADD COLUMN locked_field_keys text[] NOT NULL DEFAULT '{}';      -- inherited core fields

ALTER TABLE tier1.document_template
  ADD COLUMN scope             text NOT NULL DEFAULT 'practice',
  ADD COLUMN source_template_id uuid REFERENCES tier1.document_template(id),
  ADD COLUMN source_version    int,
  ADD COLUMN locked_sections   text[] NOT NULL DEFAULT '{}';

-- Upstream change tracking: the practice is told when its origin was updated
CREATE TABLE tier1.template_lineage (
  practice_template_id  uuid PRIMARY KEY,
  platform_template_id  uuid NOT NULL,
  forked_from_version   int  NOT NULL,
  forked_at             timestamptz NOT NULL DEFAULT now(),
  upstream_version_seen int,                 -- latest platform version acknowledged
  divergence            jsonb                -- what the practice added, for merge display
);
```

### 3.9 Tier 2 — onboarding, form assignment and kiosk

```sql
-- A patient booked but not yet registered: provisional record + invitation (§6)
CREATE TABLE tier2.patient_invitation (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id      uuid REFERENCES tier2.patient(id),   -- provisional patient row
  practice_id     uuid NOT NULL,
  appointment_id  uuid,
  phone           text,                      -- collected at booking
  email           text,                      -- collected at booking
  token           text UNIQUE NOT NULL,      -- single-use, expiring
  channels        text[] NOT NULL,           -- 'whatsapp'|'email'
  sent_at         timestamptz,
  resent_count    int NOT NULL DEFAULT 0,
  opened_at       timestamptz,
  account_created_at timestamptz,
  expires_at      timestamptz NOT NULL,
  status          text NOT NULL DEFAULT 'sent'   -- 'sent'|'opened'|'completed'
                                                 -- |'expired'|'revoked'
);

-- Which forms this patient owes, for this visit, and why
CREATE TABLE tier2.form_assignment (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id      uuid NOT NULL REFERENCES tier2.patient(id),
  practice_id     uuid NOT NULL,
  appointment_id  uuid,
  form_template_id uuid NOT NULL REFERENCES tier1.form_template(id),
  form_template_version int NOT NULL,
  required        boolean NOT NULL DEFAULT true,
  reason          text NOT NULL,             -- 'new_patient'|'consent_missing'
                                             -- |'consent_expired'|'visit_type'
                                             -- |'specialty_intake'|'periodic_update'
  status          text NOT NULL DEFAULT 'pending',  -- 'pending'|'in_progress'
                                                    -- |'completed'|'expired'|'waived'
  channel         text,                      -- 'portal'|'kiosk'|'staff_assisted'
  assigned_at     timestamptz NOT NULL DEFAULT now(),
  due_at          timestamptz,               -- normally the appointment start
  completed_at    timestamptz,
  completed_by    text,                      -- 'patient'|'guardian'|'staff'
  waived_by       uuid, waive_reason text
);
CREATE INDEX ON tier2.form_assignment (appointment_id) WHERE status <> 'completed';

-- In-office device registry (Tier 1: no patient data on the device row itself)
CREATE TABLE tier1.kiosk_device (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id     uuid NOT NULL,
  label           text NOT NULL,             -- "Tabletă recepție 1"
  device_token    text UNIQUE NOT NULL,
  last_seen_at    timestamptz,
  active          boolean NOT NULL DEFAULT true
);

-- A kiosk hand-over session — scoped to one patient, one appointment, short-lived
CREATE TABLE tier2.kiosk_session (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id       uuid NOT NULL REFERENCES tier1.kiosk_device(id),
  practice_id     uuid NOT NULL,
  patient_id      uuid NOT NULL REFERENCES tier2.patient(id),
  appointment_id  uuid,
  opened_by       uuid NOT NULL,             -- staff member who handed the device over
  started_at      timestamptz NOT NULL DEFAULT now(),
  expires_at      timestamptz NOT NULL,      -- hard timeout
  ended_at        timestamptz,
  end_reason      text,                      -- 'completed'|'timeout'|'staff_closed'
  assignments     uuid[] NOT NULL            -- exactly which form_assignments are exposed
);
```

---

## 4. Controlled terminology — the lists both sides choose from

Free text is the enemy of a usable record. Every statement about **allergies, conditions, surgical interventions, family history, risk factors and immunisations** — whether the patient declares it in a pre-visit form or the physician records it in the consultation — must come from **the same controlled list with stable codes**. Otherwise "penicilină", "Penicilina", and "alergie la peniciline" become three unrelated strings and the record is unusable for safety checks, reporting or DES export.

### 4.1 The lists to seed

| Terminology | Contents | Backing code |
|---|---|---|
| `allergen` | Medication allergens (by DCI and by ATC class), foods, environmental/inhalant, contrast media and anaesthetics, insect venom, latex | ATC / CIM / internal |
| `allergy_reaction` | Rash, urticaria, angioedema, anaphylaxis, gastrointestinal, respiratory, other | internal |
| `condition` | Diseases and chronic conditions | ICD-10 |
| `procedure` | Surgical interventions and procedures | internal (+ CNAS code where reimbursed) |
| `family_condition` | Conditions relevant in family history (cardiovascular, oncological, metabolic, neurological, psychiatric…) | ICD-10 subset |
| `risk_factor` | Smoking, alcohol, physical inactivity, diet, occupational exposure, substance use | internal |
| `immunisation` | Vaccines in the national schedule + common optional ones | internal |
| `specialty` | Medical specialties (§9) | internal + CNAS |

### 4.2 Two labels per item — the key design decision

Every `terminology_item` carries **a patient label and a clinical label** for the same code:

| `code` | `label_patient` | `label_clinical` |
|---|---|---|
| `cond.htn` | "Tensiune arterială mare" | "Hipertensiune arterială esențială" |
| `cond.dm2` | "Diabet (de tip 2)" | "Diabet zaharat tip 2" |
| `alg.penicillins` | "Penicilină (și antibiotice înrudite)" | "Alergie la peniciline (ATC J01C)" |
| `proc.appendectomy` | "Operație de apendicită" | "Apendicectomie" |

The patient sees plain language; the physician sees the clinical term; **the stored value is the code**. One entity, two renderings — this is what makes patient declarations and physician records the same data.

`synonyms` carries lay phrasings and abbreviations ("HTA", "tensiune", "hipertensiune") so search finds the item however it is typed.

### 4.3 Hierarchy matters for allergens

Allergens are hierarchical (`parent_id`): a patient may know only "penicillin", while a physician may record the specific substance. Class-level entries carry `atc_code`; substance-level entries carry `cim_code`/`atc_code`. Recording at class level is legitimate and must not be forced down to a substance the patient cannot know.

### 4.4 The escape hatch — "other, specify"

`allows_free_text` permits an uncoded entry when nothing fits. Such entries:
- are stored as free text on the clinical row **and** logged in `terminology_uncoded`;
- are visibly marked as uncoded in the UI;
- accumulate an `occurrences` count — a recurring uncoded term is a signal to add it to the platform list.

Never silently discard an uncoded entry, and never auto-map it to a "close enough" code.

### 4.5 ⚠️ Patient declarations are declarations, not confirmed record

When a patient selects allergies/conditions/procedures in a pre-visit form, rows are created with `source = 'patient_declared'` and `confirmed_at IS NULL`. They are **not** confirmed clinical record until the physician confirms them.

**But — and this is the critical exception — an unconfirmed patient-declared allergy IS surfaced at prescribing**, visibly marked "declarat de pacient, neconfirmat". Hiding a declared penicillin allergy because a physician has not yet clicked would be a patient-safety defect. The confirmation gate governs what becomes *record*; it must never suppress a *safety signal*.

The same does not apply to conditions or procedures: those wait for confirmation before entering the cumulative history, and are shown to the physician as a pending declaration list at the start of the visit.

### 4.6 Physician side — same lists, richer access

The physician's forms bind to the same terminology, with `physician_selectable` opening entries a patient should not self-select. The physician can also:
- confirm, edit or reject a patient declaration (with the reason recorded);
- record at a more specific level than the patient chose;
- add a practice-level entry (§5.4) when the platform list lacks something.

---

## 5. The platform library and practice inheritance

### 5.1 Three layers, not two

```
PLATFORM LIBRARY   — authored once by us: terminology lists, specialty catalogue,
                     core forms, specialty note templates, document templates
        ↓ fork (adopt)
PRACTICE LIBRARY   — each practice's own versioned copies; may ADD, never weaken
        ↓ fill
PATIENT RECORD     — the filled instances, pinned to the version used
```

Everything a practice uses starts as a platform artefact. A practice never begins from a blank page, and never has to invent a consent form, an allergy list or a referral layout.

### 5.2 Adoption and forking

- A platform artefact (`scope = 'platform'`) is **read-only** for practices and immediately usable as-is.
- "Customise" creates a practice copy (`scope = 'practice'`, `source_template_id` + `source_version` set, `template_lineage` row written).
- The practice copy is versioned independently from that point.

### 5.3 The extension rule — add, never weaken

A practice fork **may**:
- add new fields, sections, options and terminology entries;
- reorder and relabel non-core fields;
- change its own document wording (outside statutory forms).

A practice fork **may not**:
- remove or retype a field listed in `locked_field_keys` (the inherited core);
- weaken a safety type (an `icd10` field cannot become `text_short`; a `medication` field cannot lose per-line confirmation);
- alter the layout of a statutory CNAS form (`is_official_form = true`);
- delete a consent form required by law.

This is the enforcement of the platform's promise that *a practice cannot build an unsafe form*, extended to the whole library.

### 5.4 Practice terminology extensions

A practice may add entries to a list (`practice_terminology_item`) without forking the list. Entries are local by default; a practice may propose an entry for platform promotion (`promotion_status = 'proposed'`). Recurring uncoded terms (§4.4) and frequently proposed entries are the input to platform curation — the library improves from real use, exactly like the medicines formulary.

### 5.5 Upstream updates

When a platform artefact gains a new version, every practice forked from it is notified (`upstream_version_seen` vs. current). The practice sees what changed and chooses to merge or stay. **Two exceptions merge automatically, without asking:**
- a legally mandated consent-text update;
- a safety-type correction on a core field.

Everything else is the practice's choice. Never silently rewrite a practice's active template.

---

## 6. New and returning patients — onboarding and form assignment

### 6.1 The booking-time fork

```
Appointment requested (phone / WhatsApp / portal / front desk)
        ↓
Does this patient exist?  (match on CNP if known, else phone + name + DOB)
        ↓
   ┌────┴─────────────────────────────┐
   │ NO — new patient                 │ YES — returning patient
   │                                  │
   │ collect PHONE + EMAIL            │ check what is missing or expired:
   │ create provisional patient row   │  · consents not granted / superseded
   │ create patient_invitation        │  · intake for this visit type
   │ assign the full new-patient set  │  · periodic data refresh due
   │ send invitation + forms          │ assign only those
   │   via WhatsApp AND email         │ send via the patient's consented channel
   └──────────────────────────────────┘
        ↓
Patient opens the link → creates the portal account → completes assigned forms
        ↓
Not completed by the appointment? → kiosk hand-over in the office (§6.5)
```

### 6.2 New patient — what is collected when

At booking the reception agent (human or AI) collects only **phone and email** — enough to reach the patient. Everything else the patient enters themselves, in the portal, where the controlled lists and validation live.

The invitation is sent on **both WhatsApp and email** (WhatsApp for reach, email as the durable link), carrying a single-use expiring token. Opening it leads to account creation (passwordless magic link or Google OAuth) and then straight into the assigned forms.

### 6.3 Returning patient — only what is missing

A returning patient is never asked to re-enter what the record already holds. The assignment engine (§6.4) computes the delta: missing or expired consents, the intake specific to this visit type, and any periodic refresh that is due. If nothing is missing, no forms are sent — silence is the correct behaviour.

### 6.4 The assignment engine

Runs when an appointment is created or its type changes, and again on a schedule before the visit:

| Rule | Assigns |
|---|---|
| Patient has no account | Account initialisation + identity/contact + insurance |
| Consent absent or superseded by a newer version | That consent form |
| Consent revoked | Nothing — record the state, flag to the practice |
| First visit at this practice | Allergies, medication, personal/family history, procedures, risk factors |
| Visit type / specialty has an intake template | That intake |
| Cumulative data older than the practice's refresh interval | A short "still accurate?" confirmation form |
| Minor patient | Guardian declaration |
| Recording consent missing | Assigned but marked **in-office only** (Law 46/2003 — collected at the visit, not remotely) |

Reminders follow the existing reminder pipeline (T-24h / T-2h), and the assignment status is visible to the front desk on the day's schedule: who is ready, who is not.

### 6.5 In-office fallback — kiosk hand-over

If forms are still pending when the patient arrives, the practice hands over a tablet:

1. Staff opens a `kiosk_session` for that patient and appointment.
2. The device shows **only** the pending `form_assignments` for that session — nothing else in the platform.
3. Hard timeout (`expires_at`), auto-lock on inactivity, no navigation outside the session, no access to the clinical record.
4. Session ends on completion, timeout, or staff close; the device returns to a neutral screen with no patient data.
5. `completed_by = 'patient'` — or `'staff'` when a staff member fills it in for a patient who cannot, which must be recorded, not hidden.

**Consent on a kiosk is still consent:** the full text is shown, the patient acts, and the session records the channel. Assisted completion by staff never applies to consent — the patient acts personally, or the consent is collected on paper and attached.

### 6.6 The privacy line at booking

Phone and email are collected to deliver care and forms — that is the only purpose. Marketing consent is separate and never bundled into the invitation. An invitation token grants access to the invited person's own record only, expires, and is single-use.

---

## 7. Rules that must hold (test these)

1. **Nothing AI-generated enters the record without an explicit physician click.** `confirmed_by`/`confirmed_at` on every clinical write; unconfirmed content is invisible to history, reports, billing and the assistant — with the allergy exception in rule 7.
2. **Per-line prescription confirmation.** Bulk confirm must be structurally impossible for `prescription_line`.
3. **ICD-10 is autocomplete-only.** No code path writes a diagnosis code from free text.
4. **Coded, not typed.** Allergies, conditions, procedures, family history, risk factors and immunisations are selected from `tier1.terminology_item` on **both** the patient and the physician side. Free text is possible only where `allows_free_text`, is marked uncoded, and is logged in `terminology_uncoded` (§4.4).
5. **One entity, two labels.** The stored value is the code; the patient sees `label_patient`, the physician sees `label_clinical`. No code path stores a label instead of a code.
6. **Patient input is a declaration, not record.** Portal and kiosk input writes rows with `source = 'patient_declared'` and `confirmed_at IS NULL`; it becomes record only on physician confirmation. Patients never write to `visit_*` clinical fields, never to a confirmed row, and never to another patient's data.
7. **⚠️ Declared allergies are surfaced even when unconfirmed.** A patient-declared allergy appears at every prescribing action, visibly marked as declared-and-unconfirmed. The confirmation gate governs what becomes *record*; it must never suppress a *safety signal*. Conditions and procedures do wait for confirmation.
8. **Allergies are safety data.** An allergy row is never silently deactivated; deactivation requires a reason and a physician.
9. **The template version is pinned on the visit.** A note written under template v3 renders under v3 forever, even after v4 activates.
10. **A practice fork may add, never weaken.** Locked core fields cannot be removed or retyped; a safety type cannot be downgraded; statutory form layouts cannot be altered; legally required consents cannot be deleted (§5.3).
11. **No computed clinical interpretation.** BMI (a formula) is fine; a "obese"/"abnormal"/"high risk" classification is not. Lab reference ranges come from the issuing lab, never from the platform (lab brief §1).
12. **A kiosk session is scoped and short-lived.** It exposes only the pending assignments for one patient and one appointment, times out, and leaves no patient data on the device. Staff-assisted completion is recorded, never hidden — and never applies to consent.
13. **An invitation token is single-use, expiring, and grants access only to the invited person's own record.**
14. **Every Tier 2 read is audited.** Including portal reads by the patient themselves and kiosk sessions.
15. **Minors:** records for patients under 18 carry `legal_guardian`; consent flows require the guardian; the portal grants access to the guardian, with a defined transition at majority.
16. **Retention.** Records are retained per Legea 95/2006 obligations; deletion requests are handled against that retention duty, not blindly (document the tension explicitly for the DPO).

---

## 8. Forms and templates catalogue

### 8.1 Platform-core forms (fixed — not editable by the practice)

| # | Form | Writes to |
|---|---|---|
| C1 | Patient registration / demographics | `patient` |
| C2 | Insurance status | `patient_insurance` |
| C3 | Consent — contact data processing (GDPR) | `patient_consent` |
| C4 | Consent — health data processing (Art. 9) | `patient_consent` |
| C5 | Consent — consultation audio recording (Law 46/2003) | `patient_consent` |
| C6 | Informed consent — treatment/procedure | `patient_consent` |
| C7 | Allergies and intolerances | `patient_allergy` |
| C8 | Current / chronic medication | `patient_medication` |
| C9 | Personal, family and surgical history; risk factors | `patient_history_item` |
| C10 | Vitals | `visit_vitals` |
| C11 | Legal guardian (minors) | `patient.legal_guardian` |

### 8.2 Form-builder forms (per practice / specialty)

| Kind | Purpose |
|---|---|
| `clinical_note` | The consultation note structure — **the extraction contract for the Scribe** |
| `previsit_intake` | Structured pre-visit questionnaire, filled at home |
| `followup` | Post-visit follow-up questions (structured answers, escalation-typed) |
| `consent` | Practice-specific procedure consents (from vetted legal base templates) |
| `admin` | Practice-specific administrative forms |

### 8.3 Clinical note templates — 10 priority specialties

Every template starts from the **generic clinical spine**: Reason for presentation → History of present illness → Personal/family history (pulled from cumulative) → Clinical examination → Investigations → Diagnosis (ICD-10) → Treatment plan → Follow-up. The specialty adds and replaces the examination block.

| Specialty | Specialty-specific blocks |
|---|---|
| **Family medicine** | Preventive screening checklist, immunisations, chronic disease register, whole-system brief exam, social/functional context |
| **Cardiology** | Cardiovascular risk factors, functional class (NYHA/CCS as recorded), BP series, pulse/rhythm, heart sounds/murmurs, oedema, ECG findings, echo findings, anticoagulation status |
| **Diabetes, nutrition & metabolic** | Glycaemic profile, HbA1c series, weight/BMI/waist, insulin/oral regimen, hypoglycaemia episodes, foot examination, retinal screening date, renal monitoring |
| **Internal medicine** | Full system-by-system examination, comorbidity summary, polypharmacy review |
| **Endocrinology** | Thyroid/adrenal/gonadal axis findings, palpation, hormone panel history, growth/development (if paediatric) |
| **Dermatovenerology** | Lesion inventory (site, size, morphology, distribution), dermoscopy notes, photographic attachments, phototype |
| **Paediatrics** | Growth percentiles (weight/height/head circumference), developmental milestones, feeding, immunisation schedule status, guardian present |
| **Obstetrics & gynaecology** | Menstrual/obstetric history (G/P), LMP, pregnancy status and gestational age, ultrasound findings, cytology screening date |
| **Neurology** | Cranial nerves, motor/sensory, reflexes, coordination, gait, cognitive screen, seizure diary |
| **Psychiatry** | Mental state examination, risk assessment (structured, escalation-typed), current psychotropics, psychosocial context, functioning |

All other specialties (§9) start from the **generic clinical template** and are shaped by the physician in the form builder.

> ⚠️ **Note on scores and scales.** Fields that merely *record* a score a physician determined (NYHA class, a documented scale value) are data capture and are fine. A field that *computes and interprets* a clinical score crosses into decision support — treat any such request under the regulated-software boundary (medicines brief §10), not as a form field.

### 8.4 Document templates — referrals, letters and certificates

Two regimes, and the distinction matters:

- **Statutory CNAS forms** (`is_official_form = true`) — layout and content are prescribed; the platform fills the official form and must not restyle it. Required for reimbursed referrals.
- **Free-form professional documents** — the practice's letterhead and wording, used for private referrals and clinical correspondence.

| # | Document | Regime | Key content |
|---|---|---|---|
| D1 | **Referral to a specialist** (*bilet de trimitere către specialist*) | CNAS statutory when reimbursed | Patient + insurance data, issuing physician + practice code, target specialty, ICD-10 diagnosis/suspicion, reason, validity |
| D2 | **Referral for paraclinical investigations** (*bilet de trimitere pentru investigații paraclinice*) | CNAS statutory when reimbursed | Requested tests with CNAS codes, diagnosis justification, urgency, validity |
| D3 | **Medical letter to the family doctor** (*scrisoare medicală*) | Free-form | Findings, diagnosis, treatment prescribed, recommendations, follow-up plan — the specialist closing the loop back to the GP |
| D4 | **Private referral / recommendation letter** | Free-form | Named colleague or clinic, clinical summary, **the specific question being asked**, what has already been done |
| D5 | **Private investigation recommendation** | Free-form | Requested tests (lab catalogue-bound), clinical context for the laboratory, preparation instructions for the patient |
| D6 | **Hospitalisation referral** (*bilet de internare*) | CNAS statutory when applicable | Diagnosis, justification for admission, relevant history, current treatment |
| D7 | **Sick leave certificate** (*certificat de concediu medical*) | Statutory | Series/number, ICD-10 code, period, benefit code, employer data |
| D8 | **Medical attestation** (*adeverință medicală*) | Free-form | Purpose-bound statement (school, employment, sport, driving) — content limited to what the purpose requires |
| D9 | **Medical device recommendation** | CNAS statutory when reimbursed | Device type, diagnosis justification, prescribed period |
| D10 | **Post-visit patient summary** | Free-form, plain language | What was discussed, treatment, what to watch for, when to return — **generated only from the confirmed note** |
| D11 | **Second-opinion referral pack** | Free-form | Clinical summary + attached investigations, explicitly framed as a second opinion request |

**Generation rules for all issued documents:**
- Generated **only from confirmed content** (`visit.confirmed_at IS NOT NULL`).
- 🔴 Physician reviews and confirms before issuing — the referral is a clinical artefact, not an automatic export.
- Rendered PDF is stored in `patient_document` (kind `issued_document`) and linked from the referral/certificate row.
- Every issued document carries: issuing physician name and *parafa* code, practice identification, date, and (where statutory) series/number.
- Delivery is logged (`delivered_via`); portal delivery requires the patient's communication consent.

### 8.5 Template placeholders (document body)

```
{{patient.full_name}} {{patient.cnp}} {{patient.birth_date}} {{patient.address}}
{{patient.insurance.status}} {{patient.insurance.house}}
{{practice.name}} {{practice.address}} {{practice.contract_code}}
{{physician.full_name}} {{physician.specialty}} {{physician.parafa}}
{{visit.date}} {{visit.diagnoses}} {{visit.clinical_summary}}
{{referral.target_specialty}} {{referral.question}} {{referral.requested_items}}
{{issued.date}} {{issued.valid_until}} {{issued.series}} {{issued.number}}
```

`document_template.required_fields` is validated before rendering — a referral missing the diagnosis or the clinical summary cannot be issued.

### 8.6 Required forms — the complete generated set

These are generated by the platform and assigned by the engine in §6.4. **P** = completed by the patient (portal or kiosk), **C** = completed by the practice.

#### Patient-completed

| # | Form | Trigger | Writes to |
|---|---|---|---|
| P1 | Account initialisation (identity, contact) | New patient, no account | `patient` |
| P2 | Identity document details | New patient | `patient` |
| P3 | Insurance declaration | New patient; annual refresh | `patient_insurance` |
| P4 | Guardian declaration | Patient under 18 | `patient.legal_guardian` |
| P5 | Consent — contact data processing | Missing or superseded | `patient_consent` |
| P6 | Consent — health data processing (Art. 9) | Missing or superseded | `patient_consent` |
| P7 | Consent — communication channel (WhatsApp/email) | Missing | `patient_consent` |
| P8 | **Allergies declaration** (controlled list) | First visit; refresh interval | `patient_allergy` (`patient_declared`) |
| P9 | **Conditions / medical history** (controlled list) | First visit; refresh interval | `patient_history_item` |
| P10 | **Surgical interventions** (controlled list) | First visit; refresh interval | `patient_history_item` |
| P11 | **Family history** (controlled list) | First visit | `patient_history_item` |
| P12 | **Current medication** (medicines catalogue) | First visit; refresh interval | `patient_medication` |
| P13 | **Supplements taken** (separate list) | First visit; refresh interval | `patient_supplement` |
| P14 | Risk factors / lifestyle (controlled list) | First visit; refresh interval | `patient_history_item` |
| P15 | Immunisation history (controlled list) | Paediatrics; on request | `patient_history_item` |
| P16 | Pre-visit intake (specialty / visit-type specific) | Every visit where a template exists | `visit_note_field` (pre-visit) |
| P17 | Document upload (prior results, letters) | Optional, always available | `patient_document` (unreviewed) |
| P18 | "Still accurate?" confirmation | Cumulative data older than the refresh interval | Confirms or reopens P8–P14 |

#### In-office only (never remote)

| # | Form | Why |
|---|---|---|
| P19 | Consent — consultation audio recording | Law 46/2003 — collected in the office, at the visit |
| P20 | Informed consent — specific procedure | Explained by the physician, then signed by the patient |

#### Practice-completed

| # | Form | When | Writes to |
|---|---|---|---|
| C1 | Vitals | Every visit | `visit_vitals` |
| C2 | Clinical note (specialty template) | Every visit | `visit_note_field` |
| C3 | Diagnosis (ICD-10) | Every visit | `visit_diagnosis` |
| C4 | Prescription | When prescribing | `prescription` + lines |
| C5 | Investigation order | When ordering | `investigation_order` |
| C6 | Referral / medical letter | When referring | `referral` |
| C7 | Medical certificate | On issue | `medical_certificate` |
| C8 | Review of patient declarations | Start of visit, when declarations pending | Confirms P8–P14 rows |
| C9 | Review of patient uploads | When uploads pending | Sets `patient_document.reviewed_at` |
| C10 | Post-visit summary | Generated from the confirmed note | `patient_document` (issued) |

#### Assignment matrix at a glance

| Situation | Assigned |
|---|---|
| New patient, first booking | P1–P3, P5–P7, P8–P14, P16 (+P4 if minor) |
| Returning patient, consents current | P16 only (if the visit type has an intake) |
| Returning patient, consent version superseded | The affected consent + P16 |
| Returning patient, data older than refresh interval | P18, reopening whatever it flags |
| Any patient, at the visit | P19 (recording), P20 if a procedure is planned |
| Patient arrives with pending assignments | The same set, via kiosk session (§6.5) |

---

## 9. Romanian medical specialties — full catalogue

> Seed for `tier1.specialty`. **Verify against the current Ministry of Health nomenclature before go-live** — the list is amended by ministerial order and this seed reflects the established structure, not a legally certified extract.

### 9.1 Clinical specialties
Allergology and clinical immunology · Anaesthesia and intensive care · Cardiology · Clinical pharmacology · Dermatovenerology · Diabetes, nutrition and metabolic diseases · Emergency medicine · Endocrinology · Family medicine · Gastroenterology · Geriatrics and gerontology · Haematology · Infectious diseases · Internal medicine · Medical genetics · Medical oncology · Medical rehabilitation (physical and balneological medicine) · Nephrology · Neonatology · Neurology · Occupational medicine · Paediatrics · Pneumology · Psychiatry · Radiotherapy · Rheumatology · Sports medicine · Work capacity medical expertise

### 9.2 Paediatric specialties (separate specialties or subspecialties)
Paediatric cardiology · Paediatric endocrinology · Paediatric gastroenterology · Paediatric haematology and oncology · Paediatric nephrology · Paediatric neurology · Paediatric pneumology · Paediatric psychiatry · Paediatric rheumatology

### 9.3 Surgical specialties
Cardiovascular surgery · General surgery · Neurosurgery · Obstetrics and gynaecology · Ophthalmology · Oral and maxillofacial surgery · Orthopaedics and traumatology · Otorhinolaryngology (ENT) · Paediatric orthopaedics · Paediatric surgery · Plastic surgery, aesthetic and reconstructive microsurgery · Thoracic surgery · Urology · Vascular surgery

### 9.4 Paraclinical specialties
Anatomical pathology · Epidemiology · Hygiene · Laboratory medicine · Legal medicine · Medical microbiology · Nuclear medicine · Public health and management · Radiology and medical imaging

### 9.5 Dental medicine
General dentistry · Dento-alveolar surgery · Endodontics · Oral and maxillofacial surgery · Orthodontics and dento-facial orthopaedics · Paediatric dentistry (pedodontics) · Periodontology · Prosthetic dentistry

### 9.6 Pharmacy
General pharmacy · Clinical pharmacy · Pharmaceutical laboratory

### 9.7 Complementary competences (*atestate de studii complementare*)
Not specialties, but they change what a physician documents — seed `tier1.competence`: general ultrasound · cardiac ultrasound (echocardiography) · vascular ultrasound · digestive endoscopy · bronchoscopy · interventional cardiology · electrophysiology and cardiac pacing · diabetic foot care · palliative care · pain management · sleep medicine · acupuncture · homeopathy · manual medicine · apiphytotherapy · aesthetic medicine · clinical nutrition · genetic counselling · medical management · telemedicine

**Modelling note:** paediatric variants and subspecialties use `parent_code`; a physician profile carries one primary specialty plus optional secondary specialties and competences, and this drives which templates are offered — never which templates are *allowed*.

---

## 10. Patient portal — scope and boundaries

### 10.1 What the patient can see
A **curated view**, not the raw clinical note: appointments, post-visit plain-language summaries, prescriptions issued, investigations ordered, documents issued to them, their own uploads, and their consent status.

**Deliberately not exposed by default:** the raw clinical note text, internal annotations, and unconfirmed drafts. Legally the patient has a right of access to their record; that right is served by a **documented request flow** (which produces a complete export under physician oversight), not by streaming raw clinical notes into an app. Make this an explicit practice-configurable policy, not a silent product decision.

### 10.2 What the patient can do
| Action | Result |
|---|---|
| Complete account initialisation | `patient` — identity and contact |
| **Declare allergies** (from the controlled list) | `patient_allergy`, `source='patient_declared'`, unconfirmed — **but surfaced at prescribing** (§4.5) |
| **Declare conditions / procedures / family history / risk factors** (controlled lists) | `patient_history_item`, `patient_declared`, pending physician confirmation |
| **Declare current medication and supplements** | `patient_medication` / `patient_supplement`, `patient_declared`, pending confirmation |
| Fill a pre-visit intake form | `visit_note_field` staged as pre-visit data, physician reviews at the visit |
| Upload a document (lab result from another provider, prior letter) | `patient_document` with `reviewed_at IS NULL` — **not clinical data until reviewed** |
| Update contact details | Direct write to contact fields only (phone, email, address) — never clinical fields |
| Grant or revoke consents | `patient_consent` |
| Answer a follow-up question | Structured answer; free text is classified and routed per `process-flows §5.5` |
| Confirm "still accurate?" (P18) | Confirms or reopens the cumulative declarations |

Declarations are made **by selecting from controlled lists** (§4), never by typing free clinical text — except through the marked "other, specify" escape hatch.

### 10.3 Boundaries
- Patient input creates **declarations**, never confirmed record — it does not write to `visit_*` clinical fields, does not modify a confirmed row, and does not touch another patient's data.
- **The one deliberate exception:** a declared allergy is surfaced at prescribing while still unconfirmed, visibly marked as such. Safety signals are not gated behind confirmation.
- Uploaded documents are visibly marked as unreviewed until a physician reviews them.
- The portal must not present anything that reads as clinical interpretation of the patient's own data.
- A patient attending several practices sees a per-practice view; practices do not see each other's content.

### 10.4 Kiosk mode is the same portal, narrowed
The in-office tablet (§6.5) runs the same forms with the same rules, restricted to one patient's pending assignments, with a hard timeout and no navigation outside the session.

---

## 11. Compliance and interoperability

### 11.1 Consent granularity
Consents are separate rows with separate legal bases, collected at the right moment — recording consent is collected **in the office, at the first visit**, not at account creation.

### 11.2 Audit
Every Tier 2 read and write is logged: actor, patient, action, timestamp. Portal reads by the patient are logged too.

### 11.3 Minors and guardians
`legal_guardian` on the patient; guardian-mediated consent; portal access granted to the guardian with a defined transition at 18.

### 11.4 Retention and erasure
Retention follows Legea 95/2006 record-keeping duties. An erasure request is assessed against that legal obligation — the platform must support documenting the decision, not silently deleting or silently refusing.

### 11.5 DES compatibility (design now, export later)
Legea 95/2006 requires systems used by providers to be compatible with the national Electronic Health Record (DES) within the CNAS platform, with security and confidentiality guaranteed in transmission. Practical consequence for this schema:

- Keep clinical anchors **structured, not free text**: diagnoses as ICD-10 codes, medicines as CIM codes, investigations as CNAS/LOINC codes, allergies coded where possible, vitals as typed numerics.
- Keep a stable per-visit identity and issuing-physician identity (*parafa*).
- Build the export as a separate mapping layer against the DES specification when it is scheduled — the schema above is designed so this does not require reshaping the record.

### 11.6 SIUI / billing
Confirmed visits feed billing and CNAS reporting; codes are human-validated before export (existing HITL rule). Referral and certificate series/numbers must reconcile with statutory numbering.

---

## 12. Build phases

**Phase A — Core patient record.** `patient`, `practice_patient`, `patient_insurance`, `patient_consent`, platform-core forms C1–C6, C11.
*Gate:* a patient can be registered with CNP checksum validation; consents are separate rows with legal basis and version; no clinical content yet.

**Phase B — Cumulative clinical record.** `patient_allergy`, `patient_history_item`, `patient_medication`, `patient_supplement`, forms C7–C9.
*Gate:* active allergies surface at prescribing; nothing is active without physician confirmation; supplements cannot reach a prescription field.

**Phase C — Encounter and note.** `visit`, `visit_note_field`, `visit_vitals`, `visit_diagnosis`, template pinning, per-field confirmation UI.
*Gate:* a note written under template v3 still renders under v3 after v4 activates; unconfirmed fields are invisible everywhere; ICD-10 cannot be free text.

**Phase D — Prescription and investigations.** `prescription`, `prescription_line`, `investigation_order`.
*Gate:* per-line confirmation enforced, bulk confirm structurally impossible; price/sublist snapshots resolve at issue date.

**Phase E — Specialty templates.** Generic spine + the 10 priority templates (§5.3), specialty catalogue seeded (§6).
*Gate:* a practice can adopt, edit and version a specialty template; the Scribe extraction prompt is generated from the active schema.

**Phase F — Documents, referrals, certificates.** `document_template`, `referral`, `medical_certificate`, `patient_document`, rendering pipeline (§5.4).
*Gate:* referrals generate only from confirmed visits; required fields validated before issuing; statutory forms keep their prescribed layout; issued PDFs land in `patient_document`.

**Phase G — Controlled terminology.** `terminology`, `terminology_item` (two labels per entry), `practice_terminology_item`, `terminology_uncoded`; seed the eight lists (§4.1); dropdown components for patient and physician.
*Gate:* the same code renders as `label_patient` in the portal and `label_clinical` in the app; search finds an item by lay synonym; an uncoded entry is marked and logged, never auto-mapped.

**Phase H — Platform library and practice forking.** `scope`, lineage, locked fields, adoption, upstream notifications.
*Gate:* a practice fork can add a field but cannot remove a locked one, cannot downgrade a safety type, and cannot restyle a statutory form; a mandated consent update merges automatically, everything else asks.

**Phase I — Onboarding and form assignment.** `patient_invitation`, `form_assignment`, the assignment engine (§6.4), WhatsApp + email invitation delivery, front-desk readiness view.
*Gate:* a new patient booking produces the full assignment set and an invitation on both channels; a returning patient with current consents receives only the visit intake; a revoked consent assigns nothing and flags the practice; tokens are single-use and expiring.

**Phase J — Patient portal.** Curated view, declarations via controlled lists, uploads, consent management.
*Gate:* declarations land as `patient_declared` and unconfirmed; a declared allergy is visible at prescribing while unconfirmed; no portal input reaches a clinical field without confirmation; per-practice isolation holds.

**Phase K — Kiosk mode.** `kiosk_device`, `kiosk_session`, hand-over flow, timeout and auto-lock.
*Gate:* a session exposes only that patient's pending assignments; timeout ends it; no patient data remains on the device; staff-assisted completion is recorded and blocked for consent forms.

**Phase L — DES export mapping.** Built against the published DES specification when scheduled.
