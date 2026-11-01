# Digital signature and CNAS integration: implementation plan

> **Stare (2 noiembrie 2026):** livrat parțial — rămâne: P3–P7 (rețeta electronică în SIPE, raportarea lunară, PDF-uri semnate, semnarea la distanță); P2 rulează doar pe CNAS-ul de test.

Companion documents:

- **`docs/cnas-agent-protocol.md`**: the contract between the App, the hub and
  the clinic program.
- **`docs/cnas-pias-integration.md`**: CNAS's interface (SIUI/SIPE), with
  citations, and the open questions in §9.
- **`docs/brief-digital-signature-en.md`**: the original brief.

---

## 1. The goal in one paragraph

Romanian cabinets need two things that require a qualified certificate:

- talking to CNAS: checking insured status, validating referrals, sending
  e-prescriptions and monthly reports;
- signing documents.

CNAS requires **mutual TLS with the physician's qualified certificate** and
**CMS signatures**, so the private key must stay on the cabinet's computer, on
a USB token or vTOKEN. NeuralMed therefore has three parts:

- a **clinic program** (`services/cnas-agent`, Go) that is the only thing
  touching the key;
- a **hub** (`services/agent-hub`) that relays jobs;
- the **App**, which builds every CNAS request and shows the results.

The parafă is a code, not a signature. Every physician enters it once, and it
is frozen on every document they issue.

## 2. Architecture

```
Physician's browser ──▶ App (Next.js on Vercel) ──▶ Postgres (Supabase)
                           │   ▲                      tier1: devices, certificates, jobs
                           │   │ HMAC callbacks       tier2: signatures, CNAS calls (PHI, RLS)
                 dispatch  ▼   │
                        Hub (Fly, fra) ◀── WSS ── Clinic program (Go, on the cabinet PC)
                                                     │  token / vTOKEN (PKCS#11, Keychain, CNG)
                                                     ▼
                                          CNAS SIUI / SIPE (mTLS + Basic + OSCP_RESPONSE)
```

- **The program dials out.** It holds no inbound port. It authenticates with
  an Ed25519 device key, created when the computer is paired, and gets
  90-second session tokens.
- **The hub sees only ids.** A job carries `{ requestId }`. The program
  fetches the actual CNAS request from the App and posts the response back,
  both over its own TLS session (protocol §10). The hub carries no patient
  data.
- **The App builds every CNAS envelope.** The program is a dumb executor
  that checks every URL against an allowlist of CNAS hosts and ports.
- **Updates are signed.** The program updates itself only from releases
  signed with the Ed25519 release key; the public half is compiled in. The App
  verifies the same signature before offering a download.

## 3. What is done and live in production

| Phase | What | Commit(s) | Production |
|---|---|---|---|
| P0 | Parafă in Profil, frozen on documents; `document_signature` records (level NONE for handwritten); referrals archived on confirm; Setări → CNAS și semnătură | `b4d2d66` | migrations 0082, 0083 applied |
| P0+ | Banner for physicians without a parafă | `6480de5` | live |
| P1 | Clinic program, hub, pairing, certificate inventory, "Este al meu" (proof of possession), certificate expiry e-mails at 45/15 days and after expiry | `72c377f`, `3c7ffc9`, `ca14653` | migration 0084 applied; hub `neuralmed-agent-hub.fly.dev` running |
| P1 | Installers (macOS .pkg, Windows setup), tray app, signed self-update, release workflow | `95592c5`, `22eb451`, `5679be8`, `c77eeee` | release `agent-v0.3.0` published |
| P1 | "Calculator" wording; physicians add their own computers | `861f413`, `1c3761c` | live |
| P2 | CNAS insured status and incoming-referral check through the clinic program | `af67a58` | migration 0085 applied; **runs only against the fake CNAS so far** |

**Production configuration in place:**

- **Vercel (Production):** `AGENT_JWT_SECRET`, `AGENT_HUB_SECRET`,
  `AGENT_HUB_URL=https://neuralmed-agent-hub.fly.dev`.
- **Fly app `neuralmed-agent-hub`:** secrets `AGENT_JWT_SECRET`,
  `AGENT_HUB_SECRET`, `APP_URL=https://neuralmed-smoky.vercel.app`.
- **GitHub:** variable `AGENT_DEFAULT_APP`; secrets
  `AGENT_RELEASE_SIGNING_KEY`, `NEXT_PUBLIC_SUPABASE_URL`,
  `SUPABASE_SECRET_KEY`.
- **Local secret files** on the release machine, mode 0600, never committed:
  - `~/.config/neuralmed/agent-secrets.env` holds the two AGENT_* secrets;
  - `~/.config/neuralmed/agent-release-signing.key` holds the release
    signing seed.

  **Back these up.** Losing the release key means clinic computers can never
  update again without a manual reinstall.
- **Storage:** private bucket `agent-releases`, written only by the release
  workflow.

**Not proven yet:**

- a physical eToken or vTOKEN, end to end; the PKCS#11 code is proven against
  SoftHSM;
- anything on Windows at runtime; it builds and packages in CI, but has never
  run;
- real CNAS, which needs test access (§6).

---

## 4. The fake CNAS server

### 4.1 What it is

`services/cnas-mock/server.ts` is a small Node HTTPS server that behaves like
CNAS SIUI as far as `docs/cnas-pias-integration.md` describes it. It exists to
prove our side of the chain end to end: App → hub → clinic program → "CNAS" →
App. It needs no CNAS access. **It is a development tool only. It is never
deployed, and nothing in production can reach it (§4.4).**

### 4.2 How it behaves

| CNAS behaviour (spec §1–2) | Fake |
|---|---|
| mTLS: a client certificate is required | `requestCert: true`. A missing certificate gets 401; any certificate is accepted. |
| HTTP Basic, `CUI_CODCAS` : licence key | Checked against `CNAS_MOCK_USER` (default `12345678_CJ`) and `CNAS_MOCK_LICENCE` (default `TEST1-LICEN-CEKEY-0000`). |
| Session token: `GET /OCSP/validator?username=` returns the `OSCP_RESPONSE` header | Same. The token is random, kept in memory, and required on every SOAP POST. An unknown token gets 401. |
| SOAP 1.1, `SOAPAction: ""`, rpc/encoded, result XML as an escaped string | Same shape. Results are valid against the official XSDs (`src/lib/cnas/schemas/v3.7.32`). |
| `POST /svapntws/services/SiuiInsuredWS` → `getInsured` | CNP ending in an **even** digit (2, 4, 6, 8): **insured**, with category, state and CID. **Odd** digit: **not insured**. Ending in **0**: **SOAP Fault** (HTTP 500). |
| `POST /svapntws/services/SiuiValidateWS` → `getClinicReferral` / `getLabReferral` | Series **`CJCAS`**: found, echoing the CNP, parafă and number sent. Any other series: `errors/error` "Bilet de trimitere inexistent". |

**Its server certificate:** at startup it generates a throwaway CA and a
`localhost` / `127.0.0.1` certificate in a temp folder, and prints the CA path.
The clinic program trusts that CA only in a `devfile` build, via
`NM_AGENT_DEV_CA`.

**What it does not model**, because CNAS does not document these
(cnas-pias-integration §9):

- the token lifetime;
- the real error bodies for "not found" and "already used";
- the TLS versions CNAS accepts;
- the `-1` error text of `getInsured`;
- prescriptions (P3) and reports (P4).

### 4.3 Running the full chain locally

The P2 end-to-end run on 19 Oct 2026 used these steps.

**1. A local Postgres with all migrations.** CI uses one; locally, start any
Postgres 17 and apply `db/migrations/*.sql` in order as `postgres`. Then set:

```
DATABASE_URL_TIER1=postgresql://tier1_worker:…@127.0.0.1:55432/postgres
DATABASE_URL_TIER2=postgresql://tier2_worker:…@127.0.0.1:55432/postgres
DATABASE_URL_AUDIT=postgresql://audit_writer:…@127.0.0.1:55432/postgres
DATABASE_URL_ADMIN=postgresql://postgres:…@127.0.0.1:55432/postgres
```

**2. Shared environment** for the App, the hub and the driver:

```
AGENT_JWT_SECRET=<32+ chars>  AGENT_HUB_SECRET=<32+ chars>
APP_URL=http://127.0.0.1:3100  AGENT_HUB_URL=http://127.0.0.1:8082
CNAS_DEV_BASE_URL=https://127.0.0.1:8443      # the App sends CNAS calls to the fake
```

**3. Start the three servers:**

```
PORT=8443 node --import tsx services/cnas-mock/server.ts       # prints NM_AGENT_DEV_CA=…
PORT=8082 node --import tsx services/agent-hub/index.ts
npx next dev --webpack -p 3100      # --webpack: Turbopack rejects a symlinked node_modules
```

**4. Seed the database.**
- A practice with `cnas_contracted=true` and `cnas_details`
  `{cui:"12345678", casCode:"CJ", environment:"test", …}`.
- A physician member.
- A pairing code: insert `sha256(code)` into `tier1.agent_pairing_code`, or
  use the UI.

**5. Build and pair the program**, with a test certificate as a PKCS#12 file.
A self-signed RSA certificate works:

```
cd services/cnas-agent && go build -tags devfile -o /tmp/cnas-agent-dev ./cmd/cnas-agent
export NM_AGENT_CONFIG_DIR=/tmp/agentcfg NM_AGENT_DEV_P12=/path/test.p12 NM_AGENT_DEV_P12_PASSWORD=…
/tmp/cnas-agent-dev pair ABCD-EFGH --app http://127.0.0.1:3100
printf 'TEST1-LICEN-CEKEY-0000\n' | /tmp/cnas-agent-dev licence set
NM_AGENT_DEV_CA=<path printed by the mock> /tmp/cnas-agent-dev run -v
```

**6. Link the certificate to the physician.**
- Either use "Este al meu" in Profil, which needs the confirmation dialog;
- or insert a `tier1.signing_credential` row with the certificate's
  thumbprint, `device_id`, `proven_at` and status `active`.

**7. Add test patients** with valid CNPs: one whose last digit is even
(insured) and one odd (not insured).

**8. Trigger the checks.**
- From the patient page: the CNAS card, which needs a signed-in session.
- Or from a throwaway vitest file under `tests/isolation/` that calls
  `startInsuranceCheckForContext` / `startReferralCheckForContext` and polls
  `getSubmissionForContext`. Delete the file afterwards.

**9. Check the logs.**
- **The fake CNAS log** shows `GET /OCSP/validator HTTP/1.0` once, then
  `POST … HTTP/1.0 cert=<CN>` per call.
- **The program log** shows only request ids, host, status and duration.
- **Nowhere:** grep the program and hub logs for the CNP and the licence key;
  both must be absent.

### 4.4 Why the fake can never reach production

Two independent locks, either of which is enough:

1. **App: `CNAS_DEV_BASE_URL` is ignored in production.**
   - `src/lib/cnas/endpoints.ts → devBase()` returns null when
     `NODE_ENV === "production"`, which is every Vercel build, preview
     included.
   - It also accepts only `https://127.0.0.1` or `https://localhost`.
   - Unit-tested in `tests/unit/cnas-messages.test.ts` ("CNAS dev override").
2. **Program: release builds refuse anything but CNAS.**
   - The allowlist (`internal/allowlist`) accepts only `www.siui.ro`,
     `sipe.siui.ro`, `testsiui.siui.ro` and `testsipe.siui.ro`, on ports 443
     and 444.
   - Loopback hosts and the extra `NM_AGENT_DEV_CA` exist only in
     `-tags devfile` builds, which also carry the PKCS#12 file store. The
     release workflow never uses that tag.
   - A test (`allowlist/release_test.go`) proves a release build refuses
     `localhost`.

### 4.5 Switching to the real CNAS: test environment, then production

Nothing has to be bypassed or removed in code. The only switches are data:
which environment the cabinet is set to, and which certificate and licence key
the computer holds. Do it in this order.

**Step A: CNAS test access (you).** Buy the company's qualified certificate:
certSIGN on a SafeNet eToken, RSA. Send the access form
("cerere de access.pdf") to `sipe@casan.ro` with the certificate serial
number and issuer. CNAS registers the certificate in the **test** database on
one of its test providers, and replies with that provider's **CUI**, **CAS
code** and a **test licence key**.

**Step B: a cabinet pointed at the test environment.**
1. In Setări → CNAS și semnătură, enter the test provider's CUI and CAS code,
   and leave **Mediu CNAS = Test**. That is the default; it selects
   `testsiui.siui.ro` and `testsipe.siui.ro`.
2. Install program ≥ 0.3.0 on a Mac or PC, pair it, and plug in the token.
3. In Profil → Certificatul meu, choose "Este al meu" for the certificate.
4. In the program, choose "Cheie de activare CAS…" and enter the test licence
   key.
5. Make sure `CNAS_DEV_BASE_URL` is **not** set anywhere you test from. In
   production it is ignored anyway.

**Step C: first real calls.** Run "Verifică asigurarea" on test CNPs, if CNAS
provides them, then a referral lookup. **Record the raw response for each
case**: `tier2.cnas_submission.response_body` keeps it. Then settle the open
questions in `cnas-pias-integration.md` §9:

| # | Question | What to look at |
|---|---|---|
| 1 | Token lifetime; whether the test OCSP URL is `testsiui…/OCSP/validator` | Program log statuses; `tokenRefreshed` |
| 2 | Does CNAS challenge Basic first? | The program already sends Basic pre-emptively; a 401 loop means it challenges first |
| 3 | TLS versions | A handshake failure shows as `transport_tls`; try `"tlsMin": "1.0"` in the program's `config.json` |
| 8 | What `-1` and "not found" look like | Raw `response_body` |
| 14 | Test service paths | If 404, adjust `serviceUrl()` |

**Step D: adjust code to reality.** For each difference:
1. Save the real response, with the CNP replaced by a fake one, under
   `tests/fixtures/cnas/`.
2. Add a parser test, fix `src/lib/cnas/*`, and update the fake so local
   end-to-end runs match reality.
3. Record the answer in §9 of the spec document.

**Step E: production, per cabinet.**
1. The cabinet's county CAS registers each physician's certificate on the
   cabinet's CUI in **production** SIUI, and issues the production licence
   key with the "convenție de utilizare".
2. Set **Mediu CNAS = Producție** in Setări, with the real CUI and CAS code.
3. Enter the production licence key in the program on each computer.
4. Smoke test: "Verifică asigurarea" on a real patient, with consent, as part
   of care.

**Removing the fake later is optional.** It costs nothing in production. To
delete it, remove:

- `services/cnas-mock/`;
- the `devBase()` override in `src/lib/cnas/endpoints.ts`, and its test;
- `internal/allowlist/dev.go` and `internal/cnas/roots_dev.go`, along with
  their tests.

The `devfile` build tag still holds the PKCS#12 store for development; keep
it, or drop it too.

---

## 5. Remaining work, step by step

### P3: e-prescription to SIPE, signed by the physician

Spec: cnas-pias-integration.md §5. Highest-risk item: the CMS profile (§9 Q4).
The spec names SHA-1 with RSA, and some qualified-signature tokens refuse
SHA-1.

1. **Migration 0086 `tier2.cnas_prescription`.** One row per e-prescription,
   linked to `tier2.prescriptions` (which is immutable) by id. Columns: series,
   number, XML, CMS, status (`draft` → `validated` → `printed` →
   `cancelled`), SIPE `RefID`, errors. Same RLS as `cnas_submission`.
2. **Prescription series and numbers** (`SiuiWS.generatePrescriptionSeries`,
   called on the **SIUI** URL).
   - Fetch blocks per physician through `cnas_call`, then unzip and parse
     `ePrescriptionSeries.xml`.
   - Store them in `tier1.cnas_prescription_series`, with a lock to allocate
     numbers.
   - Open: the `categoryCode` values (§9 Q11).
3. **XML builder** for `PhysicianDrugPERequest.xsd` (namespace
   `http://www.cnas.ro/pel/1.0`), from the confirmed prescription.
   - Inputs: the frozen parafă (`physicianStencilNo`), the patient's CID from
     the last `getInsured`, the diagnosis and the drug codes.
   - Check against the XSD in tests.
   - Mind the traps in §5.3: `physicianValidated` 0 means yes; `AppKey`.
4. **Code lists:**
   - pull drugs and diagnoses with `SiuiWS.getCatalogues` (partner category
     MF / CLIN / STOM);
   - map NeuralMed's drug list to CNAS codes;
   - schedule a refresh in Inngest.
5. **Program: new job `cms_sign`.**
   - It shows a **confirmation dialog built locally from the XML**: patient
     initials, drug names and quantities.
   - It signs attached CMS (RFC 5652) with the physician's key, SHA-1 by
     default and SHA-256 configurable, and returns base64.
   - Same fetch/post pattern as `cnas_call`; no PHI over the hub.
   - Add a test on SoftHSM: CMS output verified with `openssl cms -verify`.
6. **Submission:** `processPrescribedPrescription(base64(CMS))` through
   `cnas_call`. Parse `PhysicianDrugPEResponse.xsd`: errors with `alertLevel`
   E/I/W, `RefID`, `isSigned`.
7. **Printing:** whether "print" means resubmitting with `isPrinted="true"`
   (§9 Q6) is still open. The printed copy gets the mention "generat și semnat
   electronic", no stamp area, and the DataMatrix (§5.7, §9 Q17).
8. **Cancelling:** `cancelPrescribedPrescription` is allowed after printing
   and before the pharmacy releases the drugs.
9. **UI:**
   - an "Trimite rețeta electronică" step after confirming a prescription,
     with series and number;
   - a status chip, with errors in Romanian;
   - "Anulează" when allowed.
10. **Fake CNAS:** add `EPrescriptionWS` (validate, return `RefID`, a canned
    error for a sentinel drug code) and `SiuiWS.generatePrescriptionSeries`.
11. **Gate on the CNAS test environment:**
    - testsipe accepts a signed prescription with `isSigned=true`;
    - an expired certificate, a wrong CUI or a missing parafă are blocked
      before sending;
    - killing the program mid-call produces no duplicate. Use an idempotency
      key per prescription, and reconcile with `getPrescribedPrescription`.

### P4: monthly reporting and electronic invoice

Spec: Aplicatii de Raportare; `sendReport` is XML → CMS → ZIP → base64.

1. **Migration 0087:** `tier2.cnas_report_batch` and `cnas_report_item`.
   Reuse `invoices.siui_status` and `siui_export_id`.
2. **Report XML** per contract type from the visits of the month, checked
   against the XSDs under `xsd/raportare`.
3. **Inngest:** prepare the batch at month end. **A person always clicks to
   sign and send**; never automatic.
4. **Program:** the `cms_sign` job (from P3), then zip and base64 on the
   server, then `sendReport` through `cnas_call`.
5. **E-invoice:** the `SiuiEInvoiceWS` method, the same way.
6. **Fake CNAS:** add `sendReport`.
7. **Gate:** a pilot month accepted on testsiui.

### P5: signed PDFs (PAdES) through the clinic program

1. The server prepares the PDF with a signature placeholder
   (`@signpdf/placeholder-plain`).
2. The program returns a detached CAdES signature plus a timestamp. This
   needs a TSA subscription.
3. The server embeds the signature and verifies it. `document_signature` gets
   level QES and format PAdES.
4. A setting per cabinet: "semnează scrisori și adeverințe". The policy
   already has `padesForPdfs` (`src/lib/signing/policy.ts`).
5. **Gate:** Acrobat and EU DSS both show a valid qualified signature.

### P6: remote signing (CSC) for tablets, PAdES only

Providers: Trans Sped first, then certSIGN. It cannot do CNAS mTLS (§9 Q7).
Gate: the same as P5.

### P7: optional

CEAS/CEI card reader (eCard.SDK, .NET helper) and `validateSickLeave`.

### Operational backlog (any time)

- **Code signing:**
  - an Apple Developer ID, about 99 $/year;
  - Windows signing: Azure Trusted Signing (about 10 $/month) or an OV/EV
    certificate;
  - add the secrets listed in `services/cnas-agent/packaging/README.md`.
- **Program:**
  - drop the PIN session when the screen locks (README TODO);
  - share cookies like the CNAS sample;
  - send intermediate certificates if CNAS needs them;
  - RSA-PSS through PKCS#11, if CNAS ever moves to TLS 1.3 only.
- **DPA:** add Fly (the hub) as a sub-processor.
- **CI:** fix the 29 isolation and e2e tests that were already failing before
  this work (scribe recording, allergies, WhatsApp booking), so CI goes green.

## 6. Human-only steps, in order

1. Buy the company's qualified certificate (certSIGN, on a token).
2. Send the CNAS access form to `sipe@casan.ro`. The form is
   `~/Downloads/CNAS - cerere de access mediu test.pdf`, and the email draft
   is in the session notes. Join the `cnas-siui`, `cnas-sipe` and `cnas-ceas`
   Google groups.
3. Test with a real eToken on macOS and on a Windows PC: install from Setări →
   Calculatoare, pair, "Este al meu".
4. Optional: buy the code-signing certificates and subscribe to a TSA, for P5.
5. Per cabinet, for production:
   - certificate registration at the county CAS;
   - the production licence key;
   - contract data in Setări.

## 7. How to release and deploy (reference)

- **App:** push to `main`, which deploys to Vercel. Apply each new migration
  to production **before** the push. Use
  `node --env-file-if-exists=../neuralmed/.env --env-file-if-exists=../neuralmed/.env.local --import tsx scripts/apply-migration.ts db/migrations/NNNN_x.sql`.
- **Program:** `git tag agent-vX.Y.Z && git push origin agent-vX.Y.Z`. The
  `agent-release` workflow builds, signs `latest.json` and uploads to
  `agent-releases`. Computers update themselves within 6 hours.
- **Hub:** from the repo root, run
  `fly deploy . --config services/agent-hub/fly.toml --dockerfile services/agent-hub/Dockerfile --remote-only`.
- **Work in the separate worktree** `../neuralmed-signing`, on branch
  `feat/signing-p0`. Other sessions share `../neuralmed`.
