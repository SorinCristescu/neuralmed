# Claude Code brief — lab test catalogue & results

> Feature brief: build a catalogue of medical laboratory tests used in Romania, and a results subsystem that stores values **with the reference ranges as issued by the performing laboratory**.
>
> Read `VISION.md`, `functional-spec-en.md` (§10.2 lab result notifications), `process-flows-en.md` (§6 HITL matrix), and `claude-code-brief-medicines-db.md` (§9 establishes the retrieval-vs-interpretation boundary this brief reuses) before starting.
>
> **Companion, not a copy, of the medicines brief.** The medicines subsystem is entirely Tier 1. This one straddles both tiers: the **catalogue is Tier 1**, **results are Tier 2 (PHI)**. Conflating them is a defect.

---

## 0. Mandate

1. **Catalogue** — identity of lab tests: what the test is, its Romanian name, its CNAS code (billing) and LOINC code (interoperability). Tier 1.
2. **Per-lab mapping** — each laboratory uses its own internal codes; map them to the catalogue. Tier 1.
3. **Results** — the value, its unit, and **the reference range exactly as the performing lab issued it**, per result. Tier 2.

**Non-goal:** a national reference-range database. It does not exist and must not be invented — see §2.1 and §9. **Non-goal:** computing whether a result is abnormal. See §10.

---

## 1. The central design rule (read before writing any schema)

> **The catalogue holds identity. The result holds interpretation — as issued by the laboratory.**

Reference intervals are **not a property of the test**. They are a property of the *laboratory that performed it*, because they depend on the analytical method, instrument, reagent kit, reference population, age, sex, pregnancy status, and units. Every accredited lab establishes and validates **its own** intervals (ISO 15189) and prints them on the report. The same TSH at three Romanian labs carries three different ranges — and all three are correct.

Therefore: **`ref_min` / `ref_max` live on `lab_result`, never on `lab_test_catalogue`.** If the report doesn't state a range, the fields stay NULL. They are never back-filled from the catalogue, from another lab, or from a textbook.

Concrete confirmation that the report — not a central database — is the source of truth: CNAS requires laboratories to print the estimated glomerular filtration rate (eRGF, CKD-EPI 2009 formula) on the analysis bulletin at every serum creatinine determination; **if the bulletin doesn't carry it, the investigation isn't reimbursed.** The regulator mandates what the *lab* writes on the *report*. It keeps no central value store.

**Why this matters beyond correctness:** if the platform displays "normal: 4.0–11.0" while the performing lab said 4.5–10.5, the platform has made a clinical assertion with wrong data. Same failure shape as the specialty mapping and interaction checking — non-authoritative data presented as authoritative.

---

## 2. Invariants (violating any is a defect)

1. **Reference ranges live on the result, never the catalogue.** No platform-level "normal range" field exists on `lab_test_catalogue`. Assert this structurally.
2. **Plausibility bounds are not reference ranges.** Separate fields, separate table, separate purpose (§7). They exist only to catch transcription errors and must never surface as clinical information.
3. **Never compute an abnormal flag.** Display the lab's own flag (`flag_lab`) if the report carries one. The platform does not derive H/L/N, does not colour by severity, does not rank importance. See §10.
4. **Tier discipline.** `lab_test_catalogue` and `lab_provider_test_map` are Tier 1 (public reference). `lab_result` and result bulletins are **Tier 2 (PHI)** — a bulletin carries patient name and CNP. Never mix.
5. **No PHI to an external LLM unredacted.** If LLM-assisted extraction is used on a bulletin (§6.3), it passes the redaction gate first, exactly like the Scribe.
6. **Every extracted value is physician-confirmed.** An extraction error on a lab value is a patient-safety issue. Per-value confirmation, same friction class as prescription lines (🔴). No silent save.
7. **The catalogue grows from reality, not from a fantasy of completeness.** There is no exhaustive national list of every test every centre offers (§9). Seed the common set, extend via adapters and observed results.
8. **Attribution.** Source and version shown wherever catalogue data is surfaced — same principle as ICD-10, medicines, RCP.

---

## 3. The sources

| Source | Provides | Format | Where | Cadence |
|---|---|---|---|---|
| **CNAS paraclinical nomenclator** | Reimbursed lab tests + imaging: name, code, tariff | PDF/XLSX annexes to the Contract-cadru (HG 521/2023 + MS/CNAS implementing orders); also "Nomenclatoare SIUI" per county house | `cnas.ro`, county `cas.cnas.ro/{judet}` pages | Per contracting cycle + amendments |
| **LOINC** | Universal test identifiers — the international standard for identifying lab tests | Downloadable release (CSV) | `loinc.org` | ~2 releases/year |
| **Per-lab catalogues** | What a given lab actually offers, with its internal codes | No standard — per-lab | Synevo, Bioclinica, MedLife, Regina Maria, local labs | Ad hoc |

**On LOINC licensing:** LOINC is free — permission is granted in perpetuity, without licence fees or royalties, to use, copy, or distribute the codes for any commercial or non-commercial purpose, subject to the LOINC Terms of Use. Comply with the terms (attribution, no misrepresentation); no negotiation needed.

**Why LOINC matters practically:** laboratories transmit results by HL7, but identify tests using their **internal, idiosyncratic code values** — a receiving system cannot understand results from multiple sources unless it maps each producer's codes to its own. That is precisely this subsystem's problem. LOINC is the common language that makes `lab_provider_test_map` finite instead of endless.

**Scope reality:** CNAS covers reimbursed tests (hundreds). Private labs offer thousands more (specialised panels, genetics). LOINC has ~100k codes internationally. **There is no list of "all tests used in all Romanian centres"** — see §9.

---

## 4. Data model

```sql
-- ══════════════ TIER 1 — public reference ══════════════

CREATE TABLE tier1.lab_test_catalogue (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cnas_code       text,                 -- reimbursement code, NULL if not reimbursed
  loinc_code      text,                 -- interoperability, NULL until mapped
  name_ro         text NOT NULL,        -- official Romanian name
  synonyms        text[],               -- search aid: "hemoleucograma", "HLG", "CBC"
  category        text,                 -- 'hematologie'|'biochimie'|'imunologie'|
                                        -- 'microbiologie'|'anatomie patologica'|'imagistica'
  specimen_type   text,                 -- 'ser'|'sange integral'|'urina'|...
  usual_unit      text,                 -- INFORMATIVE ONLY — never normative
  cnas_tariff     numeric(10,2),        -- reimbursed tariff, versioned via snapshot
  source          text NOT NULL,        -- 'cnas'|'loinc'|'observed'|'manual'
  active          boolean NOT NULL DEFAULT true,
  first_seen_at   timestamptz NOT NULL DEFAULT now()
  -- ⚠️ NO ref_min / ref_max / normal_range. Ever. See §1.
);
CREATE UNIQUE INDEX ON tier1.lab_test_catalogue (cnas_code) WHERE cnas_code IS NOT NULL;
CREATE INDEX ON tier1.lab_test_catalogue USING gin (
  to_tsvector('simple', name_ro || ' ' || coalesce(array_to_string(synonyms,' '),''))
);

-- Plausibility bounds — NOT reference ranges. See §7.
CREATE TABLE tier1.lab_test_plausibility (
  test_id         uuid PRIMARY KEY REFERENCES tier1.lab_test_catalogue(id),
  unit            text NOT NULL,        -- bounds are unit-specific
  plausible_min   numeric,              -- "could a human have this value at all"
  plausible_max   numeric,              -- NOT "is this normal"
  rationale       text NOT NULL         -- why these bounds; forces deliberate entry
);

-- Per-lab adapter: the lab's internal code → our catalogue
CREATE TABLE tier1.lab_provider (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name            text NOT NULL,        -- 'Synevo' | 'Bioclinica' | local lab
  cui             text,
  adapter_key     text,                 -- which parser handles its bulletins
  active          boolean NOT NULL DEFAULT true
);

CREATE TABLE tier1.lab_provider_test_map (
  provider_id     uuid NOT NULL REFERENCES tier1.lab_provider(id),
  provider_code   text NOT NULL,        -- the lab's internal, idiosyncratic code
  provider_name   text,                 -- the lab's own label for it
  test_id         uuid REFERENCES tier1.lab_test_catalogue(id),  -- NULL = unmapped
  confidence      text NOT NULL DEFAULT 'manual',  -- 'exact'|'loinc'|'manual'|'unmapped'
  PRIMARY KEY (provider_id, provider_code)
);

-- ══════════════ TIER 2 — PHI ══════════════
-- A lab bulletin carries patient name + CNP. This is PHI from the first byte.

CREATE TABLE tier2.lab_report (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id      uuid NOT NULL,
  practice_id     uuid NOT NULL,
  provider_id     uuid REFERENCES tier1.lab_provider(id),
  collected_at    timestamptz,
  issued_at       timestamptz,
  raw_path        text NOT NULL,        -- the original bulletin (PDF) — always kept
  extraction_mode text NOT NULL,        -- 'adapter'|'llm_assisted'|'none' (§6)
  confirmed_by    uuid,                 -- physician who confirmed the values
  confirmed_at    timestamptz           -- NULL = not yet confirmed → not clinical data
);

CREATE TABLE tier2.lab_result (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id       uuid NOT NULL REFERENCES tier2.lab_report(id) ON DELETE CASCADE,
  test_id         uuid REFERENCES tier1.lab_test_catalogue(id),  -- NULL if unmapped
  raw_test_label  text NOT NULL,        -- what the bulletin actually called it
  value_num       numeric,
  value_text      text,                 -- qualitative: 'negativ', 'absent', 'trace'
  unit            text,

  -- ⬇⬇ THE LAB'S OWN INTERPRETATION — never ours, never back-filled ⬇⬇
  ref_min         numeric,              -- as printed on THIS bulletin
  ref_max         numeric,              -- as printed on THIS bulletin
  ref_text        text,                 -- qualitative ranges: 'negativ', '<0.5'
  flag_lab        text,                 -- H/L/N — as flagged BY THE LAB, if present
  method          text,                 -- if the bulletin states it

  confirmed       boolean NOT NULL DEFAULT false,  -- per-value 🔴 (§2.6)
  source_ref      text                  -- page/line in the bulletin, for traceability
);
CREATE INDEX ON tier2.lab_result (report_id);
```

**Note the asymmetry, and keep it:** `usual_unit` on the catalogue is informative (helps a form default); `unit` on the result is factual (what the lab reported). If they differ, the **result** is right.

---

## 5. Catalogue ingestion

### 5.1 CNAS nomenclator
Annexes to the Contract-cadru — PDF/XLSX, per contracting cycle plus amendments. Same pipeline discipline as the medicines brief: fetch → sha256 → schema fingerprint → parse → stage → diff → classify → apply or escalate. Tariffs are versioned by snapshot (a result billed last year must resolve last year's tariff).

Reuse the ingestion infrastructure from `claude-code-brief-medicines-db.md` §4 — do not build a second pipeline. Same `med_source_snapshot`-style tracking (generalise the table name if needed), same anomaly classification, same staleness alarm.

### 5.2 LOINC
Downloadable release, ~2/year. Ingest the subset relevant to Romanian practice (the Universal Lab Order Codes / common-orders value set is a sensible starting scope, not the full 100k). Map `lab_test_catalogue.loinc_code` where a confident match exists; leave NULL otherwise. **An uncertain LOINC mapping is worse than none** — it silently corrupts future interoperability.

### 5.3 Growth from reality (§2.7)
When a bulletin contains a test not in the catalogue, create a `source='observed'` entry and an unmapped `lab_provider_test_map` row → surfaces in an admin queue for mapping. The catalogue converges on what practices actually order, rather than attempting an impossible upfront enumeration.

---

## 6. Result ingestion — three tiers of confidence

The realistic input in Romania is a **PDF bulletin**. HL7/FHIR feeds exist only where a lab has agreed to an integration (§9). Handle all three cases, and be explicit about which was used (`extraction_mode`):

### 6.1 `adapter` — deterministic, per-lab (best)
A parser written for that lab's bulletin layout, exactly like the migration adapters (`ghid-migrare-date.md` §9.1): declarative mapping, versioned, per-vendor. Deterministic extraction of test label, value, unit, **and the lab's printed reference range and flag**.
- First lab of a given vendor builds the adapter; subsequent practices using the same lab reuse it.
- Layout drift → parse anomaly → fall back to §6.3, never guess.

### 6.2 `none` — attach only (always available fallback)
Store the PDF on the patient record as a legacy-style document, readable and searchable, with no extraction. **This is always a valid outcome.** A physician reading the actual bulletin is safer than a platform guessing at it.

### 6.3 `llm_assisted` — the Scribe pattern, with the same friction
For labs without an adapter, structured extraction may use the existing Scribe pipeline pattern, and **only** with all of its guarantees:

```
Bulletin PDF (Tier 2)
  → PHI redaction gate (name, CNP, address stripped)   ← mandatory, §2.5
  → LLM extracts the result table: label, value, unit,
    ref range AS PRINTED, lab flag AS PRINTED
  → 🔴 physician confirms EVERY value, per line        ← mandatory, §2.6
  → tier2.lab_result
```

Non-negotiable in this path:
- The LLM **transcribes what is printed**. It never supplies a missing range, never converts units, never judges normality. If the bulletin has no range, the field stays NULL.
- **Per-value confirmation**, not bulk. A transcription error on a lab value has the same consequence class as one on a dosage.
- The original PDF is always retained and one click away — the confirmation UI shows the source alongside the extracted value.
- Unconfirmed results are **not clinical data**: they don't appear in history, don't feed Ask Meddo, aren't sent to the patient.

---

## 7. Plausibility bounds ≠ reference ranges

The one legitimate place for catalogue-level numbers, kept structurally distinct so it can never drift into clinical meaning:

| | Plausibility bounds (`lab_test_plausibility`) | Reference range (`lab_result.ref_*`) |
|---|---|---|
| **Question** | "Could a human have this value at all?" | "Is this normal for this patient at this lab?" |
| **Purpose** | Catch transcription errors (4500 vs 450) | Clinical interpretation |
| **Source** | Deliberate, wide, engineering judgement + `rationale` | The performing laboratory |
| **Lives on** | Catalogue (Tier 1) | Result (Tier 2) |
| **Surfaced as** | "Unusual value — check the transcription" | The lab's own printed range |
| **Never** | Shown as clinical information; never coloured, never called "abnormal" | Invented, back-filled, or platform-derived |

Bounds must be wide enough that a genuinely extreme-but-real value passes. A plausibility check that rejects a true critical value is worse than no check.

---

## 8. Product surfaces

- **Result history** — value + unit + **the lab's range and flag**, with the issuing lab and date always visible. Different labs on the same chart → different ranges, shown as such. Never normalised into a single "platform range".
- **Patient notification** — "your results are available", directing to the physician. Availability notice only; interpretation strictly by the physician (`functional-spec-en.md` §10.2). Unchanged by this brief.
- **Ask Meddo** — may answer "does Ana Popescu have recent labs?" or "show me her last creatinine" from **confirmed** results. It reports what is recorded; it never interprets, never says "elevated", never trends-with-judgement.
- **Ordering** — physician picks tests from the catalogue (CNAS-coded where reimbursed); the referral and billing use the CNAS code and tariff resolved at order date.
- **Form builder** — a `lab_result` field type binds to the catalogue; the field type carries the per-value confirmation rule.

---

## 9. ⚠️ What does not exist — do not invent it

- **No national reference-range database.** Not published, not obtainable, and not meaningful — ranges are lab-specific by construction (§1). Do not build one, do not aggregate one from observed results, do not source one from a textbook or another country.
- **No exhaustive national test list.** CNAS covers reimbursed tests; private labs offer thousands more; no authority enumerates the union. The catalogue grows from CNAS + LOINC + observed reality (§5.3). "All tests used in all centres" is not an achievable target and must not be presented as one.
- **No standard lab integration.** Romanian labs transmit by HL7 with internal codes, and each integration is a per-lab negotiation, not an available API. A real product opportunity — and a separate project, not an extension of this catalogue. Design `lab_provider_test_map` so an HL7/FHIR feed can plug in later without reshaping the model.
- **No unit conversion.** Do not convert values between units. Store what was reported. Conversion introduces silent error and is interpretation.

---

## 10. The regulatory boundary (same as §9 of the medicines brief)

| Behaviour | Status |
|---|---|
| Display value + the lab's printed range + the lab's flag | ✅ Retrieval |
| Store, search, and show history of what labs reported | ✅ Retrieval |
| Notify that results are available | ✅ Already in spec |
| Compute an "abnormal" flag from platform-held ranges | ❌ Interpretation → regulated decision support |
| Colour by severity, rank importance, trend-with-alert, summarise clinically | ❌ Interpretation |
| Any LLM output that judges a result rather than transcribing it | ❌ Interpretation |

MDCG 2019-11: storage and retrieval do not constitute a medical purpose. Displaying what the laboratory concluded is retrieval. Concluding it ourselves is not.

---

## 11. Legal

- CNAS nomenclator and Contract-cadru annexes: public-sector data, reused under Directive (EU) 2019/1024 and Law 179/2022 — same basis as the medicines subsystem.
- LOINC: free for commercial use in perpetuity under the Regenstrief Terms of Use; comply with attribution.
- **Results are PHI (Tier 2)** — GDPR Art. 9, Law 95/2006 retention obligations, full audit trail. The bulletin PDF is PHI: object storage with the same controls as any Tier 2 artefact, never in a general-purpose bucket.
- Attribution: catalogue source + version, and the issuing laboratory on every result.

---

## 12. Build phases (stop at each gate)

### Phase A — Catalogue + CNAS ingestion
Schema (with the deliberate absence of catalogue-level ranges), CNAS nomenclator ingestion reusing the medicines pipeline, tariff versioning, search with synonyms.
**Gate:** an order resolves the CNAS tariff valid at order date; **assert no column for reference ranges exists on `lab_test_catalogue`**; searching "HLG" finds hemoleucograma.

### Phase B — LOINC mapping
Ingest the common-orders subset, map with confidence levels, leave uncertain matches NULL.
**Gate:** no low-confidence LOINC mapping is written; unmapped is a valid, visible state.

### Phase C — Results with lab-issued ranges
`tier2.lab_report` + `lab_result`, the `none` (attach-only) path, result history UI showing the lab's range and flag with issuing lab and date.
**Gate:** ranges render exactly as issued; two labs' results for the same test on one chart show their own distinct ranges; **assert no code path writes `ref_min`/`ref_max` from the catalogue**; tier isolation test — catalogue reads never touch `tier2`, result reads never run under `tier1_worker`.

### Phase D — Per-lab adapters
`lab_provider` + `lab_provider_test_map`, first deterministic adapter for one real lab, declarative and versioned, layout-drift detection.
**Gate:** the adapter extracts values, units, ranges and flags byte-faithfully from a real bulletin; drift falls back to attach-only, never to guessing.

### Phase E — LLM-assisted extraction (Scribe pattern)
Redaction gate → extraction → per-value 🔴 confirmation, source PDF shown beside each value, unconfirmed results excluded from all clinical surfaces.
**Gate:** no PHI reaches the model unredacted; every value requires individual confirmation (no bulk); a missing range stays NULL (assert the model cannot supply one); unconfirmed results are invisible to history, Ask Meddo, and patient notifications.

### Phase F — Plausibility bounds
`lab_test_plausibility` for the common tests, transcription-check on entry with correct wording.
**Gate:** bounds never render as clinical information; the message says "check the transcription", never "abnormal"; a genuinely extreme real value passes.

---

## 13. Tests (acceptance criteria, not optional)

- **No catalogue ranges:** assert `lab_test_catalogue` has no reference-range column and no code path derives one
- **Ranges are the lab's:** a result renders the range from its own bulletin; two labs, same test → two ranges, both preserved
- **No back-fill:** a bulletin without a printed range yields NULL — assert nothing populates it from catalogue, another lab, or a model
- **No computed flag:** assert no code path derives H/L/N; only `flag_lab` from the report is displayed
- **No unit conversion:** assert values are stored and shown in the reported unit
- **Tier isolation:** catalogue paths cannot read `tier2`; result paths never run under `tier1_worker`; the bulletin PDF lives under Tier 2 controls
- **Redaction:** assert no bulletin content reaches an external model without passing the gate
- **Per-value confirmation:** assert no bulk-confirm exists for lab values; unconfirmed results are absent from history, Ask Meddo, and patient notifications
- **Plausibility ≠ reference:** assert plausibility bounds never render in a clinical context and never produce the word "abnormal"
- **Tariff point-in-time:** an order dated in a past cycle resolves that cycle's tariff
- **LOINC confidence:** assert uncertain mappings are stored as NULL, never guessed
