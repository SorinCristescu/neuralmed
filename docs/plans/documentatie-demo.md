# Documentație in the demo: welcome first, adapted to the demo

> **Stare (2 noiembrie 2026):** livrat — `0f31606`, #222.

## Goal

- The first time someone opens the demo, they land on Documentație, on a
  "Bun venit în aplicația demo" page.
- In the demo, Documentație starts with a **Demo** section (Bun venit, then
  Configurator demo), and every other section tells the reader what behaves
  differently in the demo.
- The main app's Documentație does not change, except that the existing
  "Cabinetul demo" page stays as the main app's entry to the demo.

## Steps

1. **First visit → Documentație.** In `src/proxy.ts`, demo mode only: a signed-in
   visitor with no `nm_demo_welcomed` cookie who opens any practice page is
   redirected to `/documentatie` and the cookie is set (1 year). Later visits
   land where they asked. API routes and assets are never redirected.
2. **A demo-only section** `content/docs/demo/` (first in the tree, shown only
   when `NEXT_PUBLIC_DEMO_MODE=1`):
   - `index.mdx` "Bun venit în aplicația demo": what the demo is, the 50
     fictional patients, the two doctors, what is simulated, a suggested
     10-minute tour (Configurator demo → Azi → a Fișă → Începe consultația
     with a recording → Programări → Organizație).
   - `configurator-demo.mdx`: personas and what each one sees, the scribe
     recordings (QR / Descarcă), the CNAS simulator test CNPs, Resetează acum,
     the nightly reset.
   - `ce-este-simulat.mdx`: WhatsApp, e-mail, SMS, phone agent, invitations,
     billing and new organizations: none of them leave the demo; what you see
     instead.
   In the demo, `/documentatie` opens Bun venit.
3. **Tree per deployment** (`src/lib/docs/source.ts` / DocsView): in the demo,
   the Demo section comes first and these pages are hidden because they don't
   apply: Platformă (staff), Abonament, Creare cabinet, Export și ștergere
   date, and the main app's "Cabinetul demo" page. In the main app, the Demo
   section is hidden.
4. **Adapted sections.** A `<InDemo>` callout component (renders only in the
   demo). Each section index gets one short demo note ("În demo: …"), and the
   pages whose behaviour differs get one too: WhatsApp, agentul telefonic,
   portalul pacientului, follow-up, formulare trimise, membri și roluri
   (invitations), facturi, CNAS și semnătură, autentificare, schimbarea
   cabinetului, recepție AI, tablete. About 25 notes, 1–3 sentences each.
5. Checks: docs lint (`docs:lint`), unit tests, typecheck; in Chrome: first
   visit lands on Bun venit, second visit doesn't; tree order in the demo;
   main app tree unchanged.
