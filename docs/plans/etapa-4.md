# Etapa 4 — Abonament, plăți, onboarding, GDPR

> **Stare (2 noiembrie 2026):** plan aprobat; tichetele 4.1–4.13 pe GitHub: #280 (4.1), #281 (4.2), #282 (4.3), #283 (4.4), #284 (4.5), #285 (4.6), #286 (4.7), #287 (4.8), #288 (4.9), #289 (4.10), #290 (4.11), #291 (4.12), #292 (4.13). Înlocuiește secțiunea „Etapa 4” din `plan-unic.md`.

## Context
Etapa 4 din `docs/plans/plan-unic.md` e ultima piesă dinaintea plăților din telemedicină (5.9–5.13). Abonamentul există azi, dar e incomplet:
- abonamentul se alege opțional din Profil;
- locurile de medic se numără o singură dată, la plată. Un medic adăugat ulterior nu modifică abonamentul din Stripe;
- nu se pot schimba planul, locurile sau perioada de facturare;
- probele sunt incoerente: 14 zile doar la Professional, iar landing-ul spune „fără probă”;
- nu există pagini legale, iar DPIA și registrul sunt vechi;
- invitarea unui membru n-a fost testată cap-coadă, iar rolul clinic al invitatului probabil se pierde.

Munca veche stă pe `feat/stripe-onboarding` și `feat/gdpr-legal`, rămase cu 281 de commituri în urmă. Le mutăm pe codul actual, nu le facem merge.

## Deciziile (sesiunea din 2026-11-02)

**Abonamentul**
| Subiect | Decizie |
|---|---|
| Planuri | Starter €149, Professional €349, Premium €599 pe lună. Anual = 10 luni plătite. |
| Locul inclus | Planul include **un loc de medic, oricare medic**. Adminii, asistentele și recepția sunt gratuite. |
| Locuri în plus | Prețuri **publice**: €79 / €149 / €249 pe lună (Starter / Professional / Premium), anual ×10. Locul urmează planul. |
| Modelul locurilor | **Cumpărate manual**: adminul alege câte locuri are (+/−). |
| Cumpărarea unui loc | Imediat, proporțional cu zilele rămase. Suma se arată înainte de confirmare. |
| Invitarea unui medic | Ocupă un loc liber. Fără loc liber, totul se face într-un pas: „Cumpărați un loc: +€149/lună, azi €X” → „Cumpără locul și trimite invitația”. |
| Scăderea locurilor | Intră la final de perioadă. E **blocată** sub numărul de medici ocupați (activi + invitații de medic în așteptare), cu explicație. |
| Medic scos sau suspendat | Nu mai ocupă locul. Locul rămâne plătit până când adminul scade numărul de locuri, iar scăderea intră la final de perioadă. |
| Upgrade de plan | Imediat, proporțional, cu suma arătată înainte. |
| Downgrade de plan | La final de perioadă. Se vede „Trece pe X la …”, cu „Anulează schimbarea”. |
| Lunar → anual | Imediat, cu creditul lunii curente scăzut. |
| Anual → lunar | La final de perioadă. |
| Probă | **14 zile, cu card**, pe tot abonamentul, inclusiv locurile alese sau adăugate în probă. Doar la cabinetul nou. Reabonarea nu are probă. |
| Final de probă și plată eșuată | Email și bandă cu 3 zile înainte de finalul probei. La plată eșuată: 7 zile de grație cu bandă „Actualizați cardul”, apoi doar citire (regula de grație de azi). |
| Anulare | Merge normal până la finalul perioadei. Apoi cabinetul e doar în citire 30 de zile, cu exportul disponibil și reabonarea posibilă oricând. Datele nu se șterg automat. |
| TVA | Prețurile publice sunt fără TVA. Se adaugă cota RO, fixă în Stripe (`default_tax_rates`). Fără Stripe Tax. |
| Coduri de reducere | Da: codurile promoționale Stripe, la pasul de plată. |
| Cabinetele existente | **Scutire din Platformă**: comutatorul „Scutit de plată” în Platformă › Clienți, cu dată de final opțională. Cabinetele existente pornesc scutite. |
| Unde se gestionează | **Organizație › Abonament** (tab nou, doar admini): plan, locuri, perioadă, card, facturi, anulare. Profil rămâne personal. |
| Facturi fiscale | Prin SmartBill sau Oblio, cu e-Factura, **furnizorul ales cu contabilul**. Până atunci: o interfață comună „emite factura” și lista „De facturat” în Platformă. |

**Onboarding**
- **Plata e obligatorie** la final de wizard. Fără ea, cabinetul nu devine activ. Sunt scutite platforma, demo-ul și cabinetele marcate „Scutit de plată”.
- **Ordinea pașilor:** Date cabinet → Adresă și contact → Echipă (doar se notează colegii) → Program și servicii → Plan și plată. La plată, locurile se precompletează din medicii notați. **Invitațiile pleacă automat după confirmarea plății.**
- **Wizard-ul primește un redesign complet** (impeccable), pe machete aprobate de tine înainte de cod.
- **Medicul invitat** intră direct în cabinet, cu rolul și specialitatea din invitație. La prima intrare vede un ecran de bun venit, pe care îl poate amâna cu „Mai târziu”, cu:
  - profilul;
  - parafa;
  - **programul lui și tipurile de vizită pe care le face**.

  Adminul le poate corecta oricând.

**Teleconsultații** (implementarea rămâne în 5.9–5.13; deciziile intră în `telemedicina.md`)
- Sunt disponibile pe **toate planurile**. Platforma câștigă din Taxa de serviciu.
- Există **un cont Stripe Connect pe cabinet** (direct charges, MCC 8011). Se conectează **separat**, din Organizație › Teleconsultații, când adminul pornește teleconsultațiile. Nu face parte din wizard.
- **Taxa de serviciu o plătește pacientul, peste preț.** Exemplu: 250 lei + 9 lei = 259 lei. Cabinetul primește prețul întreg, minus comisionul Stripe.

**GDPR și legal**
- Paginile legale se publică acum, marcate „ciornă” până la avizul avocatului. Termenii descriu regulile abonamentului de mai sus.
- **Fără banner de cookies.**
  - În browser stocăm doar ce e strict necesar sau preferințe cerute de utilizator (sesiunea Clerk, tema, limba, meniul lateral, preferințele calendarului și ale sfaturilor, tampoanele scribului). Acestea sunt scutite prin Legea 506/2004, art. 4(5).
  - PostHog rulează numai pe server. `src/lib/analytics.ts` (client) nu e importat nicăieri și se șterge.
  - Politica primește o secțiune „Cookies” cu lista de mai sus.
  - Regula: un pixel de marketing vine doar împreună cu un banner. Întrebăm și avocatul.
- **DPA (art. 28):**
  - bifă obligatorie la pasul de plată: „Accept Termenii și Acordul de prelucrare a datelor”;
  - salvăm versiunea, data și cine a acceptat;
  - la o versiune nouă, adminul o reacceptă într-un dialog;
  - cabinetele existente o acceptă la prima intrare.
- **Pacientul își poate șterge contul din portal**, din Profil. Se șterg login-ul, push-ul, preferințele și legăturile cu Persoanele în grijă. Fișa medicală rămâne la cabinet (obligația legală de păstrare); pentru ea, pacientul se adresează cabinetului.
- **Audio-ul consultației se șterge la 30 de zile după semnarea notei**, printr-un job Inngest. Nota scrisă rămâne.

## Ce refolosim
- **Pe main:**
  - `src/features/billing/server/stripe.ts`: `TIER_CONFIG`, `buildLineItems`, `ensureCustomer`, `createPortalSession`, `additionalPhysicianSeats`;
  - `src/features/billing/server/webhook.ts`: `interpretStripeEvent`, `applyBillingOutcome`;
  - `/api/webhooks/stripe`, `BillingPanel.tsx`, `src/lib/auth/requireTier.ts` (grație → doar citire);
  - Platformă › Facturare, tabelul `billing_events`;
  - `inviteTeamMember` (`src/features/onboarding/server/actions.ts`);
  - `SignUpFlow.tsx`, care tratează deja `__clerk_ticket`;
  - `ParafaSection`, `OperationalStep` (programul și tipurile de vizită, refolosite la bun venit);
  - Membri Activ/Suspendat (7.12).
- **Din `feat/stripe-onboarding`:**
  - `activation.ts` (idempotent);
  - `BillingStep.tsx` (Payment Element, Embedded Checkout);
  - `gate.ts` (`mustFinishOnboarding`);
  - `scripts/stripe/seed-sandbox.ts`;
  - testele.
- **Din `feat/gdpr-legal`:** paginile `/confidentialitate`, `/termeni` și `/dpa`, `legal-content/*`, runbook-ul de breșe, brief-ul pentru avocat, checklist-ul DPA și PostHog în memorie.

## Model de date (o singură migrație de abonament, numărul următor liber, azi 0149)
- **`practices.physician_seats`** (int): oglinda locurilor plătite, adică 1 inclus plus cantitatea liniei de loc din Stripe. Se actualizează din webhook. **Sursa de adevăr rămâne abonamentul din Stripe.**
- **`practices.billing_exempt_until`** (timestamptz, null) și **`billing_exempt`** (bool): scutirea din Platformă. Cabinetele existente se marchează scutite în aceeași migrație.
- **`practices.pending_change`** (jsonb, null): schimbarea programată (downgrade, scădere de locuri, anual→lunar), oglindită din Subscription Schedule, ca s-o afișăm.
- `onboarding_state` primește `'billing'`.
- **`practices.canceled_at`**: pentru citirea de 30 de zile.
- Tabelul **`pending_invitations`** (wizard): colegii notați la pasul Echipă, trimiși la activare.
- **`members.welcomed_at`**: ecranul de bun venit al membrului.
- Tabelul **`dpa_acceptances`**: cabinetul, versiunea, cine a acceptat, când.
- Coloana pentru ștergerea audio, dacă `purgeVisitAudio` nu are deja ce-i trebuie: `audio_purged_at` sau marcajul de semnare existent.
- Tabelul **`billing_invoices`**: plățile Stripe reușite, pentru lista „De facturat”, plus starea facturii fiscale.

## Tichetele (fiecare cu worktree, PR și „da”-ul tău)

**A. În paralel**
- **4.1 Fundația Stripe**
  - `apiVersion` fixat.
  - Prețurile de loc și cele anuale în `seed-sandbox.ts`.
  - Cota TVA RO ca `default_tax_rates`.
  - `allow_promotion_codes`.
  - Proba unică de 14 zile, scoasă din `TIER_CONFIG`.
  - Webhook: `trialing`, `canceled`, `paused`, `incomplete_expired`, `trial_will_end` (email și bandă), `invoice.paid` (în `billing_invoices`).
  - Oglinda `physician_seats` și `pending_change`.
  - Scutirea: migrația, comutatorul din Platformă, `requireTier` și poarta o respectă.
- **4.2 Invitații**
  - Rolul și specialitatea se citesc din `data.public_metadata` al membership-ului, cu fallback pe user.
  - `redirectUrl` explicit spre `/sign-up`.
  - Invitațiile în așteptare apar în „Creați cabinetul”.
  - Verific `org:owner` față de `isClerkAdmin`.
  - Revizuiesc emailul de invitație (skill-ul email-template, cu previzualizare).
- **4.3 Machetele wizard-ului** (impeccable, într-o pagină Lavish): intrarea, cei 5 pași, ecranul final, bun venit membru, Organizație › Abonament, dialogul „cumpără loc + invită” și telefonul. **Aștept aprobarea ta.**
- **4.4 Paginile legale**
  - Mutate din ramură și actualizate: fără WhatsApp; cu Whereby, push, Fly.io și GitHub; Contul de pacient; telemedicina; regulile abonamentului.
  - Secțiunea „Cookies”.
  - Eticheta „ciornă”.
  - Linkuri în footer și în SignUpFlow.
  - Se șterge `src/lib/analytics.ts` (client, nefolosit).
- **4.12 Ștergerea contului de pacient în portal**: butonul din Profil, cu confirmare, plus testele de izolare (fișa rămâne, contul dispare).
- **4.13 Ștergerea audio la 30 de zile după semnare**: job Inngest zilnic, refolosind `purgeVisitAudio` (`src/features/scribe/server/capture.ts`).
- **4.5 DPIA și registrul de operatori**
  - Scot Deepgram, WhatsApp și Meta.
  - Adaug Whereby, push, Fly.io, GitHub, Resend pentru pacienți și furnizorul fiscal (de stabilit).
  - Adaug telemedicina și Contul de pacient.
  - Retenția audio rămâne risc deschis.

**B. După 4.1**
- **4.6 Organizație › Abonament**
  - Tabul nou. Panoul se mută din Profil.
  - Plan (upgrade imediat, downgrade programat, cu anulare), locuri +/−, perioadă, anulare și reluare.
  - Fiecare schimbare arată suma înainte, prin `invoices.createPreview`.
  - Cardul și istoricul facturilor rămân în Billing Portal.
- **4.7 Locurile la invitare**
  - Locuri ocupate = medici activi + invitații de medic în așteptare.
  - Dialogul „Cumpără locul și trimite invitația”.
  - Scăderea e blocată, cu explicație.

**C. După 4.1 și 4.3**
- **4.8 Wizard-ul nou și plata**
  - Construit pe machete.
  - Pasul Echipă scrie în `pending_invitations`.
  - Plan și plată: plan, perioadă, locuri precompletate, cod de reducere, TVA afișat, Embedded Checkout cu 14 zile.
  - Activarea trimite invitațiile.
  - Poarta în `(practice)/layout.tsx`, cu scutirile.
  - Bifa DPA, salvată în `dpa_acceptances`, plus dialogul de reacceptare pentru cabinetele existente și pentru versiunile noi.

**D. La final**
- **4.9 Bun venit pentru membrul nou**: profil, parafă, program și tipuri de vizită (refolosind `OperationalStep`), „Mai târziu”, `welcomed_at`.
- **4.10 „De facturat”**
  - Lista din Platformă, din `billing_invoices`, cu export CSV.
  - Interfața `InvoiceIssuer` (fără furnizor). SmartBill sau Oblio se leagă după decizia cu contabilul.
- **4.11 Documentația și landing-ul, actualizate cu tot ce aduce etapa** (ultimul tichet, după ce restul e livrat)
  - **Documentația** (`content/docs`) are pagini noi sau rescrise pentru:
    - Organizație › Abonament: plan, locuri, upgrade și downgrade, perioadă, anulare, facturi;
    - invitarea unui medic cu cumpărarea locului;
    - wizard-ul nou și pasul de plată;
    - bun venit pentru membrul nou;
    - acceptarea DPA;
    - ștergerea contului de pacient;
    - păstrarea audio 30 de zile;
    - paginile legale.

    Capturile se refac prin pipeline-ul de documentație, iar `docs:lint` trebuie să treacă.
  - **Landing-ul**, cu skill-ul copywriter și regula „marketing claims match code”:
    - pagina de prețuri: locurile €79 / €149 / €249, „14 zile gratuit, cu card”, TVA, upgrade și downgrade, anularea;
    - FAQ: probă, locuri, anulare, date, GDPR, cookies;
    - footer-ul legal;
    - mesajele despre teleconsultații pe toate planurile, doar după ce 5.9–5.13 sunt livrate.

    `plans.ts` și testul lui se actualizează.
  - Pe demo, poarta și plata nu apar. Demo-ul se reface, iar paginile se verifică pe demo.neuralmed.io.
  - `docs/plans/telemedicina.md` primește deciziile despre teleconsultații de mai sus.

## Acțiunile tale
- **Datele firmei:** nume, CUI, Nr. Registrul Comerțului, sediu, și dacă e plătitoare de TVA.
- **Contul Stripe live:** produse și prețuri (le creez cu scriptul, pe cheile tale), endpoint-ul de webhook live, cota TVA și activarea Connect (pentru 5.9).
- **Cu contabilul:** SmartBill sau Oblio.
- **Clerk:** pornești „Require express consent to legal documents”.
- **Avocatul:** primește brief-ul și paginile. După aviz scot eticheta de ciornă.
- **Cererile de DPA și ZDR:** Anthropic, ElevenLabs, PostHog, Sentry, Inngest și regiunea Supabase.

## Verificare
- **Pe fiecare PR:** `npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run docs:lint`, rulate local, plus teste unitare și de izolare noi pentru:
  - matematica locurilor;
  - blocarea scăderii;
  - poarta și scutirea;
  - activarea;
  - webhook-ul (`trial_will_end`, `invoice.paid`, `canceled`).
- **Stripe sandbox:**
  - `stripe listen --forward-to localhost:30xx/api/webhooks/stripe`;
  - cardurile 4242, 3DS (4000 0027 6000 3184) și refuzat (4000 0000 0000 0002);
  - **Test Clocks** pentru: finalul probei de 14 zile, memento-ul de la 3 zile, upgrade-ul proporțional, downgrade-ul și scăderea de locuri la final de perioadă, lunar→anual, plata eșuată (grație 7 zile, apoi citire), anularea (30 de zile de citire).
- **Pe demo, cap-coadă:**
  - cabinet nou în sandbox, de la „Creați cabinetul” până la activ;
  - invitațiile pleacă după plată;
  - medicul invitat intră direct, cu rolul corect, și vede ecranul de bun venit;
  - „cumpără loc + invită” dintr-un cabinet activ.
- **Poarta:** un URL direct către `/appointments` duce înapoi în wizard, dar un cabinet scutit nu e blocat.
- **Paginile legale:** testul axe trece, linkurile merg, eticheta de ciornă se vede.
- **Cookies:** pe demo, cu DevTools › Application, verific că pe site-ul public nu apare nimic în afară de stocările din listă.
- **Ștergerea contului de pacient:** pe demo, contul dispare, iar fișa rămâne la cabinet.
- **Audio:** testul jobului cu ceas fix (semnat acum 31 de zile → șters, acum 29 de zile → păstrat).

## După aprobare
1. Salvez planul ca `docs/plans/etapa-4.md`, într-un worktree, cu PR.
2. Creez tichetele 4.1–4.13 pe GitHub. 4.12 și 4.13 intră în grupul A, iar 4.11 rămâne ultimul.
3. Pornesc grupul A.
4. Fiecare merge așteaptă „da”-ul tău.
