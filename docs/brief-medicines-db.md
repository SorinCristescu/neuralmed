# Claude Code brief — Romanian medicines database

> Feature brief: ingest, version, and continuously monitor the Romanian medicines reference data (ANMDMR Nomenclator + CANAMED prices + CNAS reimbursement lists) so the platform can validate prescriptions and compute CNAS billing correctly at any point in time.
>
> Read `VISION.md`, `functional-spec-en.md` (§4 prescription safety, §6 billing), `process-flows-en.md` (§6 HITL matrix) and `reports-and-notifications-en.md` (admin notification "CNAS/SIUI nomenclature update") before starting. This brief adds a **Tier 1 reference-data subsystem** — it contains **no PHI** and must never be conflated with `tier2`.

---

## 0. Mandate

Build a self-maintaining medicines reference database with:
1. **Ingestion** from three public sources (no official API — downloadable files only)
2. **Point-in-time versioning** — a prescription issued in March must resolve to March's price and reimbursement status, not today's
3. **Automated change monitoring** — detect upstream changes without manual checking, apply routine changes automatically, escalate anomalies to a human

**Non-goal:** drug–drug interaction checking. That data does **not** exist in any of these sources (see §10). Do not fake it, do not infer it. What *is* in scope is **verbatim retrieval of the official RCP interaction text for a single medicine** (§9) — retrieval, never evaluation. The distinction is regulatory, not stylistic: see §9.1.

---

## 1. The sources

| Source | What it provides | Format | URL | Cadence |
|---|---|---|---|---|
| **ANMDMR Nomenclator** | Medicine identity: commercial name, DCI (active substance), pharmaceutical form, concentration, ATC code, CIM code, MAH, authorisation status | XLSX download | `nomenclator.anm.ro/medicamente` (site `anm.ro` exposes "descarcă nomenclatorul în format xlsx") | Continuous / irregular |
| **CANAMED** (Ministry of Health) | Maximum prices (producer / wholesale / retail), price validity | XLSX | `preturi.ms.ro/download.php` | Periodic; **goes offline during correction windows** |
| **CNAS sublists** | Reimbursement status per sublist (A, B, C1, C2, C3, D, E1, E2), reference price, copay | XLSX/PDF linked from a listing page | `cnas.ro/medicamente/` | **Monthly** (C2 changes almost every month) |
| **ANMDMR RCP** (§9) | Official product information per medicine, incl. §4.5 interaction text — **for verbatim retrieval only** | PDF, linked per medicine from the nomenclator | `anm.ro/_/_RCP/RCP_{cim}_{date}.pdf` — **discover the link, never construct it** | Refreshed every few days |

**Join key across all three: the CIM code.** It is the canonical identifier — do not join on commercial name.

**Reality checks to design around:**
- No API, no webhooks, no changelog. Everything is polling.
- `preturi.ms.ro` publishes a notice and goes "in construction" during price-correction procedures. Source unavailable is a **normal state**, not an error — until it lasts too long (§5.4).
- CNAS publishes ordinances as dated links on a listing page; the pipeline must discover new links, not fetch a fixed URL.
- File formats drift (renamed columns, extra header rows). This is the **#1 silent-corruption risk** — see §4.2.

---

## 2. Invariants (violating any is a defect)

1. **All medicines data lives in `tier1`.** It is public reference data, not PHI. It must never be written to `tier2` or handled by `tier2_worker`.
2. **Point-in-time correctness.** Prices and reimbursement are versioned (SCD2). Resolving a prescription from date D returns the values valid at D. Never "current value" for a historical record.
3. **Never partially apply a sync.** A run either fully commits or fully rolls back. A half-applied price list is worse than a stale one.
4. **Schema drift fails loud, never silent.** If upstream column headers change, the parser aborts and escalates — it must never guess a mapping.
5. **Idempotent.** Re-ingesting an identical file produces zero changes and zero new versions.
6. **Stale is visible.** The UI shows source + last successful sync date wherever medicines data is used (same principle as ICD-10 attribution). A silently stale database is a billing-rejection generator.
7. **The nomenclature validates existence, not clinical appropriateness.** See §10.
8. **Specialty ranks, never filters.** Medicine search always returns the full nomenclator. Specialty/formulary affects ordering and default shortlists only. A restrictive filter based on specialty is a clinical assertion the platform must never make — see §7.3–7.4.
9. **Supplements are a distinct entity type, not a flag.** Separate table, separate source, separate visual treatment. They must never appear in the prescription field or in medicine autocomplete — see §8.
10. **No specialty mapping is presented as authoritative.** Any ATC-derived specialty association is a ranking heuristic, labelled as a suggestion, overridable by the practice. It is never displayed as fact ("this medicine is for cardiology").
11. **RCP text is displayed verbatim, never interpreted.** Section extraction is deterministic text slicing. No summarisation, no paraphrase, no LLM in the path, no severity ranking, no highlighting of "relevant" parts. If the slice fails, link the full official PDF — never guess.
12. **No cross-referencing between medicines.** The RCP lookup is physician-initiated retrieval for **one** medicine. Automatically matching a medicine's interaction text against the patient's medication list is interaction checking — it crosses into regulated decision-support (§10) and is out of scope. Enforce structurally, not by convention.

---

## 3. Data model (`tier1`)

```sql
-- ── Source tracking ────────────────────────────────────────────
CREATE TABLE tier1.med_source_snapshot (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source        text NOT NULL,          -- 'anmdmr' | 'canamed' | 'cnas'
  source_url    text NOT NULL,
  fetched_at    timestamptz NOT NULL DEFAULT now(),
  sha256        text NOT NULL,          -- content hash → change detection
  bytes         int,
  schema_finger text,                   -- hash of normalised column headers
  status        text NOT NULL,          -- 'fetched'|'parsed'|'applied'|'failed'|'unchanged'
  raw_path      text,                   -- object storage ref to the original file
  UNIQUE (source, sha256)               -- same content never processed twice
);

-- Raw rows, untyped, exactly as parsed — trace back to source
CREATE TABLE tier1.med_staging_raw (
  snapshot_id   uuid REFERENCES tier1.med_source_snapshot(id) ON DELETE CASCADE,
  source_row    int,
  raw           jsonb NOT NULL
);

-- ── Canonical identity (current state) ─────────────────────────
CREATE TABLE tier1.medicines (
  cim_code        text PRIMARY KEY,
  commercial_name text NOT NULL,
  dci             text,                 -- active substance
  atc_code        text,
  pharm_form      text,
  concentration   text,
  package         text,
  mah             text,                 -- marketing authorisation holder
  app_number      text,
  app_status      text,                 -- authorised / suspended / withdrawn
  first_seen_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at    timestamptz NOT NULL DEFAULT now(),
  active          boolean NOT NULL DEFAULT true   -- false when it leaves the nomenclator
);
CREATE INDEX ON tier1.medicines USING gin (to_tsvector('simple', commercial_name || ' ' || coalesce(dci,'')));

-- ── Versioned price (SCD2) ─────────────────────────────────────
CREATE TABLE tier1.medicine_prices (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cim_code        text NOT NULL REFERENCES tier1.medicines(cim_code),
  price_producer  numeric(12,4),
  price_wholesale numeric(12,4),
  price_retail    numeric(12,4),
  valid_from      date NOT NULL,
  valid_to        date,                 -- NULL = current
  snapshot_id     uuid REFERENCES tier1.med_source_snapshot(id)
);
CREATE UNIQUE INDEX ON tier1.medicine_prices (cim_code, valid_from);
CREATE INDEX ON tier1.medicine_prices (cim_code) WHERE valid_to IS NULL;

-- ── Versioned reimbursement (SCD2) ─────────────────────────────
CREATE TABLE tier1.medicine_reimbursement (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cim_code        text NOT NULL REFERENCES tier1.medicines(cim_code),
  sublist         text NOT NULL,        -- 'A'|'B'|'C1'|'C2'|'C3'|'D'|'E1'|'E2'
  reference_price numeric(12,4),
  copay_percent   numeric(5,2),
  valid_from      date NOT NULL,
  valid_to        date,
  snapshot_id     uuid REFERENCES tier1.med_source_snapshot(id)
);
CREATE UNIQUE INDEX ON tier1.medicine_reimbursement (cim_code, sublist, valid_from);

-- ── Specialty ranking heuristic (SUGGESTION ONLY — never a filter) ──
-- Seeded from ATC level 1/2. Many-to-many by design: one medicine serves
-- several specialties, one specialty spans many ATC groups.
CREATE TABLE tier1.medicine_specialty_hint (
  cim_code      text NOT NULL REFERENCES tier1.medicines(cim_code),
  specialty     text NOT NULL,          -- 'cardiologie' | 'nefrologie' | ...
  weight        numeric(4,3) NOT NULL DEFAULT 0.5,  -- ranking weight, not truth
  derived_from  text NOT NULL,          -- 'atc_heuristic' | 'usage' | 'manual'
  PRIMARY KEY (cim_code, specialty)
);

-- ── Per-practice formulary (the practice owns its own shortlist) ────
CREATE TABLE tier1.practice_formulary (
  practice_id     uuid NOT NULL,        -- Clerk org id
  cim_code        text NOT NULL REFERENCES tier1.medicines(cim_code),
  physician_id    uuid,                 -- NULL = practice-wide; set = personal list
  pinned          boolean NOT NULL DEFAULT false,   -- explicit curation
  use_count       int NOT NULL DEFAULT 0,           -- learned from prescribing
  last_used_at    timestamptz,
  PRIMARY KEY (practice_id, cim_code, physician_id)
);
CREATE INDEX ON tier1.practice_formulary (practice_id, physician_id, use_count DESC);

-- ── Food supplements — SEPARATE ENTITY, not medicines ───────────────
-- Not regulated by ANMDMR. No CIM code, no DCI, no price, no reimbursement.
-- Fragmented registries (CRSP regional centres, SNPMAPS/IBA, INSP).
-- Deliberately NOT joined to tier1.medicines. Never prescribable.
CREATE TABLE tier1.supplements (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notif_number      text,               -- certificate of notification number
  notif_series      text,
  product_name      text NOT NULL,
  holder            text,               -- notification holder
  authority         text NOT NULL,      -- 'crsp_cluj'|'crsp_iasi'|'crsp_timisoara'
                                        -- |'crsp_galati'|'crsp_craiova'|'snpmaps_iba'|'insp'
  ordinance         text,               -- '244' | '1228' | '1946' | 'legea_56_2021'
  notif_year        int,
  source_snapshot_id uuid REFERENCES tier1.med_source_snapshot(id),
  active            boolean NOT NULL DEFAULT true,
  data_quality      text NOT NULL DEFAULT 'low'   -- honest marker: fragmented source
);
CREATE INDEX ON tier1.supplements USING gin (to_tsvector('simple', product_name));

-- ── RCP (Summary of Product Characteristics) documents ─────────────
-- Official, public, Romanian-language. Published by ANMDMR as PDFs linked
-- from the nomenclator, refreshed every few days.
-- Stored for VERBATIM RETRIEVAL ONLY. Never interpreted. See §9.
CREATE TABLE tier1.medicine_rcp (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cim_code        text NOT NULL REFERENCES tier1.medicines(cim_code),
  rcp_url         text NOT NULL,        -- official ANMDMR PDF URL
  rcp_version     date NOT NULL,        -- version date from the URL/nomenclator
  sha256          text NOT NULL,
  raw_path        text NOT NULL,        -- object storage: the original PDF
  full_text       text,                 -- deterministic extraction, whole doc
  section_4_5     text,                 -- verbatim slice: "Interacțiuni cu alte
                                        -- medicamente și alte forme de interacțiune"
  slice_ok        boolean NOT NULL DEFAULT false,  -- false → link full PDF only
  fetched_at      timestamptz NOT NULL DEFAULT now(),
  superseded_at   timestamptz,          -- NULL = current version
  UNIQUE (cim_code, sha256)
);
CREATE INDEX ON tier1.medicine_rcp (cim_code) WHERE superseded_at IS NULL;

-- ── Sync audit + anomalies ─────────────────────────────────────
CREATE TABLE tier1.med_sync_run (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source        text NOT NULL,
  started_at    timestamptz NOT NULL DEFAULT now(),
  finished_at   timestamptz,
  outcome       text,                   -- 'unchanged'|'applied'|'escalated'|'failed'|'source_unavailable'
  rows_in       int,
  rows_added    int,
  rows_changed  int,
  rows_removed  int,
  error         text
);

CREATE TABLE tier1.med_sync_anomaly (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id        uuid REFERENCES tier1.med_sync_run(id),
  kind          text NOT NULL,          -- see §4.3
  payload       jsonb NOT NULL,
  resolved      boolean NOT NULL DEFAULT false,
  resolution    jsonb,                  -- the human decision, auditable
  resolved_by   text,
  resolved_at   timestamptz
);
```

**Point-in-time resolution** — the query prescriptions and invoices must use:

```sql
-- price + reimbursement as of a given date
SELECT m.commercial_name, p.price_retail, r.sublist, r.reference_price, r.copay_percent
FROM tier1.medicines m
LEFT JOIN tier1.medicine_prices p
  ON p.cim_code = m.cim_code
 AND $2::date >= p.valid_from AND ($2::date < p.valid_to OR p.valid_to IS NULL)
LEFT JOIN tier1.medicine_reimbursement r
  ON r.cim_code = m.cim_code
 AND $2::date >= r.valid_from AND ($2::date < r.valid_to OR r.valid_to IS NULL)
WHERE m.cim_code = $1;
```

Prescriptions store `cim_code` **and** the resolved values at issue time (denormalised snapshot), so a historical record is reproducible even if versioning logic changes later.

---

## 4. The ingestion pipeline

### 4.1 Flow (per source)

```
Inngest cron → fetch → sha256
  ├─ hash == last successful snapshot? → outcome='unchanged', log, exit  ⚪
  ├─ source unavailable?               → outcome='source_unavailable' (§5.4)
  └─ new content
       → schema fingerprint check (§4.2) ── drift? → FAIL LOUD, escalate 🟡
       → parse into med_staging_raw
       → normalise + validate
       → diff vs current state
       → classify changes (§4.3)
            ├─ all routine → apply in one transaction  ⚪
            └─ any anomaly → stage + escalate, DO NOT apply  🟡
```

### 4.2 Schema fingerprinting — the anti-silent-corruption guard

Before parsing, normalise the header row (trim, lowercase, strip diacritics, collapse whitespace), hash it, and compare to the expected fingerprint stored per source.

- **Match** → proceed with the known column mapping.
- **Mismatch** → **abort the run**, write anomaly `schema_drift` with the observed vs expected headers, notify admin. Never fall back to positional parsing or fuzzy matching.

Column mappings live in declarative per-source config (same philosophy as the migration adapters in `ghid-migrare-date.md` §9.1), not buried in code:

```yaml
# sources/anmdmr.yaml
source: anmdmr
schema_fingerprint: "sha256:..."   # updated deliberately, via PR, when upstream changes
columns:
  cim_code:        "cod cim"
  commercial_name: "denumire comerciala"
  dci:             "dci"
  pharm_form:      "forma farmaceutica"
  concentration:   "concentratia"
  atc_code:        "cod atc"
  mah:             "detinator app"
  app_status:      "status"
```

Upstream format change → a human updates the YAML + fingerprint in a reviewed commit. That's the correct amount of friction: rare, deliberate, auditable.

### 4.3 Change classification — HITL calibrated to risk

Mirrors `process-flows-en.md` §6: automate what's unambiguous, escalate what isn't.

| Change | Class | Action |
|---|---|---|
| New medicine appears | ⚪ routine | Auto-apply |
| Price change within ±X% (config, default 30%) | ⚪ routine | Auto-apply, close old version, open new |
| Reimbursement sublist/reference price update | ⚪ routine | Auto-apply |
| Medicine disappears from nomenclator, **never prescribed in-platform** | ⚪ routine | Mark `active=false` |
| Medicine disappears, **actively prescribed in last 12 months** | 🟡 escalate | Anomaly `withdrawn_active_medicine` — physicians may be prescribing something no longer authorised |
| `app_status` → suspended/withdrawn | 🟡 escalate | Anomaly `status_change` — safety-relevant |
| Price change beyond tolerance | 🟡 escalate | Anomaly `price_jump` — usually a parse error, occasionally real |
| >N% of all rows changed (config, default 25%) | 🟡 escalate | Anomaly `mass_change` — almost always a parsing/format problem |
| Row count drops >10% vs previous snapshot | 🟡 escalate | Anomaly `row_count_drop` — truncated download |
| Schema fingerprint mismatch | 🟡 escalate | Anomaly `schema_drift` — abort, no partial apply |
| Parse/validation failure on any row | 🟡 escalate | Anomaly `parse_error` — abort |

**Governing rule (unchanged from the platform's philosophy): uncertainty → escalation, never the reverse.** Routine reference-data churn applies itself; anything that smells wrong waits for a human.

### 4.4 Inngest jobs

| Job | Schedule | Notes |
|---|---|---|
| `sync-anmdmr-nomenclator` | Weekly | Identity changes are irregular; weekly is cheap |
| `sync-canamed-prices` | Weekly | Tolerates the correction-window outage (§5.4) |
| `sync-cnas-sublists` | **Weekly** | C2 changes ~monthly but publication dates are irregular — poll weekly, discover new ordinance links |
| `sync-rcp-documents` | Weekly, **after** `sync-anmdmr-nomenclator` | Fetches RCP PDFs for medicines whose link is new/changed. Rate-limited, spread across the window — ~31,500 medicines is a polite backfill, not a burst (§9.2) |
| `check-medicines-staleness` | Daily | Staleness alarm (§5.4) — independent of the sync jobs, so it still fires if they're broken |

All run async via Inngest, never inside an HTTP request. Retries with exponential backoff on transient network failures; a fetch failure is not an anomaly until the staleness threshold trips.

### 4.5 CNAS link discovery

`cnas.ro/medicamente/` lists dated ordinances (e.g. reference-price lists valid from the 1st of a month; C2 modifications mid-month). The job must:
1. Fetch the listing page, extract candidate links + their published dates
2. Skip links already ingested (match by URL + sha256)
3. Ingest new ones in publication order
4. Derive `valid_from` from the ordinance's stated validity date — **not** from the fetch date

If the listing page structure changes such that zero links are discovered where previously there were many → anomaly `discovery_empty`. Silence is a failure mode, not a success.

---

## 5. Monitoring & alerting — the automation answer

Since there are no upstream webhooks, "automatic" means **polling + hashing + loud failure**. Four layers:

### 5.1 Content hashing (change detection)
`sha256` of the downloaded file, compared against the last successful snapshot for that source. Unchanged → cheap no-op, logged. This is the whole change-detection mechanism, and it's reliable precisely because it doesn't depend on upstream telling us anything.

### 5.2 Diff reporting (what changed)
Every applied run writes counts (`rows_added/changed/removed`) to `med_sync_run` and produces a human-readable diff summary. Admin gets the **"Actualizare nomenclator CNAS/SIUI"** in-app notification already specified in `reports-and-notifications-en.md` §3.3 (Admin, in-app, Normal priority) — this feature slots into that existing notification, don't invent a new channel.

### 5.3 Anomaly escalation (what needs a human)
Unresolved anomalies surface in an admin queue with the observed payload and a resolve action (apply / reject / update mapping). High-priority kinds (`schema_drift`, `withdrawn_active_medicine`, `status_change`) also notify by email — consistent with the existing High-priority admin notification pattern.

### 5.4 Staleness alarm (the one that catches silent death)
A separate daily job, independent of the sync jobs so it still fires when they're broken:

| Source | Warn after | Alarm after |
|---|---|---|
| ANMDMR | 14 days without successful sync | 30 days |
| CANAMED | 30 days (correction windows are legitimately long) | 60 days |
| CNAS | 14 days | 35 days (a missed month = rejected billing) |

`source_unavailable` is expected for CANAMED during correction procedures — tolerate it, don't page anyone, but let the staleness clock keep ticking. Hard failures → Sentry. Staleness → admin notification.

**Design principle:** the pipeline failing loudly is fine; the pipeline failing quietly is the actual disaster. Every silent path (no changes, source down, zero links discovered) is explicitly logged so "nothing happened" is always distinguishable from "nothing ran".

---

## 6. Product surfaces this enables

- **Scribe prescription validation** (`functional-spec-en.md` §4): the extracted product+concentration is checked for *existence* in the nomenclator → flags transcription errors. Per-line physician confirmation is unchanged and mandatory.
- **ICD-10-style autocomplete for medicines**: physician picks from the nomenclator, never free text — same design as the diagnosis-code field. Searches both commercial name and DCI, grouped by substance (§7.1–7.2), ordered by the practice formulary (§7.4), never filtered by specialty (§7.3).
- **CNAS billing**: reference price + copay resolved *as of the visit date*.
- **RCP interaction lookup** (§9): the physician selects a medicine and reads the official §4.5 interaction text verbatim, attributed and linked. Retrieval only — the platform never cross-checks medicines against each other.
- **Form builder medication field type**: the safety-typed medication field binds to this table; the field type carries the per-line confirmation rule.

---

## 7. Search, DCI grouping, and the per-practice formulary

### 7.1 Search over both names

Both names live on the same nomenclator row: `commercial_name` and `dci` (active substance). Search must hit both in one query — the physician types "ramipril" and finds every brand, or types "Tritace" and finds the substance. The GIN index in §3 covers this.

### 7.2 DCI grouping in autocomplete

Raw results are noisy: the same substance appears dozens of times across packages. **Group at display time on `dci + concentration + pharm_form`; resolve to the exact `cim_code` at selection.** The physician sees one "Ramipril 5 mg comprimate" entry, expands only if the specific package matters. Never lose the CIM code — billing and versioning depend on it.

### 7.3 Specialty — not in the source, and not the platform's call

**There is no specialty mapping in ANMDMR, CANAMED, or the CNAS lists.** It does not exist as official data. The closest proxy is the ATC code (already ingested), whose first level is an anatomical group (C = cardiovascular, N = nervous system, J = anti-infectives…).

**ATC is not specialty, and the gap is not cosmetic:**
- One medicine, several specialties — beta-blockers (C07) are cardiology, but also neurology (migraine prophylaxis) and psychiatry.
- One specialty, many ATC groups — nephrology spans C (antihypertensives), B (anticoagulants, EPO), A (phosphate binders), H (vitamin D analogues). There is no "N for nephrology" group.

Therefore **any ATC→specialty mapping is editorial opinion, not data.** Which creates the real hazard:

> If the product states "this medicine is for cardiology," or filters a nephrologist's search to hide "cardiology" medicines, **the product is making a clinical assertion.** That is the line `VISION.md` says never to cross.

### 7.4 The design: practice-owned formulary, seeded not dictated

Do not build a canonical specialty mapping. Build a **per-practice formulary** — the same philosophy as the form builder: the platform offers a starting point, the practice owns the final configuration.

```
Search ALWAYS returns the full nomenclator.
Specialty affects ORDER and the default shortlist only.
Restrictive filtering: never.
```

- **Seed** `medicine_specialty_hint` from an ATC heuristic, `derived_from='atc_heuristic'`, surfaced as a *suggestion* — never as a statement of fact.
- **Learn** from real prescribing: each confirmed prescription increments `use_count` on the practice/physician formulary row. What the physician actually prescribes rises in their list.
- **Curate**: the practice can pin/unpin entries (`pinned`), overriding both heuristic and usage.
- **Scope**: practice-wide list plus an optional per-physician list — consistent with the platform's rule that a physician's context is their own.

This self-improves from behaviour, removes the need to maintain a contestable clinical mapping across ~40 specialties, and keeps every medicine reachable for every physician at all times.

---

## 8. Food supplements — a separate subsystem, deliberately

### 8.1 They are not in the nomenclator at all

ANMDMR does not regulate food supplements (nor cosmetics, controlled substances, or veterinary medicines). Supplements sit in **fragmented registries split across authorities by composition**:

| Authority | Scope | Source |
|---|---|---|
| CRSP Cluj, Iași, Timișoara | Vitamins/minerals, plant extracts, enzymes, live microorganisms | `ms.ro` notification lists |
| CRSP Galați, Craiova | Vitamins and/or minerals only | `ms.ro` notification lists |
| SNPMAPS / IBA București | Plant-based mixtures and extracts, bee products | `bioresurse.ro` — year-by-year lists, split by ordinance (244, 1228, 1946) |
| INSP | Products already notified in another EU/EEA state (mutual recognition) | `insp.gov.ro` |

**Practical reality:** no CIM code, no DCI, no price, no reimbursement, no unified format — essentially product name + notification holder + certificate number, published per year, per ordinance, per regional centre. Ingestion is feasible but the data is structurally poorer. Mark it honestly: `data_quality='low'`.

### 8.2 ⚠️ The safety constraint — why they must not look like medicines

If supplements share a table and an autocomplete with medicines, that is a **patient-safety defect**, not a UX wrinkle:

- The Scribe could extract a supplement into a prescription field.
- Supplements have no prescription status, no CNAS reimbursement, and different legal obligations.
- **St John's Wort has major documented interactions** — and this platform has **no interaction data at all** (§10). A supplement that *looks* like a medicine, inside a product that *appears* to check safety, is more dangerous than not having it.

**Rules — enforce structurally, in the spirit of safety-typed fields:**
1. Separate table (`tier1.supplements`), separate source, separate ingestion job. **No foreign key to `tier1.medicines`.**
2. **Never returned by medicine autocomplete.** Never selectable in the prescription field. Enforce at the field-type level, not by UI convention.
3. Surfaced only in a distinct field — e.g. "what else the patient takes" in the history — with unmistakable visual distinction from medicines.
4. Never priced, never billed, never reimbursed.

### 8.3 Recommendation: defer out of v1

Supplements block nothing, add a fragile multi-authority source, and introduce real safety risk while interaction data is absent. **Build the entity boundary now (so it can never be conflated later), ingest when there is a concrete need** — ideally once a licensed interaction database exists (§10).

---

## 9. RCP lookup — the interaction answer that stays legal

### 9.1 What this is, and precisely what it is not

Every authorised medicine has an official **RCP (Rezumatul Caracteristicilor Produsului** — the Romanian SmPC), published by ANMDMR in Romanian, refreshed every few days. **Section 4.5 is "Interacțiuni cu alte medicamente și alte forme de interacțiune"** — the authoritative, regulator-approved statement of that medicine's interactions.

This subsystem lets a physician select a medicine and read what the official RCP says about its interactions, **verbatim**, with a link to the source PDF.

| Behaviour | Status |
|---|---|
| Physician selects medicine X → display X's RCP §4.5 text verbatim | ✅ Retrieval — this subsystem |
| Search within the displayed text | ✅ Retrieval |
| Cross-check X against the patient's other medicines → alert | ❌ **Out of scope** — see §10 |
| Rank severity, highlight "dangerous" parts, summarise | ❌ **Out of scope** |

MDCG 2019-11 holds that storage and retrieval do not constitute a medical purpose (the technical action of storing/retrieving). Displaying an official document the physician asked for is retrieval; evaluating two medicines against each other and producing a warning is interpretation — regulated decision support (§10). **This subsystem stays firmly on the retrieval side, by design, and the boundary is an invariant (§2.11–2.12), not a preference.**

Precedent exists: Mediately already displays RCP information sourced from the ANMDM nomenclator, including offline.

### 9.2 Ingestion

RCP PDFs live at official ANMDMR URLs (pattern `anm.ro/_/_RCP/RCP_{cim}_{date}.pdf`), **linked from the nomenclator per medicine**. The date suffix means the URL is **not** derivable from the CIM alone — discover the link from the nomenclator record, never construct it by guessing.

```
Inngest cron (weekly, after the ANMDMR nomenclator sync)
  → for each medicine with a new/changed RCP link:
      fetch PDF → sha256
        ├─ unchanged → skip
        └─ new → store raw to object storage
                → deterministic text extraction
                → deterministic slice of §4.5 (§9.3)
                → insert new medicine_rcp row
                → mark the previous version superseded_at = now()
```

Volume note: ~31,500 authorised medicines. Fetch politely — rate-limit, spread across the window, respect the source. This is a background backfill, not a burst.

### 9.3 Section slicing — deterministic, never an LLM

The RCP is a **regulated document with fixed section numbering** (the RCP guideline mandates the structure). Extraction is therefore mechanical:

```
slice = text between heading "4.5" and heading "4.6"
```

- Match on the numbered heading pattern, tolerant of whitespace/line-break noise from PDF extraction.
- **If the slice fails or looks anomalous** (empty, absurdly long, no "4.6" boundary found) → `slice_ok = false`, store `full_text`, and the UI shows **only** a link to the official PDF. Never guess boundaries, never fall back to fuzzy matching, never ask a model to "find the interactions section".
- **No LLM anywhere in this path.** Not for extraction, not for cleanup, not for "making it readable". The moment a model rewrites regulated text, the output is no longer the official text — it's an interpretation, with all that implies.

Track `slice_ok = false` rates as a health metric: a sudden rise means the upstream PDF format changed (same failure mode as schema drift, §4.2) → anomaly `rcp_slice_degraded`.

### 9.4 Display rules

- **Verbatim.** The stored §4.5 text, unmodified. No summarisation, no truncation, no emphasis added, no severity colouring.
- **Attributed.** Source (ANMDMR), RCP version date, and a link to the official PDF, always visible — same attribution principle as ICD-10 and the medicines data (§2.6).
- **Honest about the boundary.** The UI must state plainly that this is the official product information for **one** medicine, and that the platform does **not** check interactions between medicines. Silence here is what creates the dangerous perception described in §8.2: a product that *appears* to check safety.
- **Physician-initiated only.** Never auto-surfaced during prescribing, because auto-surfacing in a prescribing context implies the system evaluated relevance — which it did not, and must not.

### 9.5 Legal

RCPs are public documents which the national and European authorities are obliged to publish in Romanian — they are the official information source for healthcare professionals. Reuse rests on the same open-data basis as the rest of this subsystem (§11). Attribution and a link to the official source are mandatory, not optional.

---

## 10. ⚠️ What these sources do NOT contain — do not fake it

**Drug–drug interactions are not present in ANMDMR, CANAMED, or the CNAS lists.** The v2 "interaction alert" feature (`functional-spec-en.md` §10.1 ⚠️ CDS) requires a separate commercial database (e.g. Stockley's, Lexicomp, First Databank) with its own licensing, cost, and contractual terms.

Do not implement interaction checking from these sources. Do not infer interactions from ATC codes. Do not let an LLM generate them. If a task asks for interaction checking, surface this gap instead of improvising — an invented interaction alert in a clinical product is a patient-safety defect, not a feature gap.

Likewise: the nomenclator states the **authorised** concentrations and forms. It does **not** encode whether a dose is clinically appropriate for a given patient. Validation is existence-checking only. Clinical appropriateness stays with the physician — that's the product's central line, not a limitation to work around.

---

## 11. Legal / attribution

Public-sector data reuse is permitted under Directive (EU) 2019/1024 and Law 179/2022 (an existing independent platform, lipsamedicament.ro, reuses ANMDMR and Ministry of Health data on exactly this basis). Requirements:
- Display the source and last-sync date wherever medicines data is surfaced.
- Keep the raw snapshots (object storage) as the provenance record.
- No PHI ever enters this subsystem — the sync jobs must not read `tier2`. The only exception is the **anonymous aggregate count** used by the `withdrawn_active_medicine` check ("is this CIM prescribed in the last 12 months?"), which must be a `COUNT(*)` executed under a dedicated read path that returns **no patient identifiers** — assert this in a test.

---

## 12. Build phases (stop at each gate)

### Phase A — Model + ANMDMR ingestion
Schema, source config, fetch + hash + schema fingerprint, parse, staging, apply. Point-in-time query helper.
**Gate:** ANMDMR ingested; re-running the identical file produces zero changes (idempotency test green); a mutated header aborts the run.

### Phase B — CANAMED + CNAS
Price and reimbursement ingestion, SCD2 versioning, CNAS link discovery with validity dates from the ordinance.
**Gate:** a prescription dated in a past month resolves that month's price and sublist, not today's.

### Phase C — Change classification + anomaly queue
Diff classification per §4.3, admin anomaly queue with resolve actions, transactional all-or-nothing apply.
**Gate:** a synthetic mass-change file escalates instead of applying; a routine price change auto-applies; a withdrawn-but-prescribed medicine escalates.

### Phase D — Monitoring
Inngest crons, staleness alarm, admin notification wiring, Sentry on hard failures, source-unavailable tolerance for CANAMED.
**Gate:** staleness alarm fires when a source is artificially aged past threshold; `source_unavailable` does not page but keeps the clock running.

### Phase E — Product surfaces
Medicines autocomplete component (searches commercial name + DCI, grouped per §7.2), scribe existence-validation hook, billing resolution, form-builder medication field binding.
**Gate:** medication autocomplete rejects free text; searching a brand finds the substance and vice versa; billing resolves at visit date; per-line confirmation still enforced.

### Phase F — RCP lookup (§9)
Discover RCP links from the nomenclator (never construct URLs), fetch + hash + store raw PDFs, deterministic text extraction, deterministic §4.5 slice with `slice_ok` fallback, versioning with `superseded_at`, verbatim display with attribution and the explicit "we do not check interactions" statement.
**Gate:** §4.5 renders byte-identical to the source PDF; a malformed PDF sets `slice_ok=false` and the UI shows only the official link; **assert no LLM call exists anywhere in the RCP path**; assert no code path cross-references two medicines' RCP text; RCP is physician-initiated only, never auto-surfaced during prescribing.

### Phase G — Formulary & specialty ranking
ATC-derived `medicine_specialty_hint` seed (labelled as suggestion), `practice_formulary` with pin/unpin, `use_count` incremented on confirmed prescriptions, ranking applied to autocomplete ordering.
**Gate:** search returns the full nomenclator regardless of specialty (assert no restrictive filter exists); a pinned medicine outranks a heuristic suggestion; prescribing a medicine raises it in that physician's subsequent ordering; no UI string asserts a medicine "is for" a specialty.

### Phase H — Supplements (deferred, boundary only)
**Build the entity boundary now; do not ingest in v1** (§8.3). Create `tier1.supplements` with no FK to medicines, and assert at the type level that supplements can never reach medicine autocomplete or the prescription field.
**Gate:** a test proves no code path can surface a supplement in the prescription field or medicine autocomplete. Ingestion jobs are not built.

---

## 13. Tests (acceptance criteria, not optional)

- **Idempotency:** identical file re-ingested → zero new versions, `outcome='unchanged'`
- **Schema drift:** renamed column → run aborts, anomaly `schema_drift`, nothing applied
- **Atomicity:** injected mid-apply failure → full rollback, no partial state
- **Point-in-time:** prescription dated D resolves the version valid at D, not the latest
- **Classification:** routine change auto-applies; each anomaly kind escalates and blocks apply
- **Tier isolation:** the sync path cannot read `tier2`; the `withdrawn_active_medicine` count returns no patient identifiers
- **Staleness:** artificially aged source triggers warn then alarm
- **Discovery:** CNAS listing page returning zero links → anomaly, not silent success
- **Dual-name search:** searching a commercial name returns the substance's other brands; searching a DCI returns all brands; grouping collapses package duplicates without losing `cim_code`
- **Specialty ranks, never filters:** for any specialty, search returns the full nomenclator — assert no query path applies a restrictive specialty predicate
- **No authoritative specialty claim:** assert no UI string renders a medicine as belonging to a specialty (hints are labelled suggestions only)
- **Formulary learning:** a confirmed prescription increments `use_count` and raises the medicine in that physician's subsequent ordering; a pinned entry outranks a heuristic hint
- **Supplements isolation:** assert `tier1.supplements` has no FK to `tier1.medicines`; assert no code path can return a supplement from medicine autocomplete or accept one in the prescription field
- **RCP verbatim:** the rendered §4.5 is byte-identical to the deterministic slice of the source PDF — no normalisation, no truncation
- **RCP slice failure:** a malformed/unsliceable PDF sets `slice_ok=false` and the UI offers only the official link, never a guessed excerpt
- **No LLM in the RCP path:** assert no model call exists in fetch → extract → slice → render
- **No cross-referencing:** assert no code path compares two medicines' RCP text, or matches RCP text against a patient's medication list
- **RCP versioning:** a new upstream PDF supersedes the old (`superseded_at` set), and the displayed version date matches the served text
- **No interactions:** assert there is no code path producing interaction warnings from these sources
