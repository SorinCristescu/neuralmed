# Claude Code brief — digital signatures for issued medical documents

> Feature brief: implement electronic signing of the documents a practice issues (prescriptions, referrals, medical letters, certificates), aligned with Romanian and EU law, **without blocking the v0 release**.
>
> Read `VISION.md`, `patient-record-implementation-en.md` (§8.4 document templates, §3.6 issued documents), `cnas-esanatatea-mea-analysis-en.md` (state platform integration) and `process-flows-en.md` (§6 HITL matrix) before starting.
>
> **Core discipline of this brief:** three different things are all called "digital signature" in the Romanian medical context. Conflating them is the most common architectural mistake in this domain, and it costs months. §1 separates them; everything else follows from that separation.

---

## 0. Mandate

1. Store and render the physician's **parafă** (professional stamp code) correctly on issued documents — this is data, not a signature.
2. Provide a **provider-agnostic signing abstraction** so the platform is never coupled to one qualified trust service provider (QTSP).
3. Apply a **qualified electronic signature (QES)** only where it is legally required — not everywhere, because it costs money and adds friction.
4. Support the **printed + handwritten signature** path as a first-class, permanently valid flow. This is the v0 path.
5. Leave the **data-model seams** in v0 so that adding signing in v1/v2 is an extension, not a retrofit over already-issued documents.

**Non-goal:** implementing cryptography. The platform never generates, holds, or manages private keys. All signing happens at the QTSP or on the signer's token.

---

## 1. Three distinct concepts — separate them, do not merge them

| # | Concept | What it is | Who holds it | Where it appears |
|---|---|---|---|---|
| **1** | **Parafă** (professional stamp code) | The physician's professional identifier. States **who performed the medical act** and who bears responsibility | The physician, by profession | Printed on issued documents beside the handwritten signature; stored as a data field |
| **2** | **Qualified certificate for system connection** | Authenticates the application's connection to the state systems (SIUI / SIPE / DES) | **May belong to the practice (by CUI), not necessarily to each physician** | Transport layer; never visible to the user |
| **3** | **Qualified electronic signature (QES)** | An eIDAS-level signature with the legal force of a handwritten signature | The individual signer (physician) | Embedded in the issued document (PDF/XML) |

**Why the distinction matters commercially:** treating everything as case 3 means buying a per-physician qualified certificate and paying per signature for documents that do not legally require it. Treating everything as case 2 means issuing documents with no legal signature value. Both are wrong, in opposite directions.

### 1.1 The legal frame
- **eIDAS** — Regulation (EU) 910/2014. Defines simple / advanced / qualified signature. A QES has the legal effect of a handwritten signature and is recognised across all Member States.
- **Law no. 214/2024** (Romania) — replaced the previous electronic signature law and aligned national rules with eIDAS. Defines the same three levels.
- **Law no. 9/2023** — public authorities must accept documents signed with qualified or advanced electronic signatures.
- **CNAS Order no. 974/2010** — since 1 April 2011, settlements with CNAS must be electronic, using an electronic signature with legal value; access to SIUI is permitted only with qualified certificates issued by an eIDAS-certified QTSP.
- **Order no. 674/252/2012** — approves the electronic prescription form; the prescription has a prescribing component (physician) and a dispensing component (pharmacist).

---

## 2. Document → signature requirement matrix

**Determine the requirement per document type. Do not apply QES uniformly.**

| Document | What is legally required today | Signature level in the platform |
|---|---|---|
| **Electronic prescription (SIPE)** | Registration in the CNAS system over an **authenticated connection** (qualified certificate, case 2) + a printed copy given to the patient bearing the physician's handwritten signature and parafă | `SYSTEM_CONNECTION` + printed |
| **Documents transmitted to the national EHR (DES)** | The transmitted electronic document **carries an electronic signature made with a qualified certificate**; the certificate holder bears responsibility for the transmission and guarantees conformity with the original | `QES` (or qualified seal — verify per specification) |
| **SIUI reporting / invoicing** | Electronic settlement with an electronic signature of legal value | `SYSTEM_CONNECTION` |
| **Referral / medical letter (PDF given to the patient)** | Printed + handwritten signature + parafă is valid. QES only if the practice wants a legally equivalent purely digital document | `NONE` (v0) → `QES` (optional, later) |
| **Sick leave certificate** | Statutory form with its own numbering and issuing rules | Per statutory requirement — **verify separately** |
| **Medical attestation** | Printed + handwritten + parafă | `NONE` |
| **Post-visit patient summary** | Informational; no signature requirement | `NONE` |
| **Internal clinical note** | **No QES required.** Needs attribution (who wrote it), tamper-evidence after confirmation, and an audit trail — all already provided by the per-field confirmation model | `NONE` — do not add QES here |

⚠️ **Mark every cell you could not verify against a primary source as `[UNVERIFIED]` and surface it in the deliverable.** Do not assume a requirement exists because it feels like it should.

---

## 3. Architecture

### 3.1 Cloud signing, not USB tokens

A qualified certificate can live either on a **physical USB token** (hardware device requiring connection to a computer and a PIN) or **in the cloud** (remote signing — the certificate is held on the provider's servers, signing is authorised by password plus a one-time code). **Both are legally equivalent** and accepted by all Romanian state platforms.

For this platform the choice is not a preference — it is a condition of existence:

| | USB token | Cloud (remote) |
|---|---|---|
| Works in a PWA | ❌ | ✅ |
| Works on mobile / tablet | ❌ | ✅ |
| Requires drivers + desktop app | ✅ | ❌ |
| Works from any device | ❌ | ✅ |
| Compatible with in-office kiosk flow | ❌ | ✅ |

USB tokens destroy the "works anywhere" promise. **Design for cloud signing as primary**; support token as a fallback only if a practice already owns one and the provider exposes a path.

### 3.2 The provider abstraction (mandatory)

The Romanian QTSPs listed in the EU Trusted List — **certSIGN, DigiSign, Trans Sped, AlfaSign (AlfaTrust), CertDigital** — are legally equivalent but differ in pricing, delivery and APIs. Practices will arrive with certificates already purchased from different providers.

```ts
type SignatureLevel = 'NONE' | 'AES' | 'QES' | 'SEAL';

interface SignatureProvider {
  readonly id: string;              // 'certsign' | 'digisign' | ...

  capabilities(): {
    levels: SignatureLevel[];
    formats: ('PAdES' | 'XAdES' | 'CAdES')[];
    batch: boolean;
    maxBatchSize?: number;
    sessionWindowSeconds?: number;  // how long one authorisation stays valid
  };

  // Authorisation (OTP / 2FA) — returns an opaque handle, never key material
  beginSession(credentialId: string): Promise<SessionHandle>;

  sign(input: {
    documents: DocumentToSign[];
    session: SessionHandle;
    level: SignatureLevel;
    format: 'PAdES' | 'XAdES' | 'CAdES';
  }): Promise<SignedDocument[]>;

  verify(signedBytes: Uint8Array): Promise<VerificationResult>;
}
```

Ship a `ManualSignatureProvider` in v0 that implements the interface with `level: 'NONE'` — it generates the PDF for printing and records that the document was issued for handwritten signature. The seam exists from day one; the implementations arrive later.

**Format note:** `PAdES` for PDFs given to patients, `XAdES` for XML transmitted to state systems. Confirm which the state specification requires before implementing case 2/3 flows.

---

## 4. Data model

```sql
-- ══════════ TIER 1 — credential registry (NO key material, ever) ══════════

CREATE TABLE tier1.signing_credential (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id         uuid NOT NULL,
  physician_id        uuid,                  -- NULL = practice-level credential
  purpose             text NOT NULL,         -- 'system_connection' | 'document_signing'
  provider            text NOT NULL,         -- 'certsign'|'digisign'|'transsped'
                                             -- |'alfasign'|'certdigital'
  credential_type     text NOT NULL,         -- 'cloud' | 'token' | 'manual'
  external_credential_id text,               -- the provider's identifier for this credential
  certificate_serial  text,
  certificate_subject text,
  issuer              text,
  valid_from          date,
  valid_to            date,
  registered_with_cnas boolean NOT NULL DEFAULT false,  -- for system_connection
  status              text NOT NULL DEFAULT 'active',   -- 'active'|'expiring'|'expired'
                                                        -- |'revoked'
  created_at          timestamptz NOT NULL DEFAULT now()
  -- ⚠️ NO private key, NO PIN, NO password, NO PKCS#12 blob. Ever. See §6.
);
CREATE INDEX ON tier1.signing_credential (practice_id, purpose)
  WHERE status = 'active';

-- ══════════ TIER 2 — signatures on issued documents (PHI-adjacent) ══════════

CREATE TABLE tier2.document_signature (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_kind       text NOT NULL,         -- 'prescription'|'referral'|'certificate'
                                             -- |'medical_letter'|'des_transmission'
  document_id         uuid NOT NULL,         -- FK resolved per kind
  patient_id          uuid NOT NULL,
  practice_id         uuid NOT NULL,
  signer_physician_id uuid NOT NULL,         -- who is legally responsible
  signer_parafa       text NOT NULL,         -- snapshot at signing time
  credential_id       uuid REFERENCES tier1.signing_credential(id),
  signature_level     text NOT NULL,         -- 'NONE'|'AES'|'QES'|'SEAL'
  signature_format    text,                  -- 'PAdES'|'XAdES'|'CAdES'|NULL
  unsigned_hash       text NOT NULL,         -- sha256 of the document as generated
  signed_hash         text,                  -- sha256 of the signed artefact
  signed_path         text,                  -- storage reference (Tier 2 controls)
  timestamp_authority text,
  signed_at           timestamptz,
  provider_reference  text,                  -- provider-side transaction id
  verification_status text,                  -- 'valid'|'invalid'|'unverified'|'expired'
  verified_at         timestamptz,
  UNIQUE (document_kind, document_id, signed_hash)
);

-- Attempts and failures — a failed signature must never leave a document "issued"
CREATE TABLE tier2.signing_attempt (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  signature_id        uuid REFERENCES tier2.document_signature(id),
  document_kind       text NOT NULL,
  document_id         uuid NOT NULL,
  physician_id        uuid NOT NULL,
  started_at          timestamptz NOT NULL DEFAULT now(),
  finished_at         timestamptz,
  outcome             text,                  -- 'signed'|'declined'|'auth_failed'
                                             -- |'provider_error'|'timeout'
  error_detail        text
);
```

**Add to the existing document tables** (`referral`, `medical_certificate`, `prescription`) a nullable `signature_id` and a `signature_required` boolean derived from the matrix in §2.

---

## 5. Signing flows

### 5.1 The generation → signature → issue chain

```
Document generated  ── ONLY from confirmed content (visit.confirmed_at IS NOT NULL)
        ↓
Preview shown to the physician (the exact artefact that will be signed)
        ↓
signature_required?
   ├─ NO  → mark issued, store PDF, deliver, record signature_level='NONE'
   └─ YES → beginSession() → physician authorises (OTP/2FA)
              → provider.sign()
              → on success: store signed artefact + signature record → mark issued
              → on failure: document stays DRAFT. Never "issued". Log the attempt.
```

**Hard rule:** a document whose `signature_required = true` and which has no valid signature record **cannot reach status `issued`**. Enforce in the state machine, not in the UI.

### 5.2 The manual path (v0, and permanently valid)
Generate the PDF with the physician's name, parafă and a signature area. The practice prints, the physician signs by hand and stamps. Record `signature_level = 'NONE'` and `credential_type = 'manual'` — the document is legally valid and the audit trail records who issued it and when.

**Do not treat this as a degraded path.** It is how Romanian practices work today and will remain valid after digital signing ships.

### 5.3 Immutability
A signed document is **never modified**. A correction produces a **new document, newly signed**, with a link to the superseded one. Amending a signed artefact invalidates the signature and destroys the evidentiary value.

### 5.4 Certificate lifecycle
- Warn at 45 and 15 days before expiry (provider notification patterns follow similar windows).
- An expired credential blocks new signatures but **must not invalidate past ones** — signature validity is evaluated at signing time, which is why the timestamp matters.
- Renewal must preserve the credential row and its history; store the new certificate details as a new version, not by overwriting.

---

## 6. Security invariants (test each)

1. **The platform never stores private key material.** No PKCS#12 blobs, no PINs, no signing passwords, no token exports. Assert this at the schema level and in code review — there must be no column and no code path capable of holding it.
2. **The platform never implements signature cryptography.** All signing is delegated to the QTSP or the token. No hand-rolled signing.
3. **A signature record is immutable once created.** No updates to `signed_hash`, `signed_at`, `signer_physician_id`. Corrections create new records.
4. **`signature_required = true` + no valid signature ⇒ document cannot be issued.** Enforced in the document state machine.
5. **The parafă is snapshotted at signing time** — a later change to the physician's profile must not alter historical documents.
6. **Signing is always physician-initiated.** No automatic signing, no background signing, no "sign all pending" without explicit per-session authorisation. The physician's sole control over the signature creation data is an eIDAS requirement, not a UX preference.
7. **Signing attempts are audited**, including failures — a failed signature is a clinical-workflow event, not just an error log line.
8. **Verification is available** for any signed artefact the platform holds, and its result is recorded rather than recomputed silently.

---

## 7. Friction and cost — design constraints, not afterthoughts

### 7.1 OTP friction
If each signature requires a one-time code and a physician issues 20 documents a day, the platform has created exactly the friction it promises to remove.

Mitigations to evaluate **with the provider, not by assumption**:
- Batch signing, where the provider's policy permits it
- A session validity window during which several signatures may be authorised

eIDAS requires the signatory to retain **sole control** of the signature creation data, which constrains how far batching can go. Ask the provider what their policy permits — do not design around an assumption.

### 7.2 Volume cost
Entry packages are small (order of magnitude: a one-year certificate with a couple of hundred signatures included, for tens of euros). A physician issuing 20 documents a day reaches thousands of signatures per year. If the platform applies QES broadly, this becomes a **real per-physician cost line that belongs in the financial model.**

This is the strongest practical argument for §2's discipline: apply QES only where legally required.

---

## 8. Version split

### v0 — seams only, nothing blocking
- Store and render **parafă** on all issued documents
- `signing_credential` and `document_signature` tables created, with `credential_type = 'manual'` supported
- `SignatureProvider` interface defined; `ManualSignatureProvider` implemented
- Documents generated as print-ready PDFs; the printed + handwritten flow works end to end
- Document state machine already understands `signature_required`, even though nothing sets it to true yet

**Gate:** a referral is generated only from a confirmed visit, carries the correct parafă, is delivered and audited; the schema can record a signature without any change to already-issued documents.

### v1 — system connection (alongside state integration)
- Practice-level qualified certificate for SIUI/SIPE connection (needed for reporting regardless)
- Credential registry, expiry monitoring, CNAS registration status tracking

**Gate:** the practice connects and reports through a registered qualified certificate; expiry warnings fire.

### v2 — cloud QES for documents that require it
- Integration with at least one QTSP's remote signing API
- The document → level matrix from §2 enforced
- Signature verification and display

**Gate:** a document requiring QES cannot be issued unsigned; a signed PDF verifies correctly in an independent reader (e.g. Adobe Acrobat shows a valid qualified signature).

### v3+ — optional
- Second provider implementation (proves the abstraction)
- Batch signing where policy permits
- RO-eID / EUDI wallet alignment as the national identity stack matures

---

## 9. Questions to put to the providers (do this before implementing)

These determine the design. Ask all of them, of at least two providers, and record the answers:

1. **Do you expose an API for third-party application integration** — ideally CSC (Cloud Signature Consortium) conformant — or only your own web platform plus a local virtual-token application? *(This is the decisive question: with an API the physician signs inside our flow; without one they must leave the application.)*
2. What authentication does the API use, and what is the onboarding process for a software vendor?
3. Does your policy permit **batch signing**? What is the maximum batch size, and what sole-control constraints apply?
4. Is there a **session window** in which several signatures can be authorised with one OTP?
5. **Volume pricing** above the entry package — cost per signer per year at 2,000 / 5,000 / 10,000 signatures?
6. Are **qualified timestamps** (RFC 3161) included, or priced separately?
7. Which **signature formats** do you support — PAdES, XAdES, CAdES?
8. Is there a **sandbox / test environment** for integration development?
9. Can the **same cloud certificate** serve both document signing and SIUI/SIPE connection authentication?
10. On **renewal or revocation**, does the credential identifier persist, or must our records be re-linked?

---

## 10. References

**Legal**
- eIDAS — Regulation (EU) 910/2014
- Law no. 214/2024 (Romania) — electronic signature, aligned to eIDAS
- Law no. 9/2023 — public authorities must accept qualified/advanced electronic signatures
- CNAS Order no. 974/2010 — electronic settlement with electronic signature (from 1 April 2011)
- Order no. 674/252/2012 — electronic prescription form
- HG 521/2023 + MS/CNAS Order no. 1857/441/2023 — framework contract and prescribing norms

**Providers (EU Trusted List)**
- certSIGN — https://www.certsign.ro
- DigiSign — https://www.digisign.ro
- Trans Sped — https://www.transsped.ro
- AlfaSign (AlfaTrust) — https://www.alfasign.ro
- CertDigital — https://www.certdigital.ro
- EU Trusted List — https://esignature.europa.eu/trusted-list

**CNAS technical**
- PIAS interfacing specifications — https://portal.cnas.ro/cnas/pias/specificatii
- GitHub mirror — https://github.com/portal-pias/specificatii
- certSIGN guidance on certificate use with CNAS — https://www.certsign.ro/ro/suport/utilizarea-certificatului-de-semnatura-electronica-la-cnas/
- DES physician FAQ — http://www.des-cnas.ro/wps/portal/cnas/FAQ/Intrebari-frecvente-medici
