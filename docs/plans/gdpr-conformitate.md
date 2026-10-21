# Conformitate GDPR — calea cea mai simplă

> **Stadiu (2026-10-21):** pașii 1, 2 și 4 sunt construiți pe `feat/gdpr-legal` (necomis). Rămân pasul 3 (setarea din Clerk Dashboard) și checklistul din pasul 5. Datele firmei se completează o singură dată în `src/components/features/marketing/legal-content/company.ts`. `LEGAL_DRAFT = false` se setează după avizul avocatului.

## Context

Întrebarea: care e cea mai simplă cale spre conformitate GDPR pentru neuralmed.io.

Ce există deja (partea grea e făcută):
- `docs/compliance/dpia.md` (DPIA, art. 35) și `docs/compliance/dpa-register.md` (subprocesatori, aproape un registru art. 30).
- `docs/runbooks/gdpr-requests.md` (drepturile persoanei vs Legea 95/2006) + `scripts/export-patient-record.mts`.
- Consimțăminte pacienți în aplicație (`src/features/patients/consent.ts`, `src/features/forms/starters/consents-ro.ts`), RLS tier1/tier2, audit, Sentry cu scrub.
- Formularul de demo are deja o notă de informare (`src/components/features/marketing/pages/contact.tsx:113`).

Ce lipsește:
1. **Nicio pagină legală publică**: nu există politică de confidențialitate, termeni sau DPA, iar footerul (`src/components/features/marketing/chrome.tsx:212`) nu are link-uri legale. Totuși `contact.tsx:133` promite „semnăm un DPA cu fiecare cabinet”.
2. **Nicio acceptare la înscriere**: cabinetul nu acceptă Termenii/DPA-ul (cerința art. 28 pentru relația operator–persoană împuternicită).
3. **Nu există procedură de breșă** (art. 33, notificare ANSPDCP în 72h).

**Banner de cookie-uri: NU e necesar.** Clientul PostHog (`src/lib/analytics.ts`) nu e importat nicăieri, deci browserul nu încarcă niciun tracker. Sentry nu are Replay. Toate cookie-urile și `localStorage` sunt strict necesare sau cerute de utilizator: sesiunea Clerk, temă, limbă, sidebar, tooltip, demo, recuperarea înregistrării. Acestea sunt exceptate prin Legea 506/2004, art. 4(5). E suficientă o secțiune „Cookie-uri” în politică.

Decizii luate cu utilizatorul: **textele le redactez eu** (RO + EN, marcate „ciornă pentru avocat”, cu spații de completat pentru datele firmei), iar **acceptarea se face prin bifa Clerk**.

## Pași

### 0. Setup
- Worktree `../neuralmed-gdpr` pe branch-ul `feat/gdpr-legal`, din `main` (regula: niciodată în checkout-ul principal).
- Copiez planul în `docs/plans/gdpr-conformitate.md` și aștept „go” explicit înainte de cod.

### 1. Trei pagini legale statice (RO/EN, cu shell-ul de marketing)
Rute noi în `src/app/(public)/(marketing)/`, după modelul `contact/page.tsx` (`metadata` + componenta de pagină):
- `/confidentialitate`: Politica de confidențialitate a site-ului și a NeuralMed ca operator (vizitatori, prospecți demo/newsletter, conturi de staff). Conține secțiunile operator, scopuri și temeiuri, destinatari (din `dpa-register.md`), transferuri în afara UE (Anthropic, Twilio etc. prin SCC), durate de păstrare, drepturi, plângere la ANSPDCP, **Cookie-uri** (tabel cu cookie-urile de mai sus) și o mențiune clară că pentru pacienți operatorul e cabinetul.
- `/termeni`: Termenii de utilizare pentru cabinete, cu **DPA-ul ca anexă** integrată prin referință, ca bifa Clerk să le acopere pe amândouă.
- `/dpa`: Acordul de prelucrare art. 28: obiect, durată, natura datelor (inclusiv art. 9), obligațiile NeuralMed, lista subprocesatorilor (din `dpa-register.md`), notificare de breșă, ștergere/returnare la final (trimite la `docs/runbooks/offboarding-export.md`), audit.

Implementare: o componentă `LegalPage` în `src/components/features/marketing/pages/legal.tsx` care reutilizează `MarketingShell`, `PageHero`, `Section`, `BODY`/`SMALL` din `primitives.tsx` și `Bi` pentru RO/EN. Textele stau în fișiere de conținut separate (`legal-content/*.ts`), ca avocatul să le poată edita fără să atingă layoutul. Fiecare pagină afișează „Versiunea / ultima actualizare” și un banner vizibil cu „Ciornă — în curs de verificare juridică” până la avizul avocatului. Datele firmei apar ca `[DENUMIRE SRL]`, `[CUI]`, `[SEDIU]`, `[DPO/contact: office@neuralmed.io]`.

### 2. Link-uri
- Footer (`chrome.tsx` `LandingFooter`): o coloană nouă „Legal” cu Confidențialitate, Termeni, DPA.
- Sub formularul de demo (`contact.tsx:113`) și sub newsletter (`src/components/features/marketing/NewsletterForm.tsx:78`): link spre `/confidentialitate`.
- Adaug cele trei rute în `src/app/sitemap.ts`, dacă acolo apar paginile de marketing.
- Verific în `src/proxy.ts` că rutele sunt publice (fără autentificare).

### 3. Acceptare la înscriere (fără cod, pas manual în dashboard)
- Clerk Dashboard → *Legal* → activez „Require express consent to legal documents”, cu URL-urile `https://neuralmed.io/termeni` și `https://neuralmed.io/confidentialitate`. Clerk adaugă bifa la `<SignUp>` și salvează `legalAcceptedAt` pe utilizator.
- Verific că bifa apare tradusă în română (`@clerk/localizations` e deja folosit, vezi commit-ul 8ec8f13).
- Asta face doar utilizatorul. Îi dau pașii exacți la final.

### 4. Procedura de breșă
- `docs/runbooks/data-breach.md`: detectare, evaluare, notificarea cabinetului (operator) „fără întârzieri nejustificate”, ajutor pentru notificarea ANSPDCP în 72h, registrul de incidente. Fac legătura din `incident-outage.md` și din DPA.

### 5. Ținut în afara codului (checklist pentru fondator)
Acestea închid conformitatea, dar nu sunt cod. Le pun ca listă în `docs/plans/gdpr-conformitate.md`:
- Avizul avocatului pe cele 3 texte + DPIA (checklisturile existente din `dpia.md` și `dpa-register.md`).
- DPA-urile semnate/acceptate cu fiecare subprocesator: Supabase, Vercel, Clerk, Anthropic, Deepgram, Twilio, ElevenLabs, Inngest, Stripe, PostHog, Sentry, Resend.
- Zero-retention verificat pe conturile Anthropic și Deepgram.
- Regulă de păstrat: dacă PostHog pe client e activat vreodată, se folosește `persistence: "memory"` / modul cookieless, altfel devine necesar bannerul. Adaug un comentariu scurt în `src/lib/analytics.ts`.

## Fișiere atinse
- nou: `src/app/(public)/(marketing)/{confidentialitate,termeni,dpa}/page.tsx`
- nou: `src/components/features/marketing/pages/legal.tsx` + `legal-content/{privacy,terms,dpa}.ts`
- modificat: `src/components/features/marketing/chrome.tsx` (footer), `contact.tsx`, `NewsletterForm.tsx`, `src/app/sitemap.ts`, `src/lib/analytics.ts` (comentariu)
- nou: `docs/runbooks/data-breach.md`, `docs/plans/gdpr-conformitate.md`

Notă: worktree-ul `neuralmed-marketing-claims` modifică acum `contact.tsx`. Îmi stagez doar fișierele mele și fac rebase înainte de merge.

## Verificare
- `npm run lint`, `npx tsc --noEmit`, `npm test`.
- Un test unitar mic: footerul conține cele 3 link-uri, iar fiecare pagină se randează în RO și EN (după modelul din `tests/unit/`). Plus `tests/a11y/axe.test.tsx` extins pe `LegalPage`.
- `npm run dev`, apoi deschid `/confidentialitate`, `/termeni` și `/dpa` deconectat (rute publice), comut RO/EN și verific link-urile din footer și de sub formulare.
- În DevTools → Application → Cookies/Storage pe pagina principală, deconectat: confirm că nu apare niciun cookie de analytics sau terț.
- După pasul Clerk: un sign-up de test arată bifa în română, iar `legalAcceptedAt` e setat pe utilizator.
