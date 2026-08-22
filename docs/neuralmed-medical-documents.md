# NeuralMed — Medical Documents Module: Digital Parafa + Document Templates

**Scope:** Doctors issue Romanian medical documents as PDFs from NeuralMed — rețetă (non-compensată), scrisoare medicală, bilet de trimitere (privat), recomandare medicală, adeverință — stamped with the doctor's digital parafa and signature. Parafa managed in the doctor profile; templates are a **platform-level library available to all cabinets**, auto-branded per cabinet.

---

## 1. Legal model — get this right first

Three distinct layers, often confused. NeuralMed must implement them as separate concepts:

| Layer | What it is | Legal weight | NeuralMed implementation |
|---|---|---|---|
| **Parafa (visual)** | Round stamp: name, grade (medic primar/specialist/rezident), specialty, cod parafă | Customary/identification mark. An image alone proves nothing | Generated SVG from structured profile data, rendered on every PDF |
| **Semnătură olografă (visual)** | Drawn/scanned signature image | Visual only — a picture of a signature is not a signature | Optional image, rendered next to parafa |
| **Semnătură electronică calificată** | eIDAS-qualified signature (QES) via a Romanian QTSP (certSIGN, DigiSign, Trans Sped, AlfaSign) applied to the PDF (PAdES) | **Legally equivalent to handwritten signature** (eIDAS art. 25, Legea 214/2024) | Phase 2: remote-signing API integration, per-document OTP |

**Consequences:**
- **Phase 1 (visual parafa + integrity layer)** is sufficient for documents the patient prints or presents privately — matching current practice where clinics print and hand over. Add a **QR verification code + SHA-256 hash + document registry** so any recipient can verify authenticity online — this already exceeds the anti-forgery value of ink stamps.
- **Phase 2 (QES)** makes the PDF itself legally self-standing for fully digital circulation.
- **Out of scope (explicitly):** CNAS-decontated formulare cu regim special — bilet de trimitere decontat and rețetă compensată/electronică are issued through SIUI/PES with CNAS-allocated series; NeuralMed generates only the **private/paid** variants and can pre-fill data for the doctor's CNAS software. Concediu medical is likewise regulated — excluded. This keeps the module out of CNAS certification scope for MVP.
- **AI boundary (existing invariant):** AI may *draft* document content (e.g. scrisoare medicală narrative from consultation notes) but nothing is issued without the doctor reviewing and explicitly confirming. Diagnosis/treatment fields are always doctor-entered or doctor-confirmed. The issuing act is human, always.

---

## 2. Digital parafa — profile section

### 2.1 Data model (tier1 — professional data, not PHI, but forgery-sensitive)
```ts
interface DoctorSeal {
  doctorId: string;
  fullName: string;              // "Dr. Maria Ionescu"
  grade: 'medic primar' | 'medic specialist' | 'medic rezident' | 'medic';
  specialty: string;
  sealCode: string;              // cod parafă (Colegiul Medicilor)
  layout: 'round' | 'rect';      // round is the canonical RO parafa
  signatureImagePath?: string;   // private bucket, optional
  qesProvider?: 'certsign' | 'digisign' | 'transsped' | null;  // Phase 2
  qesCertificateRef?: string;    // provider-side cert id, never the key
  status: 'draft' | 'active' | 'suspended';
  verifiedByAdmin: boolean;      // cabinet admin attests seal data before activation
}
```

### 2.2 UX (profile → „Parafă și semnătură")
1. Doctor fills structured fields → live SVG preview of the canonical round parafa (name arc top, specialty arc bottom, grade + cod parafă center). Generated, not uploaded → uniform, crisp at print resolution, no photographed-stamp artifacts.
2. Optional: draw signature (canvas) or upload PNG (auto background-removal, stored in a **private** Supabase bucket, signed URLs only, never public).
3. Cabinet admin verification toggle (`verifiedByAdmin`) before the seal can be used — a second pair of eyes on cod parafă.
4. Every render of the seal onto a document → audit log row (who, which document, when, IP). Seal images are never downloadable as standalone files by other roles.

---

## 3. Template library (platform-level, all cabinets)

### 3.1 Templates shipped at platform level (tier1, versioned)
| Template | Key fields |
|---|---|
| **Scrisoare medicală** | patient ID data, diagnostic, istoric relevant, tratament efectuat/recomandat, recomandări, către (medic/instituție) |
| **Bilet de trimitere (privat)** | patient data, diagnostic prezumtiv / motivul trimiterii, servicii/investigații recomandate, către specialitatea |
| **Rețetă (non-compensată)** | patient data, Rp/ lines (denumire, formă, cantitate, D.S. posologie), valabilitate |
| **Recomandare medicală** | free-structured recommendations |
| **Adeverință medicală** | scop, constatare, mențiuni |

Each template = **JSON Schema** (fields, validation, required marks) + **layout component** (React-pdf/HTML) + print format (A5 for rețetă, A4 otherwise). Platform templates are read-only for cabinets; cabinets can **clone → customize** (extra fields, wording) as cabinet-scoped versions. Every issued document pins the exact `templateVersionId`.

### 3.2 Auto-branding per cabinet
Header injected from cabinet config: logo, denumire, CUI, adresă, telefon, email — zero per-cabinet template work. Footer: document series/number, QR verification code, issue timestamp, page x/y.

### 3.3 Document registry & integrity
```ts
interface IssuedDocument {         // tier2 — contains PHI (diagnostic!)
  id: string;                      // series per cabinet+type: e.g. "SM-0042/2026"
  cabinetId; doctorId; patientId; visitId?;
  templateVersionId: string;
  payload: EncryptedJSON;          // field values, encrypted at rest
  pdfPath: string;                 // private bucket, AES, signed URLs w/ short TTL
  sha256: string;                  // hash of final PDF
  qrToken: string;                 // random, maps to public verification endpoint
  signature: { visual: true; qes?: { provider, signedAt, certRef } };
  status: 'issued' | 'revoked';    // revocation with reason, never deletion
  auditTrail: AuditEvent[];
}
```
Public endpoint `GET /verify/{qrToken}` → shows ONLY: document type, series/number, issuing cabinet, doctor name, issue date, valid/revoked, hash — **zero patient data**. Recipient scans QR → confirms authenticity.

---

## 4. Issuing flow (HITL by construction)

```
Visit context (or standalone) → doctor picks template
 → form pre-filled: patient data from record, cabinet header, doctor seal
 → [optional] AI draft: scrisoare medicală narrative from consultation notes
     — draft banner „Generat de AI — necesită verificare", diff-highlighted,
       diagnostic/treatment fields NEVER auto-filled by AI unless copied
       verbatim from doctor-confirmed record fields
 → doctor edits → Preview (exact PDF render)
 → doctor confirms (explicit action = the issuing act; re-auth prompt if
   session > 15 min old)
 → render PDF → stamp parafa SVG + signature image → compute sha256 →
   allocate series/number (transactional, per cabinet+type counter) →
   [Phase 2] QES signing via provider API (OTP on doctor's phone) →
   store encrypted → registry row + audit
 → delivery: print dialog | patient portal (authenticated link) | email via
   Resend with portal link — NEVER the PDF as WhatsApp attachment and never
   raw attachments for sensitive specialties (per messaging spec §15.4);
   WhatsApp may carry only „Aveți un document nou disponibil" + portal link
```

Roles: only `doctor` role with an **active, verified seal** can issue; reception can prepare drafts (status `draft`), never issue. Revocation: doctor/admin marks revoked + reason → verification endpoint reflects it; a corrected document is a **new** series number referencing the revoked one.

## 5. Phase 2 — Qualified e-signature (QES)

- Integration pattern (all RO QTSPs offer it): **remote signing API** — doctor's qualified certificate held at the provider (HSM), NeuralMed sends the PDF hash, doctor authorizes via OTP/app, provider returns PAdES-B-LT signature embedded in the PDF. NeuralMed never touches keys.
- Provider adapter interface (`QesProvider`) with certSIGN Paperless webSIGN as first implementation; DigiSign/Trans Sped as alternates behind the same interface.
- Onboarding flow in profile: doctor either links an existing qualified certificate or is routed to the provider's remote video-identification enrollment; store only `certRef`.
- Long-term validation: request PAdES-LTV (embedded revocation info + timestamp) so documents verify years later.
- Cost model note: QTSPs charge per signature or per cert/year → make QES a per-cabinet paid add-on toggle; visual+registry mode remains the default.

## 6. Security checklist
- PDFs + payloads: tier2, encrypted at rest, private buckets, signed URLs TTL ≤ 5 min, access audit on every open.
- Seal/signature images: private bucket, rendered server-side only into PDFs — client never receives the raw signature PNG of another user.
- Series counters transactional (no gaps/duplicates under concurrency).
- Rate anomaly alert: > N documents/hour per doctor → dashboard flag.
- Retention: medical documents follow the cabinet's legal retention config; revoked ≠ deleted.
- All rendering server-side (no PHI to client-side PDF libs beyond the doctor's own authenticated session).

---

## 7. Claude Code prompts

### Prompt 10 — Doctor seal (parafa) in profile

```
Implement the digital parafa per spec §2 in the NeuralMed Next.js app.

- Migration: doctor_seals table per the DoctorSeal interface (tier1),
  audit_seal_usage table.
- Profile section „Parafă și semnătură": structured form (fullName, grade
  enum, specialty, sealCode, layout), live preview of a generated round
  Romanian parafa as SVG — name on the top arc, specialty on the bottom arc,
  grade + „Cod parafă: {code}" centered, 1.5pt border, pure vector, renders
  crisply at 300dpi print scale. Build the generator as a pure function
  `renderSealSVG(seal): string` in packages/documents-core with visual
  snapshot tests.
- Signature capture: canvas draw component + PNG upload with background
  removal (sharp, threshold alpha), stored in a PRIVATE Supabase bucket;
  serve only via server-side rendering into documents — no client download
  route for other users' signature assets.
- Admin verification flow: cabinet admin reviews and sets verifiedByAdmin;
  seal unusable (status draft) until verified. Status suspended blocks
  issuing immediately.
- Audit: every seal render into a document writes audit_seal_usage
  (doctorId, documentId, actorId, ip, ts).
- Tests: SVG generator snapshots for all grade values and long
  names/specialties (arc text fitting), verification gating, suspended
  blocking.
```

### Prompt 11 — Platform template library + document registry

```
Implement spec §3 in packages/documents-core + Next.js app.

- Tables: document_templates (platform-scoped, versioned, JSON Schema +
  layout ref), cabinet_template_overrides (clone-and-customize),
  issued_documents per the IssuedDocument interface (tier2, payload
  encrypted at rest with the existing tier2 encryption approach),
  document_series_counters (cabinetId+docType, transactional allocation —
  SELECT ... FOR UPDATE, gap-free, tested under concurrency).
- Seed the five platform templates from spec §3.1 with Romanian JSON
  Schemas (field labels/validation in Romanian, diacritics correct) and
  React-pdf layouts: A5 rețetă with Rp/ line items, A4 for the rest;
  header auto-branded from cabinet config (logo, denumire, CUI, adresă,
  contact); footer with series/number, issue date, QR, page numbers.
- PDF pipeline: renderDocument(templateVersionId, payload, cabinet, seal)
  → React-pdf render → stamp parafa SVG + signature image bottom-right →
  sha256 → store in private bucket.
- Public verification route GET /verify/[qrToken]: type, series, cabinet,
  doctor name, date, status (issued/revoked), truncated hash — assert in
  tests that NO patient field can appear in this response.
- Clone-and-customize UI for cabinets over platform templates (platform
  ones read-only); issued docs pin templateVersionId.
- Tests: schema validation errors in Romanian, series concurrency (spawn
  20 parallel allocations), Romanian diacritics in generated PDFs (extract
  text, assert ș/ț/ă/î present), header branding, verification endpoint.
```

### Prompt 12 — Issuing flow with HITL + delivery

```
Implement the issuing flow per spec §4.

- Entry points: from a visit (pre-filled patient + context) and standalone
  (patient picker). Role gating: only role=doctor with an active verified
  seal can issue; reception can create/edit status=draft only.
- Form UI generated from the template JSON Schema; patient/cabinet/seal
  fields prefilled read-only.
- AI drafting (scrisoare medicală + recomandare only): server action calls
  Claude via the existing PHI-redaction gateway with doctor-confirmed
  record fields; result inserted with a persistent „Generat de AI —
  necesită verificare" banner and highlighted until first human edit or
  explicit approve; diagnostic and treatment schema fields are excluded
  from AI generation — enforce in code (field allowlist), not prompt.
- Preview = the real PDF render (iframe). Confirm action: if the auth
  session is older than 15 min, require re-auth (Clerk) before issuing —
  the confirm click is the legal issuing act; log it distinctly in the
  audit trail.
- On confirm: allocate series → render/stamp/hash/store (Prompt 11
  pipeline) → registry row → audit → delivery options: print view, patient
  portal document list (authenticated, signed URL TTL 5 min, access
  audited), email via Resend with portal LINK (no attachment), WhatsApp
  notification template „document nou disponibil" + portal link only —
  never the PDF as attachment on WhatsApp (messaging spec §15.4).
- Revocation: doctor/admin action with mandatory reason; verification
  endpoint reflects revoked; „Corectează și reemite" creates a new
  document referencing the revoked id.
- Anomaly alert: Inngest hourly check, > configurable N docs/doctor/hour →
  dashboard flag.
- E2E tests: full issue happy path incl. audit assertions; reception
  cannot issue; AI-draft field allowlist; revoke + reissue chain; portal
  access audit; expired-session re-auth.
```

### Prompt 13 — Phase 2: Qualified e-signature (QES)

```
Implement spec §5.

- QesProvider interface in packages/documents-core:
  { enrollDoctor(), getCertStatus(), signHash(sha256, docId) → PAdES
  signature, embedLtv() } with a certSIGN Paperless webSIGN adapter first
  (remote signing: send hash, doctor authorizes via OTP, receive PAdES-B-LT
  to embed via pdf-lib/underlying signing lib). Mock adapter for tests.
- Profile onboarding: link existing qualified certificate or deep-link to
  provider remote-identification enrollment; store certRef only — assert
  no key material or certificate files are ever persisted.
- Issuing pipeline hook: after visual stamping + hash, if cabinet has QES
  add-on enabled AND doctor has an active certRef → QES signing step with
  OTP UX (pending state, 5 min timeout → document stays issued with
  visual-only signature + retry option; QES status shown on the document
  detail and verification endpoint).
- PAdES-LTV: embed revocation info + qualified timestamp so offline
  validation works long-term; verify output opens as signature-valid in
  standard PDF readers (integration test with the provider sandbox).
- Billing: per-cabinet add-on flag + per-signature usage metering row for
  the existing Stripe billing pipeline.
- Tests: adapter contract tests against mock + provider sandbox, timeout
  fallback, metering, verification endpoint QES status.
```

---

*Version 1.0 — 2026-08-21. Companion to `neuralmed-reception-flow.md` (messaging constraints referenced from §15.4 there).*
