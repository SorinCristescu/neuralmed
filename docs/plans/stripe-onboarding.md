# Plan: card obligatoriu la ultimul pas din onboarding (Stripe)

## Context

NeuralMed are deja o bază Stripe (`src/features/billing`): trei planuri în cod
(Starter €149, Professional €349, Premium €599, plus loc suplimentar per medic),
Checkout găzduit din Profil → Facturare, portal de facturare și webhook
(`/api/webhooks/stripe`) care actualizează `practices.subscription_tier /
billing_status`. Lipsește legătura cu onboarding-ul: astăzi un cabinet nou intră
în aplicație fără plan și fără card (`starter` + `active` din oficiu).

Cererea: ultimul pas din asistentul de onboarding devine **„Abonament și plată”**.
Clientul alege planul, introduce cardul și abia apoi cabinetul devine activ.
Fără acest pas cabinetul nu poate fi folosit.

Decizii luate cu tine:
- **Abonament cu perioadă de probă**: Stripe pornește abonamentul imediat, cu
  **7 zile gratuite pe toate planurile**. Prima plată se face automat la final.
- **Formular încorporat** în pagina noastră (Payment Element, prin Checkout
  Sessions cu `ui_mode: "elements"`, varianta recomandată acum de Stripe).
- **Planurile din cod** (`TIER_CONFIG`), nu cele de pe pagina de prețuri.
- **Doar cod.** Totul se testează într-un sandbox Stripe. Activarea contului
  Stripe (datele firmei NeuralMed, IBAN, Stripe Tax) rămâne pas manual, pentru tine.

### Ce am aflat din cod și schimbă abordarea
- Cabinetul **există deja** înainte de asistent: organizația Clerk și rândul
  `tier1.practices` se creează la „Creează cabinet” (`create-cabinet-form.tsx`).
  Butonul final al asistentului doar setează `onboarding_state = 'active'`
  (`completeOnboarding`, `src/features/onboarding/server/operational.ts:280`).
- **Nimic nu blochează aplicația** dacă asistentul nu e terminat. Deci „fără card
  nu se creează cabinetul” înseamnă în practică: cabinetul nu devine `active`, iar
  aplicația trimite orice cabinet neactiv înapoi în `/onboarding`.

### Din documentația Stripe (citită azi, API `2026-09-30.endive`; SDK-ul instalat `stripe@22.3.2` folosește `2026-06-24.dahlia` și acceptă deja `ui_mode: 'elements'`)
- Checkout Session `mode: "subscription"` + `subscription_data.trial_period_days`
  colectează cardul în mod implicit (`payment_method_collection: "always"`) și îl
  salvează pentru plata de după probă, cu 3DS/SCA la nevoie (SetupIntent automat).
- React: `@stripe/react-stripe-js/checkout` → `CheckoutElementsProvider`,
  `useCheckoutElements()`, `PaymentElement`, apoi `checkout.confirm()`. Acesta
  redirecționează la `return_url` (`?session_id={CHECKOUT_SESSION_ID}`).
- „Trial Offers” (API-ul nou de probă) **nu** merge cu Elements + Checkout
  Sessions. Folosim `trial_period_days` (clasic, acceptat de Checkout).
- Stări de urmărit prin webhook: `checkout.session.completed`,
  `customer.subscription.updated/deleted`, `invoice.payment_failed`, opțional
  `customer.subscription.trial_will_end`.
- Sandbox fără cont activat: `stripe sandbox create`, carduri de test `4242…`,
  `4000 0025 0000 3155` (3DS), `4000 0000 0000 9995` (refuz).

## Abordare

Un pas nou în asistent, `billing`, după „Program și servicii”. Butonul de la
„Program și servicii” nu mai activează cabinetul, ci doar validează și avansează
la `billing`. Pasul `billing` creează o Checkout Session încorporată. Cabinetul
devine `active` doar după ce Stripe confirmă abonamentul: la întoarcerea în
pagină **și** prin webhook, oricare ajunge primul (operație idempotentă).

## Pași de implementare

Lucrul se face în worktree-ul `../neuralmed-stripe-onboarding`, pe ramura
`feat/stripe-onboarding`, cu teste scrise înaintea codului (tdd).

### 1. Stare nouă `billing` în asistent
- `src/features/onboarding/steps.ts`: `ONBOARDING_STATES = [created, contact,
  team, operational, billing, active]`, `STEP_LABELS.billing = "Abonament și plată"`.
- Migrare SQL nouă în `db/migrations/` care lărgește CHECK-ul din
  `0048_onboarding_contact_step.sql` cu `'billing'`. Numărul îl iau după
  `git log --all --name-only -- db/migrations` (acum ultima e 0095; 0094 lipsește).
- Actualizez cine enumeră stările: `Wizard.tsx` (`FLOW`), `Stepper.tsx`,
  `src/features/workflows/sources/index.ts` (opțiunile ONBOARDING), etichetele din
  `ClientsTable.tsx` / `ClientDetail.tsx` și `tests/unit/onboarding-steps.test.ts`.

### 2. `completeOnboarding` → avansează la `billing`, nu la `active`
- În `operational.ts:280` păstrez verificările (program per medic, minim un tip
  de vizită), dar setez `onboarding_state = 'billing'`.
- `emitPlatformEvent("onboarding.completed")` se mută la activarea finală (pasul 4).
- Excepție: dacă Stripe nu e configurat (`!isBillingConfigured()`) **și** nu
  suntem în producție (`VERCEL_ENV !== "production"`), se activează direct, ca
  dezvoltarea locală și testele să meargă fără chei. În producție, fără chei,
  pasul afișează „Plățile nu sunt încă configurate” și nu activează.

### 3. Sesiunea Stripe pentru onboarding (server)
În `src/features/billing/server/stripe.ts`:
- `ONBOARDING_TRIAL_DAYS = 7`, aplicat **doar** la sesiunea din onboarding.
  Checkout-ul din Profil (reabonare după anulare) rămâne fără probă, iar
  `trialDays` dispare din `TIER_CONFIG`; actualizez `BillingPanel` și documentul
  `content/docs/configurare-cabinet/abonament.mdx`.
- `createOnboardingCheckoutSession({ practiceId, tier, origin }, stripe)` reia
  `ensureCustomer`, `additionalPhysicianSeats` și `buildLineItems` și trimite:
  `ui_mode: "elements"`, `mode: "subscription"`, `currency: "eur"`,
  `subscription_data: { trial_period_days: 7, metadata: { practiceId, tier } }`,
  `metadata: { practiceId, tier, flow: "onboarding" }`,
  `return_url: ${origin}/onboarding?session_id={CHECKOUT_SESSION_ID}`.
  Întoarce `client_secret`.
- `automatic_tax` și câmpul CUI rămân **în afara** sesiunii de onboarding până la
  activarea contului: Stripe Tax cere datele firmei NeuralMed. Le pun în spatele
  unei variabile `STRIPE_AUTOMATIC_TAX=1` (oprită implicit) și le notez ca pas
  ulterior.
- Lărgesc `StripeLike` cu `checkout.sessions.create` → `{ id, client_secret }` și
  `checkout.sessions.retrieve(id, { expand: ["subscription"] })`, ca testele să
  poată injecta un Stripe fals (modelul existent).
- `getStripe()` fixează `apiVersion` la versiunea SDK-ului instalat, ca să nu
  depindă de setarea contului.

### 4. Activarea cabinetului: un singur punct, idempotent
Fișier nou, `src/features/billing/server/activation.ts`:
`activateFromCheckoutSession(session)`:
- verifică `session.status === "complete"`, `metadata.flow === "onboarding"` și
  abonamentul în `trialing` sau `active`;
- scrie `subscription_tier`, `stripe_subscription_id`, `billing_status = 'active'`,
  `grace_until = null`;
- face `UPDATE … SET onboarding_state = 'active' WHERE id = $practiceId AND
  onboarding_state = 'billing'`. Doar cine reușește update-ul emite
  `onboarding.completed` și `subscription_activated`, deci nu se dublează.

Apelat din două locuri:
- **Acțiunea de server** `confirmOnboardingBilling({ sessionId })` (în
  `src/features/billing/server/actions.ts`): admin, ia sesiunea din Stripe,
  verifică `metadata.practiceId === ctx.practiceId`, apoi activează.
- **Webhook-ul**: în `src/app/api/webhooks/stripe/route.ts`, pentru
  `checkout.session.completed` cu `flow === "onboarding"`, apelez aceeași
  funcție. Dacă clientul închide pagina după `confirm()`, cabinetul se activează
  oricum.

### 5. Acțiunea care pornește pasul
`startOnboardingCheckout({ tier })` în `actions.ts`:
- verifică admin, `onboarding_state === 'billing'` și un tier valid;
- întoarce `{ ok, clientSecret }` sau o eroare în română (același format ca
  `startCheckout`).

### 6. Pasul din interfață
- Dependențe noi, cu versiuni exacte: `@stripe/stripe-js`, `@stripe/react-stripe-js`.
  Variabilă nouă: `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` (în `.env.example`, blocul Stripe).
- Componentă nouă: `src/components/features/onboarding/BillingStep.tsx`:
  - trei carduri de plan din `TIER_CONFIG` (preț, ce include, „7 zile gratuit”),
    plus rândul de locuri suplimentare (refolosesc textul din `Wizard.tsx:288`);
  - la alegerea planului cheamă `startOnboardingCheckout` și montează
    `<CheckoutElementsProvider key={tier}>` cu `<PaymentElement>`. Schimbarea
    planului creează o sesiune nouă;
  - `appearance` din tokenurile NeuralMed (culori, font, colțuri drepte);
  - textul de consimțământ cerut de Stripe pentru plăți ulterioare: suma, data
    primei plăți (azi + 7 zile), frecvența lunară, cum se anulează;
  - butonul **„Creează cabinetul”** (activ doar când `canConfirm`) cheamă
    `checkout.confirm()`. Erorile Stripe se afișează sub formular.
- `Wizard.tsx`: `view === "billing"` randează `BillingStep`. La încărcare cu
  `?session_id=…`, pagina `src/app/onboarding/page.tsx` cheamă
  `confirmOnboardingBilling` pe server, înainte de randare. Rezultatul e fie
  ecranul „✓ Cabinetul este activ”, fie pasul de plată cu mesajul de eroare.

### 7. Aplicația cere cabinet activ
- În `src/app/(practice)/layout.tsx` (care e deja cheiat pe `ctx.practiceId`):
  dacă practica are `onboarding_state !== 'active'`, redirect la `/onboarding`.
  Nu se aplică pentru: personalul platformei (superAdmin), modul demo, cabinetul
  demo.
- În `/onboarding`, un membru care nu e admin vede „Cabinetul este în curs de
  configurare de către administrator” în loc de asistent.
- **Verificare înainte de producție:** câte cabinete reale sunt azi
  ne-`active`. Le blochează noul redirect. Îți dau interogarea; decizia (le
  activăm manual sau trec prin plată) e a ta.

### 8. Webhook: completări mici, necesare fluxului
În `src/features/billing/server/webhook.ts` (`interpretStripeEvent`, funcție pură):
- `customer.subscription.updated` cu `canceled`, `incomplete_expired` sau
  `paused` → `grace` (azi rămân nemarcate). Probă încheiată fără plată reușită
  → `past_due`, deja tratat.
- `checkout.session.completed` din onboarding → `activateFromCheckoutSession`
  (pasul 4). Cel din Profil rămâne ca acum.
- În afara planului (le notez ca urmări): sincronizarea numărului de locuri când
  se adaugă medici, jobul `past_due → grace`, bannerul de grație, deduplicarea
  după `event.id`, emailul de la `trial_will_end`.

### 9. Unealtă pentru sandbox (cod, nu pași manuali)
`scripts/stripe/seed-sandbox.ts`, idempotent prin `lookup_key`:
- creează în sandbox 3 produse, cu prețurile lunare EUR de bază și per loc;
- configurează portalul de facturare;
- tipărește liniile `STRIPE_PRICE_*` pentru `.env.local`.
Rulează doar cu o cheie `sk_test_` și refuză cheile live.

## Teste (vitest, după modelul existent)
- `tests/unit/onboarding-steps.test.ts`: noua ordine; `operational → billing → active`.
- `tests/unit/billing-stripe.test.ts`: parametrii sesiunii de onboarding (`ui_mode`,
  probă 7 zile, metadata, `return_url`, linia de locuri).
- `tests/unit/billing-gating.test.ts`: noile stări ale abonamentului → `grace`.
- `tests/isolation/billing-onboarding.test.ts` (Postgres real, Stripe fals injectat):
  - nu se activează cu sesiunea `open`, cu `practiceId` străin sau cu starea ≠ `billing`;
  - două activări (return + webhook) dau un singur `onboarding.completed`;
  - fără chei, în afara producției, `completeOnboarding` activează direct.
- `tests/isolation/billing-webhook.test.ts`: `checkout.session.completed` din onboarding activează cabinetul.

## Verificare
1. `npx tsc --noEmit`, `npm run lint`, `npm run docs:lint`, `npm test`,
   `npm run test:isolation`: toate verzi.
2. Manual, în sandbox: `stripe listen --forward-to localhost:3000/api/webhooks/stripe`,
   apoi cabinet nou cap-coadă cu `4242…` (activ, abonament `trialing` 7 zile),
   `4000 0025 0000 3155` (3DS) și `4000 0000 0000 9995` (refuzat, cabinetul rămâne
   la plată). Accesul direct la `/dashboard` cu cabinet neactiv duce la
   `/onboarding`. Cu un test clock la +8 zile: factura e plătită și starea rămâne
   `active`.
3. Cabinet demo neschimbat (pasul ascuns, ruta Stripe 404, ca acum).

## Rămân la tine, după cod (fără ele nu se merge în producție)
- Activarea contului Stripe: datele firmei NeuralMed, IBAN, reprezentant.
- Stripe Tax (TVA, taxare inversă B2B UE) și colectarea CUI pe factură.
  Legătura cu e-Factura se discută separat.
- Chei live și webhook live în Vercel (pe domeniul `vercel.app`, ca celelalte
  webhook-uri), prețuri live create cu scriptul de la pasul 9.
- Decizia pentru cabinetele reale ne-`active` (pasul 7).
- Termenii de abonament de pe site trebuie să descrie proba de 7 zile cu card
  obligatoriu. Pagina de prețuri spune azi „14 zile, fără card”.

## După aprobare
Conform regulilor tale: creez worktree-ul `../neuralmed-stripe-onboarding`, salvez
acest plan ca `docs/plans/stripe-onboarding.md` și **mă opresc**. Codul îl scriu
doar după un „go” explicit.
