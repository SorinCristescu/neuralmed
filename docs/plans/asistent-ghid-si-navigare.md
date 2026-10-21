# Assistant guided help & "show me": implementation plan

> Deliverable for this session: save this plan as
> `docs/plans/asistent-ghid-si-navigare.md`. **No implementation now.**

## Context

Documentație (Fumadocs, `docs/plans/documentatie.md`) is being built: MDX
pages in `content/docs/`, a `source` loader, Romanian search filtered by role,
and `<Ecran>` annotated screenshots tied to `data-doc` anchors.

The doctor-only AI assistant ("Ask NeuralMed") already answers questions from
the doctor's data. It talks and listens: push-to-talk through ElevenLabs Scribe
and spoken replies through ElevenLabs TTS. It proposes changes behind a
Confirmă step. It **cannot** read the documentation, navigate the app, or point
at anything on screen.

Goal: the doctor asks, by text or voice:

- **"Cum confirm o programare?"** The assistant answers from the
  documentation, opens the right screen, and spotlights each step on the live
  UI, narrating the steps if sound is on.
- **"Arată-mi fișa lui Ion Popescu"**, **"deschide programarea de mâine de la
  10"**, **"du-mă la setările CNAS"**. The assistant finds the record with the
  doctor's existing permissions, **navigates immediately** (opening a screen
  changes nothing), and says briefly what is shown. An "Înapoi" link returns to
  where the doctor was.

**Decisions taken:**

- **Doctors only**, the same audience as today's assistant.
- **Navigation happens immediately.** Only actions that change data keep the
  Confirmă card.
- **Built on Fumadocs.** The assistant reads the same `source` as the
  Documentație pages, so the two never drift apart.

## What exists, to reuse

| Need | Existing piece |
|---|---|
| Agent loop, tools, prompt | `src/features/assistant/server/agent.ts`: `runAssistantTurn`, `READ_TOOLS`/`WRITE_TOOLS`, `buildAssistantSystemPrompt` |
| Tool result → UI | `cards: {tool, data}[]` returned by `askAssistant` (`server/chatActions.ts`), rendered by `components/ResultCards.tsx` |
| Find a doctor's own patient | `findOwnPatient` in `server/tools.read.ts` (RLS, audited, at most 5 candidates for disambiguation) |
| Appointments | `getSchedule` / `getPatientAppointments` tools, `listCalendarDataForContext` |
| Docs content and search | `src/lib/docs/source.ts` (Fumadocs loader), `reader.ts`, `audience.ts` (`audiencesFor`, `canRead`), `src/app/api/docs/search/route.ts` (Orama, Romanian) |
| Screenshot targets | `src/lib/docs/annotations.ts`, the `<Ecran tinta>` / `data-doc` convention, `shots.generated.ts` |
| Voice | `VoiceButton.tsx` → `/api/assistant/voice` (STT); `/api/assistant/tts` → `synthesizeMp3`, `speakableRo`, `recordVoiceUsage` |
| Current location | `useBreadcrumbTrail()` in `src/components/features/nav/breadcrumb-tabs.tsx`, plus `usePathname()` |
| Panel persists across pages | `AssistantLauncher` is mounted in `(practice)/layout.tsx` outside `{children}` with `key={ctx.practiceId}`, so it survives navigation |

## Design

The work rests on three pieces. Each stands alone, and together they make
both use cases work.

### A. A screen registry (where the assistant may take the doctor)

A typed allowlist in `src/features/assistant/navigation/screens.ts`. Each
entry has an id, its params, a builder that turns params into an href, a
capability check, and a Romanian label.

```
dashboard · appointments{view?, date?, appointmentId?} · patients{q?}
patient{patientId, tab?, visitId?} · visit{visitId} · forms · form{formId}
medications · reports{tab?} · account{tab} · profile{tab} · documentatie{slug}
```

- **The server always builds the href.** The model never supplies a URL.
- **Params that point to records are re-checked on the server:**
  - a patient through `findOwnPatient` and RLS;
  - an appointment through the doctor's calendar.
- **An unknown id or a forbidden screen** gives the model an error, never a
  navigation.

### B. Deep links (the app must be addressable)

Today most tabs and dialogs live only in client state. Make them follow the
URL, the way `?visit=` already does on the patient page:

- `/profile?tab=` with values `date-personale|preferinte|notificari|asistent|cont`
- `/account?tab=` with values `date-organizatie|membri|receptie|facturi|cnas`
- `/patients/[id]?tab=` with values `fisa|analize|tratamente|vizite|documente|consimtaminte`
- `/reports?tab=…`
- `/appointments?date=YYYY-MM-DD&appointment=<id>`, which opens that
  appointment's dialog

**Pattern:** the URL is the initial state. Changing a tab calls
`router.replace` (no history spam), and an invalid value falls back to the
default.

These links are also useful on their own: the "?" help links planned in the
docs, and links in notifications and e-mails.

### C. The guided spotlight (pointing at the live UI)

`src/components/features/assistant/Spotlight.tsx` is a small custom overlay;
no tour library is needed. It is mounted inside `AssistantLauncher`, so it
inherits the `key={ctx.practiceId}` remount.

- **Input:** `{ steps: [{ target: "buton-confirma", text, screen? }], narrate }`.
- **Each step:**
  1. If the step has a screen, navigate to it.
  2. Wait for `[data-doc="<target>"]`, using a MutationObserver with a 5 s
     timeout.
  3. Scroll it into view, dim the rest, and outline it with the primary colour
     (radius 0, DS tokens).
  4. Show a popover with the text and the buttons **Înapoi / Următorul /
     Închide**.
  5. If sound is on, speak the text.
- **Panel:** while the tour runs, the assistant panel collapses to a small
  bar, so it never covers the target.
- **Missing target:** if the target never appears, the step degrades to text
  only. It never fails silently.
- **Accessibility:** focus moves to the popover, Esc closes it, and
  `aria-live` announces each step.

**The `data-doc` anchors are shared.** The same names are used by the
Documentație screenshots (`<Ecran>` / `<Sageata tinta>`) and by the live
spotlight. One anchor serves both, so the docs pipeline's anchor lint
(`docs:lint`) protects the tours too.

### How the docs become tours (single source)

A how-to page already lists its steps in MDX. Add a target to each step:

```mdx
<Pasi ecran="appointments">
  <Pas tinta="programare-neconfirmata">Deschideți programarea marcată cu alertă.</Pas>
  <Pas tinta="buton-confirma">Apăsați Confirmă.</Pas>
</Pasi>
```

- **Build time:** a small remark plugin (or a pass over the Fumadocs
  structured data) extracts `walkthrough: [{target, text, screen}]` per page
  into the page's data. `ecran` names a screen-registry id, so tours can only
  ever go to allowlisted screens.
- **Page metadata:** front-matter `routes: ["/appointments"]` (already planned
  in Documentație Step 4) maps screens back to pages. The assistant uses it to
  answer **"ce văd aici?"** for the current page.

### New assistant tools (in `agent.ts`)

| Tool | Does | Returns (card) |
|---|---|---|
| `searchHelp(query)` | Fumadocs Orama search, server-side, filtered by `audiencesFor(ctx)` | Top 3 pages: title, slug, matching section text |
| `readHelpPage(slug)` | Loads the page through `source`, checked with `canRead` | Plain text (headings and steps) plus `walkthrough` if present |
| `showHelpTour(slug)` | Validates that the page has a walkthrough and that its screens are allowed | `{kind:"tour", steps, docsHref}`: the client runs the Spotlight |
| `openScreen(screen, params)` | Registry lookup, capability check, record re-check | `{kind:"navigate", href, label, highlight?}`: the client calls `router.push` |
| `findPatientForNavigation(name)` | Reuses `findOwnPatient`; returns ids and names only, no PHI beyond what disambiguation needs | Candidates, so the model asks when there is more than one |
| `findAppointment(when, patient?)` | Reuses the calendar read | Candidates (id, time, patient name) |

- **Client handling:** `AssistantPanel` / `ResultCards` gain handlers for
  `navigate` (push immediately, show "Am deschis «…» · Înapoi") and `tour`
  (start the Spotlight).
- **"Înapoi"** uses the remembered previous URL.
- **Every turn sends the current page:**
  - the `pathname` and the breadcrumb trail, as a short context line in the
    request;
  - the system prompt gets a rule: "Pentru întrebări despre cum se folosește
    aplicația folosești searchHelp/readHelpPage; nu inventa pași; dacă
    documentația nu acoperă, spune asta."
- **Grounding rule:** how-to answers cite the docs page ("Vezi:
  Documentație › Programări › Confirmare") with a link.

### Voice

- Push-to-talk and the wake word already exist; nothing changes for input.
- **Spoken docs text needs no PHI opt-in.** Tour narration and help answers
  that come only from documentation contain no patient data. Add
  `/api/assistant/tts?doc=<slug>&step=<n>`:
  - it synthesises only text the server looks up in the docs;
  - it is cacheable per (slug, step, voice), so each step costs one TTS
    render;
  - it does not require `spokenPhi`.

  Free-text answers keep today's rule: spoken only with `spokenPhi`.
- **Navigation confirmations** like "Am deschis fișa lui Ion Popescu" contain
  a name, so they are spoken only with `spokenPhi`, as today.

### Safety

- **Navigation rules:**
  - only registry ids, with the href built on the server;
  - every record is re-checked against the doctor's RLS;
  - no free URLs, no external links.
- **Prompt injection:** docs are authored content, but they are still treated
  as data: the walkthrough only carries targets, text and registry ids.
- **No new data leaves the app.** Help tools return docs text only, and the
  navigation tools return ids and display names.
- **Fix the known leak in the same change:** `propose*` results send
  `patientPhone` to the model (agent.ts sends the whole result). Strip it from
  the model copy and keep it on the card only.

## Step-by-step implementation

1. **Deep links (B).** Make the profile, account, patient, reports and
   appointment-dialog state follow the URL.
   - Tests: a unit test for the URL↔state helpers, plus a manual check that
     each link opens the right tab or dialog.
2. **Screen registry (A)** with href builders and capability checks.
   - Unit tests cover every id, invalid params, and forbidden roles.
3. **Navigation tools:** `openScreen`, `findPatientForNavigation`,
   `findAppointment`.
   - Client: the `navigate` card handler, auto-navigation, and the "Înapoi"
     link.
   - Isolation tests: another doctor's patient is never navigable; the
     disambiguation path works.
4. **`data-doc` anchors** on the key elements, page by page, in step with the
   Documentație batches. First batch: Programări, Pacient, Emite document,
   Setări CNAS.
5. **Spotlight component (C)**, including waiting for the target, the
   collapsed panel, keyboard handling and the fallback to text.
6. **Walkthrough extraction from MDX:** the `<Pas tinta>` / `<Pasi ecran>`
   remark pass, a type for the steps, and a build error on an unknown screen
   id.
7. **Help tools:** `searchHelp`, `readHelpPage`, `showHelpTour`, the system
   prompt rules, and the page-context line.
8. **Voice:** the docs-only TTS endpoint with cache, narration in the
   Spotlight, and usage metering through `recordVoiceUsage`.
9. **"Ce văd aici?"** maps `routes` front-matter to the current page.
10. **Leak fix:** keep `patientPhone` out of the model input.
11. **Docs:** a new Documentație page, "Asistentul AI › Ghid și navigare".

## Verification

- **Unit tests:**
  - the registry (hrefs, capability gating, unknown ids);
  - walkthrough extraction (steps, unknown screen fails the build);
  - URL↔tab helpers.
- **Isolation tests:**
  - `openScreen` and `findPatientForNavigation` never return another doctor's
    patient;
  - `searchHelp` never returns a page whose audience excludes the doctor.
- **Agent tests:** with scripted model turns, as the existing assistant tests
  do:
  - "arată-mi fișa lui X" produces a `navigate` card with the right href;
  - "cum confirm o programare" calls `searchHelp`, then produces a `tour`
    card.
- **Manual (Chrome, demo cabinet):**
  - ask by voice "arată-mi cum confirm o programare": the panel collapses,
    the calendar opens, each step highlights and is spoken;
  - "deschide fișa lui Ion Popescu" opens the patient record immediately, and
    "Înapoi" returns to where the doctor was;
  - a target missing from the page falls back to text;
  - check light and dark themes, a narrow window, and keyboard-only use.
- **Checks:** `npx tsc --noEmit`, lint, the unit tests and the isolation
  tests.

## Out of scope / later

- Extending help to non-doctor staff (reception, assistants, admins). The
  registry and the audience filter are built to allow it.
- Streaming answers (an SSE route).
- Tours that click on the doctor's behalf. The assistant only points; the
  doctor clicks.
