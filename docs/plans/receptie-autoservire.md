# Recepție vocală fără superadmin (autoservire)

> **Stare (2 noiembrie 2026):** amânat — nimic implementat; decizia rămâne varianta A (NeuralMed titular, rezervă de numere). Recepția vocală în producție: #105.

## De ce

Azi, ca să pornească recepția vocală pentru un cabinet nou, superadminul apasă 3 butoane în
`/platform/clients/<id>`:

1. „Alocă număr”;
2. „Redirecționare verificată” (o bifă manuală);
3. „Pornește recepția AI”.

Vrem ca administratorul cabinetului să facă totul singur din Setări → Recepție, iar superadminul
să rămână doar pentru suport.

## Ce blochează automatizarea azi

| Blocaj | Unde | Cum îl scoatem |
|---|---|---|
| Un număr din România cere un **dosar de reglementare** (Twilio Bundle). Codul nu trimite `BundleSid`/`AddressSid` la cumpărare | `src/features/reception/server/provisioning.ts:59,122` | Decizia A sau B, mai jos |
| Codul caută doar numere `Local`, dar numerele noastre sunt `037x`, adică naționale, non-geografice | `provisioning.ts:59` | Căutăm tipul care corespunde bundle-ului (`National` sau `Local`); de verificat live în `AvailablePhoneNumbers/RO.json` |
| Redirecționarea e o bifă manuală | `ReceptionActivationToggle.tsx`, `receptionNumberActions.ts` | Testul automat de redirecționare, mai jos |
| Nu există blocare la cumpărare (două click-uri pot cumpăra două numere). Dacă salvarea în DB eșuează, numărul cumpărat rămâne orfan | `provisioning.ts:81-158` | Job Inngest cu cheie de idempotență per cabinet; eliberăm numărul dacă salvarea eșuează |
| Numărul nu se eliberează niciodată | (lipsește) | Ciclul de viață legat de abonament |
| `TWILIO_NUMBER_COUNTRY` în `.env` local = `Romanian` (invalid; ar trebui `RO` sau nesetat) | `.env` | Verificăm și valoarea din producție |

## Decizia cheie: cine e „utilizatorul final” al numărului în fața Twilio?

- **A — NeuralMed e titularul tuturor numerelor (recomandat, dacă Twilio confirmă).**
  - Un singur bundle aprobat, pe NeuralMed SRL, pentru numerele naționale `037x`. La acest tip,
    regula Twilio cere doar ca adresa să fie „în România”, fără legătură cu prefixul.
  - Bundle-ul și adresa se refolosesc la fiecare cumpărare
    (`TWILIO_RO_BUNDLE_SID`, `TWILIO_RO_ADDRESS_SID`).
  - Rezultat: număr instant, fără documente de la cabinet.
  - Risc: trebuie confirmat cu Twilio Support că un ISV poate fi titularul numerelor
    folosite de clienții lui. Numerele actuale `037x` par cumpărate deja așa.
- **B — Fiecare cabinet e titularul numărului lui.**
  - La activare, cabinetul încarcă: certificatul de înregistrare, certificatul CUI,
    dovada adresei și actul reprezentantului.
  - Creăm prin API-ul Twilio Regulatory (Bundles, EndUsers, SupportingDocuments,
    ItemAssignments) și trimitem cu `pending-review`.
  - Twilio aprobă în 24–72 h și anunță printr-un callback. La aprobare, cumpărăm automat.
  - Corect juridic, dar mai lent și cu mai mult cod. API-ul e în Public Beta.

## Varianta aleasă: A, cu rezervă de numere

NeuralMed cumpără numerele pe dosarul (bundle-ul) ei și le atribuie cabinetelor. Totul prin
API-ul REST Twilio, cu aceleași credențiale pe care le avem deja:

| Acțiune | API Twilio | Unde intră în cod |
|---|---|---|
| Căutare numere libere | `GET /Accounts/{AC}/AvailablePhoneNumbers/RO/{National\|Local}.json?VoiceEnabled=true` | `listAvailableNumbers`, existent |
| Cumpărare pe dosarul NeuralMed | `POST /Accounts/{AC}/IncomingPhoneNumbers.json` cu `PhoneNumber`, `BundleSid`, `AddressSid`, `VoiceUrl`, `FriendlyName` | `provisionReceptionNumber`, se adaugă bundle/adresă |
| Atribuire la cabinet | niciun apel Twilio: un rând în `cabinet_telephony`. Webhook-ul e același pentru toate numerele, iar rutarea se face după `To` | DB |
| Dezactivare | niciun apel Twilio: `ai_reception_enabled = false` | DB |
| Eliberare definitivă | `DELETE /Accounts/{AC}/IncomingPhoneNumbers/{PN}.json` | nou |
| Inventar | `GET /Accounts/{AC}/IncomingPhoneNumbers.json` | reconcilierea, existentă |
| Starea dosarului | `GET https://numbers.twilio.com/v2/RegulatoryCompliance/Bundles/{BU}` | verificare la pornire, nouă |

**Rezerva:** stocul de numere RO nu e garantat și o cumpărare poate eșua. De aceea ținem 2–3
numere libere deja cumpărate, cu `reception_number_pool` (status `free` / `assigned` /
`cooldown`).
- La activare, cabinetul primește instant un număr `free`.
- Un cron reface rezerva când scade sub prag (`RECEPTION_POOL_MIN`, implicit 2).
- La plecarea unui cabinet, numărul intră în `cooldown` 30 de zile (vezi revocarea). Apoi se
  întoarce în rezervă dacă rezerva e plină, altfel se eliberează.
- Cost: 3 $/lună per număr de rezervă.

**Precondiții unice, făcute o dată în consola Twilio:**
- Bundle-ul aprobat NeuralMed pentru tipul de număr ales (probabil cel cu care au fost
  cumpărate numerele `037x`). SID-urile merg în `TWILIO_RO_BUNDLE_SID` și
  `TWILIO_RO_ADDRESS_SID`.
- Confirmare de la Twilio Support că ISV-ul poate fi titularul numerelor folosite de clienți.

## Fluxul automat propus

1. **Activare.** Admin, plan Premium → Setări → Recepție → „Activează recepția vocală”.
   - Precondiții: telefonul real și operatorul sunt completate (deja se cer la onboarding).
2. **Cumpărarea** (job Inngest `reception/number.provision`, idempotent per `practiceId`):
   - caută numere RO cu voce; opțional, cabinetul alege din 3 variante;
   - cumpără cu `BundleSid`/`AddressSid`, `VoiceUrl` pe `*.vercel.app` și `StatusCallback`;
   - salvează în `cabinet_telephony`; dacă salvarea eșuează, eliberează numărul;
   - pentru B, pasul acesta așteaptă evenimentul `bundle.approved`.
3. **Redirecționarea, cu test automat.** UI-ul arată codul pentru operatorul cabinetului
   (`src/features/voice/server/forwarding.ts`) și un buton „Testează redirecționarea”:
   - Aplicația sună, prin Twilio, telefonul real al cabinetului. Apelul pleacă de pe un număr
     NeuralMed de verificare, cu un timeout mai lung decât `no_answer_seconds`.
   - Nimeni nu răspunde, deci operatorul redirecționează apelul pe numărul Twilio al cabinetului.
   - Webhook-ul vede `To` = numărul cabinetului și `From` = numărul de verificare, într-o
     fereastră de 5 minute deschisă de test. Marchează `forwarding_verified = true` și răspunde
     cu „Test reușit” și `Hangup`.
   - Varianta de rezervă: „Sunați-vă singur de pe mobil și nu răspundeți”. Orice apel care
     ajunge pe număr în fereastra de test marchează verificarea.
4. **Pornirea automată.** Când redirecționarea e verificată și planul e Premium, setăm
   `ai_reception_enabled = true`. Adminul o poate opri sau porni oricând din Setări.
5. **Plecarea cabinetului: numărul se revocă automat** (detalii în secțiunea de mai jos).
6. **Superadmin:** butoanele din `/platform/clients` rămân, dar devin override pentru suport.

## Revocarea numărului când cabinetul pleacă

**Azi:**
- Anularea abonamentului (`customer.subscription.deleted`, în
  `src/features/billing/server/webhook.ts:95`) pune cabinetul pe `billingStatus = "grace"`,
  adică doar citire. Recepția vocală tace, pentru că `requireTier` refuză apelul.
- Numărul rămâne cumpărat și plătit pentru totdeauna.
- Webhook-ul Clerk nu tratează `organization.deleted`.
- Offboarding-ul e doar un export (`scripts/export-practice-offboarding.mts`).

**Riscul principal:** dacă eliberăm numărul în timp ce telefonul cabinetului încă
redirecționează spre el, Twilio poate da numărul altui client. Apelurile nepreluate ale
pacienților ar ajunge atunci la un străin. De aceea revocarea are trei etape:

1. **Oprirea, imediat.** Se declanșează la oricare dintre:
   - `customer.subscription.deleted`;
   - `organization.deleted` (handler nou în Clerk);
   - offboarding-ul superadmin.

   Ce se întâmplă:
   - `ai_reception_enabled = false`;
   - apelurile care încă ajung pe număr aud „Cabinetul nu mai folosește asistentul vocal.
     Vă rugăm să sunați la {telefonul real}.” în loc de mesajul generic;
   - emailul către administrator (pattern-ul `email-template`) conține codul de anulare
     pentru operatorul lui (`##002#`) și data eliberării.
2. **Perioada de așteptare, 30 de zile.** Job Inngest `reception/number.release` cu
   `step.sleepUntil`. Dacă abonamentul revine (`billingStatus` devine `active`), jobul se anulează
   și cabinetul își păstrează **același** număr.
   - Dacă în ultimele 7 zile încă mai sosesc apeluri redirecționate, adică
     `reception_session` cu `To` = numărul, redirecționarea e încă activă. Atunci amânăm
     eliberarea cu încă 14 zile și retrimitem emailul. Maximum 2 amânări, apoi eliberăm oricum.
3. **Eliberarea.**
   - `DELETE IncomingPhoneNumbers/{sid}`.
   - `cabinet_telephony.twilio_number`/`twilio_number_sid` devin `NULL`.
   - Un rând nou în `reception_number_history`, tabel nou cu: practice_id, număr, sid,
     de la, până la, motiv. Ne spune cine a avut un număr și când (audit, GDPR).
   - Un rând de audit `reception.number_released`.

**Plasa de siguranță:** reconcilierea de noapte se face în ambele sensuri.
- Raportează numerele plătite în Twilio care nu aparțin niciunui cabinet activ.
- Le eliberează automat doar pe cele cu `FriendlyName` „NeuralMed reception …” orfane de peste
  30 de zile. Pe cele cumpărate manual din consolă, inclusiv numărul demo, nu le atinge.

**Teste:**
- anularea → recepția se oprește și jobul e programat;
- reactivarea în 30 de zile → același număr, jobul e anulat;
- apeluri recente → amânare;
- eliberarea → `DELETE` trimis, câmpurile golite, rândul de istoric scris;
- reconcilierea nu atinge numerele fără prefixul „NeuralMed reception”.

## Fișiere atinse (estimare)
- `src/features/reception/server/provisioning.ts`: tipul numărului, bundle/adresă, eliberare.
- `src/inngest/` nou: `provision-reception-number.ts` și `release-reception-number.ts`;
  extindem `reconcile-reception-numbers.ts`.
- `src/features/reception/server/receptionActions.ts` și
  `src/features/reception/components/ReceptionPanel.tsx`: activare, test, stare.
- `src/app/api/webhooks/twilio/voice/route.ts`: ramura pentru apelul de test.
- Migrare: în `cabinet_telephony`, coloanele `provision_status`,
  `forwarding_test_started_at` și, pentru B, `bundle_sid`/`bundle_status`.
- Webhook-ul Stripe: hook pentru downgrade.

## Verificare
- Teste de izolare pentru: job idempotent (două declanșări → o singură cumpărare), compensare
  la eșecul salvării, test de redirecționare (în fereastră → verificat; în afara ferestrei →
  nimic), oprire la downgrade.
- Cap-coadă cu un cabinet de test: activare → număr în mai puțin de 1 minut (A) → codul
  formatat pe un telefon real → testul trece → apel real ajunge la AI.

## Precondiție comună
Recepția vocală nu merge în producție până nu rulează serviciul de voce
(`demo-receptie-vocala.md`, pasul 0). Acela se face primul.
