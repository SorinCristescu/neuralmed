# DPA-urile cu furnizorii — ce mai e de făcut

> Verificat pe paginile oficiale ale furnizorilor la 2026-10-21. Pentru
> majoritatea furnizorilor DPA-ul intră automat în termenii acceptați la
> crearea contului, deci nu e nimic de semnat. Rămân câțiva pași în
> dashboard și două cereri. Bifează aici fiecare pas făcut, cu data.

## De făcut (în ordinea importanței)

- [ ] **Anthropic: cere Zero Data Retention (ZDR).** Nu e o setare de
  bifat, ci un acord cu echipa de vânzări. Fără el, datele trimise prin API
  se păstrează până la 30 de zile, iar ce e semnalat pentru încălcarea
  politicii de utilizare, până la 2 ani. Modelele folosite (Claude Haiku 4.5,
  Sonnet 5) sunt eligibile. Email-ul e mai jos.
- [ ] **ElevenLabs: confirmă Zero Retention Mode pe cont.** E disponibil doar
  pentru clienții Enterprise. Codul trimite deja `enable_logging=false` și
  presupune ZRM activ (`ELEVENLABS_ZRM_CONFIRMED=1` în `.env`). Verifică în
  contract sau cu managerul de cont că ZRM e activ, inclusiv pentru Scribe
  (transcriere). Verifică și că `ELEVENLABS_ZRM_CONFIRMED=1` e setat în
  Vercel → Production. N-am putut verifica asta: conexiunea Vercel nu are
  acces la echipa ta.
- [ ] **Vercel: verifică planul.** DPA-ul Vercel acoperă doar planurile Pro
  și Enterprise. Pe Hobby nu există DPA, iar planul Hobby nu e permis pentru
  uz comercial.
- [ ] **Sentry: acceptă DPA-ul și verifică regiunea.** Organization
  Settings → Legal & Compliance (doar Owner sau Billing). Tot acolo e și o
  copie semnată prin DocuSign. Dacă organizația e în regiunea US, nu se poate
  muta în UE: ar trebui o organizație nouă în regiunea EU (de.sentry.io) și
  schimbat DSN-ul. Nu e urgent, pentru că Sentry nu primește date medicale.
- [ ] **PostHog: semnează DPA-ul.** app.posthog.com/legal → completezi datele
  firmei, iar PandaDoc trimite DPA-ul pe email spre semnare. Verifică și că
  proiectul e pe EU Cloud (Frankfurt).
- [ ] **Inngest: cere DPA-ul.** Nu au DPA public. Îl dau doar pe planurile
  plătite, printr-un tichet la support.inngest.com. Inngest primește doar
  identificatori, nu date medicale.
- [ ] **Supabase: verifică regiunea proiectului.** Trebuie să fie o regiune
  concretă din UE (de ex. Frankfurt), nu grupul „Europe”, care include
  Londra și Zürich. DPA-ul e inclus automat în termeni.

## Nimic de semnat (DPA inclus automat în termeni)

| Furnizor | DPA | Transfer în afara UE |
|---|---|---|
| Supabase | supabase.com/legal/dpa | SCC |
| Vercel (Pro/Enterprise) | vercel.com/legal/dpa | SCC; prelucrare principală în SUA |
| Clerk | clerk.com/legal/dpa | DPF, cu SCC ca rezervă; fără rezidență UE |
| Anthropic | anthropic.com/legal/data-processing-addendum | SCC |
| ElevenLabs | elevenlabs.io/dpa | DPF sau SCC |
| Twilio | twilio.com/en-us/legal/data-protection-addendum | DPF, BCR, SCC |
| Stripe | stripe.com/legal/dpa | DPF + SCC; contractant Stripe Payments Europe (Dublin) |
| Resend | resend.com/legal/dpa | SCC + DPF; datele contului în SUA |

Legendă: SCC = clauze contractuale standard; DPF = EU-US Data Privacy
Framework; BCR = reguli corporatiste obligatorii.

## Email către Anthropic (cerere ZDR)

Se trimite din consola Anthropic (formularul de contact sales) sau la
adresa echipei de vânzări:

> **Subject: Zero Data Retention request — NeuralMed (EU health data)**
>
> Hello,
>
> We are NeuralMed ([DENUMIRE SRL], Romania), a SaaS platform for medical
> practices in the EU. We use the Claude API (Claude Haiku 4.5 and Sonnet 5)
> to structure consultation notes and summaries for physicians. Some
> requests contain special-category health data under GDPR Art. 9.
>
> We would like to enable Zero Data Retention on our organization
> ([ORGANIZATION ID from console settings]). We use the Messages API only.
> We do not use Batch, the Files API, code execution or the MCP connector.
>
> Could you let us know the requirements, any commitment involved, and the
> next steps? We can also sign any additional agreement needed.
>
> Thank you,
> [Nume], [Funcție], NeuralMed — office@neuralmed.io

## După ce primești răspunsurile

- Când ZDR (Anthropic) și ZRM (ElevenLabs) sunt confirmate, bifează în
  `docs/compliance/dpa-register.md` și poți adăuga „fără păstrarea
  datelor” în `legal-content/subprocessors.ts`. Testul
  `tests/unit/legal-pages.test.tsx` blochează formularea până atunci, deci
  scoate-l odată cu ea.
