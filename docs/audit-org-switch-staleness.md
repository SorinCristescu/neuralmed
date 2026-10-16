# Audit — stale pages after switching the cabinet in the header

Date: 2026-08-22 · Scope: `(practice)` shell, `OrgSwitcher`, every page that seeds client state from server props.

## Symptom

Switch the cabinet from the top-bar dropdown while on `/appointments` (or with the assistant panel open): the header shows the new cabinet, the URL stays, but the calendar still shows the previous cabinet's appointments and the chat keeps the previous cabinet's conversation. A hard reload fixes it.

## Root cause

`OrgSwitcher.handleSelect` (`src/components/features/org/org-switcher.tsx:25-29`) does:

```ts
await setActive({ organization: organizationId });
router.refresh();
```

`router.refresh()` re-runs **server components** with the new Clerk `orgId` and streams a fresh RSC payload — but React **preserves client component state** for every component that stays mounted at the same tree position. So:

| Layer | What happens on refresh | Result |
|---|---|---|
| Server components (`page.tsx`, `layout.tsx`) | Re-executed, `getPracticeContext()` resolves the new practice | ✅ fresh |
| Client components that **render props directly** | Receive new props | ✅ fresh |
| Client components that **copy props into `useState`** (`useState(initialX)`) | `useState` initialiser runs once; new props ignored | ❌ stale |
| Client components that **fetch on mount** (`useEffect(…, [])`) | Effect doesn't re-run; data is from the old org | ❌ stale |
| Client-only state (chat messages, drafts, selections) | Kept as-is | ❌ leaks across cabinets |

The Clerk session itself is correct after `setActive` (the `__session` JWT carries the new `org_id`, server actions called afterwards run in the new practice). The staleness is purely a **client-state lifecycle** problem: nothing tells the client tree "the tenant changed, start over".

Secondary finding: `CalendarProvider.fetchRange` also widens-never-shrinks its `fetchedRange` ref (`context.tsx:37-55`), so even a manual view change after a switch can be served from the already-"fetched" window and skip the refetch.

## Affected surfaces (verified by grep `useState(initial…)` / mount-only effects)

**Certain — user-visible data from the wrong cabinet**
- `schedule/calendar/context.tsx` — `useState(initialAppointments)`, `fetchedRange` ref, physician filter, selected date
- `features/assistant/components/AssistantLauncher.tsx` — config fetched in `useEffect(…, [])`; `AssistantPanel.tsx` — `messages` state (conversation continues against the new practice with old context)
- `reports/ReportsDashboard.tsx` — `useState(initial)` series + filters (physician ids from the old cabinet)
- `reception/FormDispatchCard.tsx`, `notifications/NotificationPrefsForm.tsx`, `assistant/AssistantConfigForm.tsx` — settings forms seeded once; saving would write old values into the new cabinet
- `lab/LabResultsPanel.tsx`, `scribe/ReviewView.tsx`, `scribe/FieldReview.tsx`, `scribe/MedicationLines.tsx` — patient-scoped; the route usually changes too, but a refresh on the same URL keeps the draft
- `form-builder/BuilderShell.tsx`, `onboarding/Wizard.tsx`, `onboarding/OperationalStep.tsx` — seeded drafts

**Shell-level**
- `nav/NotificationBell.tsx` — polls on an interval; first tick after the switch is up to one interval late
- `AssistantLauncher` wake engine — stays armed with the old assistant name/mode until remount

**Not affected**: `CampaignBoard`, `DemoBookingsList`, `MedicinesTable` (platform routes, no org scope), `KioskSurface` (own device session).

## Approach

Principle: **the tenant is part of the identity of the page tree.** When it changes, the client tree under the shell must remount, not reconcile. One mechanism at the layout, no per-component fixes.

### 1. Remount the page subtree on org change (the fix)

In `src/app/(practice)/layout.tsx`, key the page column on the practice:

```tsx
const ctx = await getPracticeContext();
…
<div key={ctx.practiceId} className="flex h-svh min-w-0 flex-1 flex-col overflow-hidden">
  <Topbar />
  {children}
</div>
```

`key` changes → React unmounts the whole column and mounts it fresh → every `useState(initial…)`, every mount effect, every ref starts from the new server props. This covers all 14 files above in one line. The sidebar stays mounted (it is capability-driven and already re-rendered by the server).

Also key the shell-level islands that hold org state:

```tsx
{isPhysician(ctx) && <AssistantLauncher key={ctx.practiceId} />}
```

(Unmounting the launcher closes the panel and drops the old conversation — correct: a chat about cabinet A must not continue inside cabinet B.)

### 2. Make the switch itself deterministic

`OrgSwitcher.handleSelect`:

```ts
await setActive({ organization: organizationId });
startTransition(() => router.refresh());
```

Wrapping in a transition keeps the old UI interactive (no white flash) while the new tree streams, and lets the switcher show a pending state. Optional but recommended: navigate to the section root on switch (`router.push(sectionHref(pathname))`) so a record URL from cabinet A (`/patients/<id>`) never renders a 404/forbidden in cabinet B.

### 3. Calendar: stop trusting the widened window

Independent of the switch, `fetchedRange` should reset when the practice or physician filter changes. After step 1 the provider remounts so this is already covered for org switches; keep the ref but reset it in the physician-filter setter for the in-cabinet case.

### 4. Guard against the next regression

- Lint rule / convention note in `AGENTS.md`: client components under `(practice)` may seed state from props only if their nearest server ancestor is keyed by `practiceId` (which the layout now guarantees). New shell-level islands (anything rendered in `layout.tsx` outside `{children}`) must receive `key={ctx.practiceId}`.
- Playwright smoke: sign in with a user in two cabinets, open `/appointments`, switch cabinet, assert the physician filter options and event count change; open the assistant, switch, assert the panel is closed and the greeting names the new cabinet's assistant.

### Not recommended

- Per-component `useEffect(() => setState(initial), [initial])` "sync" effects — 14 places to maintain, each one a render-then-correct flash, and the React docs flag this pattern as an anti-pattern.
- Full `window.location.reload()` after `setActive` — works, but loses the SPA shell, the sidebar collapse state and any in-flight uploads, and is the slowest option.

## Effort

Step 1+2: ~20 lines across `layout.tsx` and `org-switcher.tsx`. Step 3: ~5 lines. Step 4: one e2e spec. Half a day including verification.
