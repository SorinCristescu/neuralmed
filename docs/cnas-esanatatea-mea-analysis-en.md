# CNAS "e-Sănătatea Mea" — impact analysis and integration plan

> Strategic and technical analysis of Romania's new national health platform (the "e-Sănătatea Mea" portal, part of the new PIAS) and its consequences for the NeuralMed architecture. Covers the existing integration mechanism, the impact on each platform module, a phased integration plan, and the full source list.
>
> **Research date:** 30 July 2026. The situation is moving fast — check the sources in §9 before any major decision.

---

## 1. Executive summary

**What happened:** the Romanian state has legislated a national platform that includes a **patient portal** (medical record, history, prescriptions, referrals) and a **national appointment portal**, both mandatory for providers contracted with CNAS (the National Health Insurance House).

**The three dates that matter:**

| Date | What happens |
|---|---|
| **23 July 2026** | Law no. 157/2026 becomes applicable |
| **1 September 2026** | The platform becomes available to patients (CNAS announcement, 30 July 2026) |
| **Oct–Dec 2026 (Q4)** | **Use of the appointment module becomes mandatory for all CNAS-contracted providers** |

**The single most important finding:** CNAS stated publicly that the platform is designed to work **alongside the software practices already use, without them having to change their applications or their way of working**. The state is not building a competitor to practice software — it is building a mandatory national layer on top of it.

**Strategic verdict:** the overlap is real on two components (patient portal, appointments) but **zero on the components that justify NeuralMed's price** (scribe, reception agent, chronic-patient recall, form builder, conversational assistant). The risk is not competition — it is **non-integration**: a practice forced to run two parallel calendars will abandon whichever product fails to sync.

---

## 2. Legal framework

### 2.1 Law no. 157/2026
- Published in the Official Gazette, **applicable from 23 July 2026**
- Establishes the development of the new **Health Insurance IT Platform (PIAS)**
- Obliges CNAS to develop and make available to insured persons, **in H2 2026**, the "e-Sănătatea Mea" portal
- Establishes the **mandatory use of the appointment portal by all medical service providers from Q4 2026**
- Provides for a **pilot project** before national rollout

### 2.2 Funding framework
- NRRP (PNRR) project: **"Resizing, standardisation and optimisation of the Health Insurance IT Platform (PIAS)"**
- Component 7 — Digital Transformation, Investment I3.1
- Financing contract no. 1357/1/I3.1 of 26.03.2024
- Implementation deadline: **30.06.2026** (extendable)
- Over 25,000 providers targeted for connection to the new platform

### 2.3 The broader interconnection obligation
CNAS statements from March 2026 clarify an important distinction:
- **The appointment platform** — only for providers within the social health insurance system (CNAS-contracted)
- **The electronic health record** — *all* providers authorised to practise medical services are legally obliged to interconnect and deliver data

### 2.4 The European horizon (EHDS)
Stated target: **from March 2029**, Romanian and EU citizens should be able to use the electronic prescription and the electronic health record across the European space. Consequence: interoperability requirements will grow, not shrink.

---

## 3. What "e-Sănătatea Mea" contains

### 3.1 Announced functionality
The portal has **12 modules**. Those confirmed publicly:

**For the patient (≈19 million accounts expected):**
- Consolidated medical record / medical history
- History of consultations, investigations, hospitalisations
- Electronic prescriptions and reimbursed prescriptions
- Referral letters
- Sick leave certificates
- Medical letters
- Investigation results available in the system
- Digital medical forms
- Insured status
- Services and amounts reimbursed on the patient's behalf
- Digital tools for health monitoring

**For the physician:**
- Access to the patient's medical history, **regardless of which medical unit the patient attends**

**The appointment portal:**
- Search for providers within the health insurance system
- Selection of specialty, service type, county/locality
- Real-time view of available slots
- Booking, pre-confirmation, confirmation
- Cancellation and rescheduling
- Available 24/7, including outside the practice's working hours

### 3.2 Authentication
- **RO-eID** (Romania's digital identity, via the mobile app), or
- Username and password account, or
- Through a provider in a contractual relationship with CNAS

### 3.3 The booking flow as demonstrated by CNAS
```
Enter the appointment platform → "book" → choose specialty →
service type (e.g. consultation) → desired period → a slot is displayed →
note the reason for the appointment (or leave blank) → pre-confirmation
(data check) → confirm
```

### 3.4 Phased provider onboarding
CNAS announced a **phased** entry, starting with medical analysis laboratories and imaging. The stated reason: they are not waiting for a perfect platform before launching.

---

## 4. The integration mechanism — what already exists

### 4.1 Public specifications
CNAS publishes interfacing specifications for software producers:

- **Official portal:** https://portal.cnas.ro/cnas/pias/specificatii
- **GitHub (with change history):** https://github.com/portal-pias/specificatii
- **Current version:** v3.7.32 — 07.04.2026

⚠️ **Note:** these specifications cover the **current** PIAS (SIUI + SIPE + CEAS). The specifications for the **new** PIAS and for the appointment module are **not yet published** as of this document. Watch the GitHub repository — that is where they will surface first.

### 4.2 The annexes relevant to NeuralMed

| Annex | Content | Relevance |
|---|---|---|
| **Annex 007** | Specialty outpatient care and clinical specialties | **Primary market** |
| **Annex 006** | Family medicine and primary care | **Secondary market** |
| Annex 008 | Paraclinical services and laboratory investigations | Lab subsystem |
| Annex 010 | Sick leave certificates | Issued documents |
| Annex 017 | Physicians with prescribing conventions | Prescriptions |
| Annex 001 | Description of exposed web services | Technical reference |
| Annex 101 | Methods for obtaining the CID | Patient identification |
| Annex 102 | eCard.SDK specifications | Health card |

### 4.3 Technical formats
- **SOAP web services** — WSDL definition files (`DefinitiiServiciiWeb.zip`)
- **XSD for reporting**, personalisation, nomenclatures, data synchronisation (`StructuriRaportare.zip`)
- **XSD for online pre-validation** of services and insured-status checking (`StructuriValidare.zip`)
- **XSD for electronic invoicing** (`StructuriFacturare.zip`)
- **XSD for electronic prescriptions** (`StructuriPrescriptie.zip`)
- **CID libraries** (C++, C#/.NET) for offline derivation of the CID from the CNP
- **eCard SDK** for interfacing with the CEAS terminal and the Electronic Identity Card

### 4.4 Conditions for test-environment access

**Step 1 — qualified digital certificate.** From one of the authorities recognised by SIUI:
- certSIGN — https://www.certsign.ro
- DigiSign — https://www.digisign.ro
- TransSped — https://www.transsped.ro/
- AlfaSign — https://www.alfasign.ro/ *(port 444)*
- CertDigital — https://www.certdigital.ro/ *(port 444)*

No limit on the number of certificates; the only restriction is that a certificate is registered against a single CUI (any number of certificates may share a CUI).

**Step 2 — application to CNAS.** A form downloadable from the portal, sent to the CNAS IT Department, stating:
- The serial number and issuing authority of the digital certificate
- The provider type the application is built for (so the certificate can be associated with a contract of that type)

**Step 3 — registration by CNAS.** A CNAS representative registers the certificate in the test database and associates it with a provider holding a valid contract.

### 4.5 Endpoints

| Environment | Address |
|---|---|
| Test SIUI | https://testsiui.siui.ro |
| Test SIPE | https://testsipe.siui.ro |
| Test UM-CEAS | `tcp://testumceas.siui.ro:443` |
| Production SIUI | https://www.siui.ro |
| Production SIPE | https://sipe.siui.ro |
| Production UM-CEAS | `tcp://umceas.siui.ro:443` |

Port 443 by default (certSIGN, DigiSign, TransSped, STS); **port 444** for AlfaSign and CertDigital.

### 4.6 Technical support
Dedicated discussion groups:
- SIUI — https://groups.google.com/forum/#!forum/cnas-siui
- SIPE — https://groups.google.com/forum/#!forum/cnas-sipe
- CEAS — https://groups.google.com/forum/#!forum/cnas-ceas

A sample connectivity-check application (binary + source) is also published on the CNAS portal.

---

## 5. Impact on each NeuralMed module

### 5.1 Impact matrix

| NeuralMed module | Impact | What changes |
|---|---|---|
| **AI Scribe (documentation)** | 🟢 **None** | CNAS builds nothing here. The core value stays intact |
| **Reception agent (voice + WhatsApp)** | 🟢 **None directly** | Must write into the CNAS-synced calendar, but the function stays unique |
| **Chronic-patient follow-up and recall** | 🟢 **None** | No equivalent in the state platform |
| **Form builder / specialty templates** | 🟢 **None** | No equivalent |
| **Physician conversational assistant (Ask NeuralMed)** | 🟢 **None** | No equivalent |
| **Appointments / calendar** | 🔴 **Major** | Bidirectional sync **mandatory** from Q4 2026 |
| **Patient portal** | 🟠 **Significant** | The role narrows — see §5.3 |
| **Patient record** | 🟠 **Moderate** | Must export to the national EHR (DES); fields must be structured |
| **Billing / CNAS reporting** | 🟡 **Low** | Already designed for SIUI; adapts to the new PIAS |

### 5.2 Appointments — from feature to compliance requirement

**The problem:** from Q4 2026 the practice is obliged to use the CNAS portal for appointments. If NeuralMed keeps its own calendar and does not sync, the practice ends up with **two calendars that contradict each other** — exactly the chaos the product promises to eliminate. This is the single largest churn risk.

**The solution:** bidirectional synchronisation, treated as an architectural invariant:

```
Appointment made in CNAS (by the patient)  →  appears in the NeuralMed calendar
Appointment made in NeuralMed              →  published to CNAS
Cancellation/reschedule anywhere           →  propagates both ways
Free slots published to CNAS               ←  derived from real availability
```

**Design consequences to resolve:**
- **Source of truth** — which system wins on conflict? Recommendation: CNAS is authoritative for appointments originating there, NeuralMed for the rest, with the origin explicitly marked on every appointment.
- **Private appointments** (patients outside CNAS reimbursement) stay exclusively in NeuralMed — the state platform covers only insurance-system services.
- **The reception agent** must see slots occupied via CNAS, otherwise it double-books.
- **Sync latency** is critical: a slot sold twice is worse than a slot left empty.

### 5.3 The patient portal — a necessary reframing

This is the most affected component. If every patient receives an e-Sănătatea Mea account holding their history, prescriptions, referrals and appointments, **the NeuralMed portal can no longer be "where the patient sees their record"**.

**What disappears as a value proposition:**
- Viewing the consolidated medical record
- Viewing prescriptions and referrals
- History of reimbursed services

**What remains, and is still valuable:**
- **Practice-specific pre-visit forms** (§8.6 of the patient-record document) — CNAS is not building a per-specialty form builder
- **Declarations from controlled lists** (allergies, conditions, procedures) — the data the Scribe needs, not what the state holds
- **Communication with the practice** — post-visit follow-up, recalls, messages
- **Onboarding and the practice's consents**
- **Uploading their own documents** to that specific practice

**Reframing recommendation:** the NeuralMed portal becomes **"your relationship with this practice"**, not "your medical record". And in the UI, an explicit link to e-Sănătatea Mea for the consolidated record — positioning as complementary rather than competing. It is both honest and it spares you from building something the state gives 19 million people for free.

### 5.4 The patient record — validation of a decision already taken

The patient-record document (§11.5) already provided for DES-compatible design with a later export. **That decision was correct and now has a deadline.** What to confirm:
- Diagnoses as **ICD-10**, not free text ✅ (already an invariant)
- Medicines as **CIM codes** ✅ (already an invariant)
- Investigations with **CNAS/LOINC codes** ✅ (already an invariant)
- Allergies coded where possible ✅ (added via the controlled terminology, §4)
- Stable per-visit identity and issuing physician's *parafa* code ✅

Issued documents (referrals, medical letters, sick leave) will appear in the patient's e-Sănătatea Mea — so **series and numbering must reconcile** with what is reported.

---

## 6. What changes in the documents already written

| Document | Required change |
|---|---|
| `patient-record-implementation-en.md` | §10 patient portal — reframing (§5.3 above); §11.5 DES — a concrete deadline, not "later" |
| `claude-code-brief-reception-agent.md` | The agent must read CNAS-occupied slots before proposing; add as an invariant |
| `functional-spec` / architecture | New module: **CNAS synchronisation** (appointments + reporting + DES) as a standalone subsystem |
| `business-plan` / `marketing-plan` | New selling argument: invisible compliance with the Q4 2026 obligation |
| `VISION.md` | Positioning stays valid; add the national-platform context |

---

## 7. Phased integration plan

### Phase 0 — Access (URGENT, start now)
1. **Purchase a qualified digital certificate** from one of the five authorities (§4.4)
2. **Apply for test-environment access** to the CNAS IT Department
3. **Join the Google support groups** (§4.6)
4. **Watch the GitHub repo** `portal-pias/specificatii` — for the new PIAS specifications
5. **Contact CNAS about the pilot project** — an early-positioning opportunity

*Why urgent:* the certificate + registration process takes time, and without it nothing can be prototyped.

### Phase 1 — Study
- Read **Annex 007** (specialty outpatient) and **Annex 006** (family medicine)
- Analyse the XSD reporting and validation structures
- Test connectivity with the CNAS sample application
- **Deliverable:** a mapping document between the NeuralMed schema and the CNAS structures

### Phase 2 — Reporting (the foundation)
- Implement SIUI reporting for delivered services
- Online pre-validation and insured-status checking
- Electronic invoicing
- **Gate:** a pilot practice reports correctly through NeuralMed

### Phase 3 — Appointment synchronisation (critical for Q4 2026)
- Publish availability to the CNAS portal
- Import appointments created in CNAS
- Bidirectional propagation of cancellations/reschedules
- Conflict resolution with an explicit source of truth
- **Gate:** zero double-bookings across a week of real traffic

### Phase 4 — Prescriptions and referrals
- Electronic prescribing through SIPE
- Referral letters in the CNAS format
- Sick leave certificates
- **Gate:** issued documents appear correctly in the patient's e-Sănătatea Mea

### Phase 5 — DES export
- Map the record to the DES structure
- Deliver data per the legal interconnection obligation
- **Gate:** conformant with the specification published at that time

### Phase 6 — Health card (optional)
- eCard SDK integration for CEAS and the Electronic Identity Card
- Relevant if pilot practices use the card in their flow

---

## 8. Risks and calibration

### 8.1 Deadline-slippage risk
The project's history shows repeated slippage:
- Original NRRP target: **Q3 2025**
- Then: **July 2026**
- Then: **summer 2026**
- Then: **1 September 2026**
- Appointment obligation: **Q4 2026**

**Calibration:** do not build assuming a delay, but do not panic either. If it slips, you are integrated ahead of competitors. If it does not, you are ready.

### 8.2 Unknown-specification risk
Specifications for the **new** PIAS and the appointment module are unpublished. There is a risk they arrive late, leaving little implementation time.

**Mitigation:** build the sync layer behind an **abstract interface** over the current specification, so a protocol change does not require rewriting business logic.

### 8.3 Scope-expansion risk
The 12 modules are not all publicly known. The state may over time extend into functions that today are yours.

**Mitigation:** concentrate on what the state structurally cannot do well — automating the work inside the practice, AI applied to the clinical flow, the physician's experience. The state builds reporting and transparency infrastructure, not productivity tooling.

### 8.4 Competitive risk — and the opportunity
Incumbent software (MedSoft, Charisma, BizMedica) faces the same problem, but with a handicap: old codebases and slow release cycles. The mandatory transition is **a software re-evaluation moment** for every practice in Romania.

**Opportunity:** a new product, integrated from day one, has an argument the legacy products will acquire late and badly.

---

## 9. Sources and links

### 9.1 Technical — integration
- **PIAS interfacing specifications:** https://portal.cnas.ro/cnas/pias/specificatii
- **GitHub specifications (change history):** https://github.com/portal-pias/specificatii
- **CNAS-PIAS portal (main):** https://portal.cnas.ro/cnas/
- **Nomenclatures for reporting applications:** https://portal.cnas.ro/cnas/pias/nomenclatoare
- **Reporting application versions:** https://portal.cnas.ro/cnas/pias/versiuni
- **Application installation kits:** https://portal.cnas.ro/cnas/pias/aplicatii
- **eCard SDK / CEI-eID:** https://portal.cnas.ro/cnas/pias/ecard.sdk

### 9.2 Environments
- Test SIUI: https://testsiui.siui.ro
- Test SIPE: https://testsipe.siui.ro
- Production SIUI: https://www.siui.ro
- Production SIPE: https://sipe.siui.ro

### 9.3 Digital certification authorities
- certSIGN: https://www.certsign.ro
- DigiSign: https://www.digisign.ro
- TransSped: https://www.transsped.ro/
- AlfaSign: https://www.alfasign.ro/
- CertDigital: https://www.certdigital.ro/

### 9.4 Support
- SIUI group: https://groups.google.com/forum/#!forum/cnas-siui
- SIPE group: https://groups.google.com/forum/#!forum/cnas-sipe
- CEAS group: https://groups.google.com/forum/#!forum/cnas-ceas

### 9.5 Legislation and funding
- **Law no. 157/2026 (commentary):** https://www.avocatnet.ro/act-normativ-LEGE-nr-157-2026_12543.html
- **avocatnet analysis:** https://www.avocatnet.ro/articol_72153/
- **NRRP Component 7, Investment I3.1 (Ministry of Health):** https://ms.ro/ro/de-interes/apeluri-pnrr-c12-sanatate/componenta-7-transformare-digitală-investitia-specifică-i31-redimensionare-standardizare-și-optimizare-a-platformei-informatice-din-asigurările-de-sănătate-pias/
- **CNAS-PIAS digitalisation funding:** https://ms.ro/ro/centrul-de-presa/ministerul-sănătății-a-aprobat-finanțarea-pentru-digitalizarea-cnas-pias/

### 9.6 CNAS communications
- **PIAS replacement announcement (15.10.2025):** https://cnas.ro/2025/10/15/comunicat-platforma-pias-va-fi-inlocuita-cu-un-sistem-informatic-modern-sigur-si-accesibil/
- **CNAS website:** https://cnas.ro

### 9.7 Press — chronology
- **30.07.2026 — 1 September launch, "digital health wallet":** https://www.digi24.ro/digieconomic/digital/pacientii-vor-putea-folosi-de-la-1-septembrie-platforma-e-sanatatea-mea-cnas-va-functiona-ca-un-portofel-digital-de-sanatate-112425
- **30.07.2026 — CES Bucharest debate, compatibility with existing software:** https://agerpres.ro/comunicate/2026/07/30/comunicat-de-presa---ces-bucharest--1580767
- **July 2026 — Q4 obligation for providers:** https://www.desteptarea.ro/asiguratii-vor-avea-acces-la-dosarul-medical-si-programari-online-noua-platforma-e-sanatatea-mea-devine-disponibila-din-a-doua-jumatate-a-anului/
- **July 2026 — the booking flow demonstrated:** https://www.albapesurse.ro/incepand-cu-toamna-romanii-vor-putea-utiliza-noua-platforma-cnas-pentru-programari-si-acces-online-la-dosarul-medical/20/07/2026/121669/
- **July 2026 — how it will work (adevarul.ro):** https://adevarul.ro/stiri-interne/sanatate/cum-va-functiona-e-sanatatea-mea-platforma-prin-2543269.html
- **June 2026 — 12 modules, RO-eID authentication:** https://romanialibera.ro/la-zi/pacientii-vor-avea-acces-online-la-dosarul-medical-cnas-lanseaza-din-toamna-noua-platforma-e-sanatatea-mea/
- **March 2026 — interconnection obligation for all providers, 2029 horizon:** https://stirileprotv.ro/stiri/sanatate/aplicatie-de-programare-in-sistemul-public-de-sanatate-cnas-pacientul-sa-nu-mai-mearga-cu-dosarul-in-sacosa-la-medic.html
- **March 2026 — DES announcement for all patients (Agerpres):** https://agerpres.ro/sanatate/2026/03/31/seful-cnas-dosarul-electronic-de-sanatate-va-fi-disponibil-pentru-fiecare-pacient-incepand-cu-vara-a--1542731
- **Sept. 2025 — phased rollout, starting with laboratories:** https://romanialibera.ro/sanatate/cnas-pregateste-o-platforma-digitala-de-programari-medicale-lansare-planificata-pentru-ianuarie-2026/

---

## 10. The conclusion, in three sentences

**The state is building the infrastructure, not the product.** The patient portal and appointments become free national utilities; automating the work inside the practice — scribe, AI reception, follow-up, form builder — remains entirely your territory.

**Non-integration is the only existential risk.** A practice running two parallel calendars abandons whichever product fails to sync; integration must be treated as an architectural invariant, not a roadmap feature.

**The moment is an opportunity, not a threat.** The mandatory Q4 2026 transition forces every practice in Romania to re-evaluate its software — and a product integrated from day one starts with an advantage the incumbents will struggle to recover.
