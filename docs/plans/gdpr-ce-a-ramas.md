# GDPR — ce a rămas de făcut

> Stadiu la 2026-10-21. Codul e pe branch-ul `feat/gdpr-legal` (worktree
> `../neuralmed-gdpr`), nepublicat. Planul complet:
> `docs/plans/gdpr-conformitate.md`.

## Gata

- [x] Paginile `/confidentialitate`, `/termeni` și `/dpa` (RO/EN, marcate „Ciornă”)
- [x] Link-uri în footer și sub formularele de demo și newsletter
- [x] Fără banner de cookie-uri (nu e necesar). PostHog nu mai salvează nimic în browser
- [x] Procedura de breșă: `docs/runbooks/data-breach.md`
- [x] Lista de furnizori corectată (ElevenLabs în loc de Deepgram; Vercel în SUA)
- [x] Dosarul pentru avocat: `docs/compliance/brief-avocat-gdpr.md`
- [x] Lista DPA-urilor la furnizori: `docs/compliance/vendor-dpa-checklist.md`

## Rămas — tu

1. [ ] **Datele firmei:** trimite-mi denumirea, CUI-ul, nr. Registrului
   Comerțului și sediul. Le completez în
   `src/components/features/marketing/legal-content/company.ts`.
2. [ ] **Avocatul:** trimite-i `docs/compliance/brief-avocat-gdpr.md`
   (12 întrebări) și cele trei pagini.
3. [ ] **Anthropic:** cere Zero Data Retention. Emailul e gata în
   `docs/compliance/vendor-dpa-checklist.md`. Fără ZDR, datele se
   păstrează până la 30 de zile.
4. [ ] **ElevenLabs:** confirmă că ai Zero Retention Mode (doar Enterprise),
   inclusiv pentru transcriere.
5. [ ] **Vercel:**
   - confirmă că ești pe planul Pro (DPA-ul nu acoperă Hobby);
   - confirmă că `ELEVENLABS_ZRM_CONFIRMED=1` e setat în Production.
6. [ ] **PostHog:** semnează DPA-ul la app.posthog.com/legal și verifică
   că proiectul e pe EU Cloud.
7. [ ] **Sentry:** acceptă DPA-ul din Settings → Legal & Compliance și
   verifică regiunea (EU sau US).
8. [ ] **Inngest:** cere DPA-ul printr-un tichet la support.inngest.com
   (doar pe plan plătit).
9. [ ] **Supabase:** verifică faptul că proiectul e într-o regiune concretă
   din UE (de ex. Frankfurt).

## Rămas — eu (după pasul 1)

10. [ ] Completez datele firmei, rulez testele, fac merge în `main` și
    deploy. Pushul pe `main` publică în producție, deci îți cer acordul
    înainte.
11. [ ] Activez în Clerk Dashboard → Legal opțiunea „Require express consent
    to legal documents”, cu link-urile `/termeni` și `/confidentialitate`
    (din Chrome-ul tău, logat în Clerk). Verific bifa în română la un
    sign-up de test.

## Rămas — după răspunsuri

12. [ ] **După avizul avocatului:** aplic corecturile, setez
    `LEGAL_DRAFT = false` și actualizez versiunea, apoi notez data avizului
    în `docs/compliance/dpia.md`.
13. [ ] **După confirmarea ZDR (Anthropic) și ZRM (ElevenLabs):**
    - bifez în `docs/compliance/dpa-register.md`;
    - adaug „fără păstrarea datelor” în textul public;
    - scot blocajul din `tests/unit/legal-pages.test.tsx`.
14. [ ] **O dată, de exersat:** parcurge procedura de breșă pe un scenariu
    inventat și notează data în `docs/runbooks/data-breach.md`.
