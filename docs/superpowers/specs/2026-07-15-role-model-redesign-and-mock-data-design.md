# Role model redesign + mock data — design

**Date:** 2026-07-15
**Status:** Approved (design) — pending implementation plan
**Scope:** Piece 1 of 4 from the "roles & permissions" request. Deferred to later cycles: patient-vs-clinic account-type split at signup, the patient portal (cross-clinic records), and any Clerk custom-role work.

## Problem

The app's role model is split across three sources that disagree, and it broke in practice:

- `tier1.members.role` is a single enum (`physician | assistant | admin`) — a member can only be one thing.
- The nav/layout reads **Clerk** roles/permissions (`org:owner`, `org:physician`, `org:clinical:practice`, …) that were never configured in the Clerk instance.
- Onboarding calls `createOrganization({ name })` with no role, so Clerk assigns its **built-in `org:admin`**, which `sync.ts` maps to app role `admin` — a business-only role with **no clinical/calendar access**.

Result: the founder who creates a practice lands as `admin` and cannot see appointments or patients, and there is no way to be both a manager and a treating physician except a `org:owner` role that doesn't exist. Invites that use `org:physician`/`org:assistant` throw "Unmapped Clerk org role".

## Goals

1. A member has **two independent dimensions**: an **admin** capability (manage the org) and a **clinical function** (`physician` | `assistant` | `none`). Any combination is valid.
2. The **database is the source of truth** for authorization. Clerk handles authentication and org membership only; the app never reads Clerk roles to decide what a member can do.
3. The org creator becomes a **pure admin** (`is_admin=true, clinical=none`).
4. An admin can **declare themselves a physician** through a dialog that explains the responsibility and captures a **specialty**, becoming admin+physician.
5. An admin can **set each member's** clinical function and admin flag, and invites carry the intended clinical function.
6. `physician` and `assistant` behave exactly as they do today.
7. A **mock-data generator** richly populates one real org (**Cabinet Dr. House**) so every screen shows content, scoped so the signed-in founder (as admin+physician) can see it under RLS.

## Non-goals

- No patient account type or patient portal in this cycle.
- No Clerk **custom** roles/permissions. We use only Clerk's built-in `org:admin` / `org:member`.
- No medical-license/credential capture (specialty only).
- No change to the two-tier PHI architecture, schema isolation, or audit model.

## Role model

Two orthogonal dimensions on `tier1.members`:

| Dimension | Field | Values | Meaning |
|---|---|---|---|
| Management | `is_admin` | boolean | Can manage org: settings, invites, member roles |
| Clinical | `clinical_role` | `physician` \| `assistant` \| `none` | Clinical function; drives clinical surfaces + RLS scoping |

Named combinations users will recognize:

| Combination | `is_admin` | `clinical_role` | Notes |
|---|---|---|---|
| Admin (office manager) | true | `none` | Org creator default. No clinical surfaces. |
| Admin + physician ("owner") | true | `physician` | Founder after self-declaring. Full clinical + manage. |
| Physician | false | `physician` | Unchanged from today. |
| Assistant | false | `assistant` | Unchanged from today. |
| Admin + assistant | true | `assistant` | Allowed by the model; not a primary flow. |

## Clerk: authentication + membership only

Clerk keeps just its two **built-in** roles:

- `org:admin` — held by every member who is a DB admin, so they retain Clerk-native org management (inviting members through the existing client-side `useOrganization` flow needs `org:sys_memberships:manage`, which built-in `org:admin` has).
- `org:member` — everyone else.

`clinical_role` is **not** represented in Clerk at all — it is set and changed in-app. Sync mirrors only the admin dimension: Clerk `org:admin` ↔ `members.is_admin = true`; `org:member` ↔ `false`.

This removes the custom-role dependency entirely and is why the current bug disappears: no `org:owner`/`org:physician`/`org:assistant` roles need to exist.

## Data model changes

New migration `db/migrations/0019_member_two_dimensional_roles.sql` (+ mirror in `src/lib/db/tier1/schema.ts`):

1. Add `members.is_admin boolean NOT NULL DEFAULT false`.
2. Replace the `role` column's meaning with a clinical function. Concretely: keep a column that holds `physician | assistant | none`. Preferred: **rename `role` → `clinical_role`** with `CHECK (clinical_role IN ('physician','assistant','none'))`, defaulting `none`. (If the rename's blast radius proves large, the fallback is to keep the column named `role` with the new value set; the spec assumes the rename for clarity.)
3. Backfill existing rows:
   - `role='admin'` → `is_admin=true,  clinical_role='none'`
   - `role='physician'` → `is_admin=false, clinical_role='physician'`
   - `role='assistant'` → `is_admin=false, clinical_role='assistant'`
4. `members.specialty` stays as-is (required when `clinical_role='physician'`; enforced in the app, not a DB NOT NULL, since non-physicians have no specialty).

### Session context + RLS

`PracticeContext` (`src/lib/auth/context.ts`) and the session setter (`src/lib/db/session.ts`) change from a single `memberRole` to `{ isAdmin: boolean, clinicalRole: 'physician'|'assistant'|'none' }` (retaining `memberId`, `practiceId`, and the `system` brand).

Transaction session variables:
- `app.member_role` = the **clinical** role (`physician` / `assistant` / `none`) — preserves existing clinical-scoping policies.
- `app.is_admin` = `'true' | 'false'` — new.

RLS policies to rework:
- **tier2 clinical scoping** (`0010`, `patient_visible`, physician-owned rows): unchanged — still keys on `app.member_role='physician'` + `app.member_id`. A pure admin has `app.member_role='none'` and therefore **no** clinical-tier access (correct — admins have no clinical surface).
- **tasks** (`0017`): the current rule "assistant tasks visible to `member_role IN ('assistant','admin')`" is rewritten to "visible when `app.member_role='assistant' OR app.is_admin='true'`"; physician tasks stay `app.member_role='physician'`. This keeps admins seeing operational/reception tasks without granting clinical PHI.

Invariant preserved: **a pure admin (is_admin, clinical=none) can read no PHI** — enforced structurally (no clinical scoping match), same as today.

## Capability derivation (replaces role-string checks)

A single helper (e.g. `src/lib/auth/capabilities.ts`) derives capabilities from the two dimensions, replacing scattered `memberRole === 'admin'` / `=== 'physician'` checks:

- `canManage = isAdmin`
- `canClinical = clinicalRole !== 'none'` (patients, medications, calendar)
- `canSchedule = clinicalRole !== 'none'` (physicians and assistants)
- `isPhysician = clinicalRole === 'physician'` (scribe: capture/review/confirm notes, prescriptions)

Call sites updated:
- `src/app/(practice)/layout.tsx` — nav caps derived from the DB context, not Clerk `has()`/`orgRole`. This also fixes today's assistant-nav bug (nav checked `org:assistant` while sync produced `assistant`).
- `src/app/(practice)/appointments/page.tsx`, `patients/page.tsx`, `patients/[id]/page.tsx`, `medications` — gate on `canClinical` instead of `memberRole === 'admin'`.
- `src/features/scribe/server/actions.ts` — gate on `isPhysician`.
- `src/features/patients/server/actions.ts`, `src/features/forms/guard.ts`, `src/features/onboarding/server/operational.ts` — updated to the new predicates.

## Flows

### Onboard (create org)
`createOrganization({ name })` → creator joins Clerk as built-in `org:admin`. Sync (`src/features/onboarding/server/sync.ts`) creates the member row with `is_admin=true, clinical_role='none'`. No custom role, no `org:owner`.

### Declare myself as physician
- On the members page, an admin whose `clinical_role='none'` sees a **"Declare myself as physician"** button.
- Clicking opens a dialog: explains that as a physician they will be able to **create and sign clinical notes and prescriptions** and take clinical responsibility; requires selecting a **specialty**; Accept / Cancel.
- Accept → server action (self, gated by `isAdmin`) sets `clinical_role='physician'` + `specialty`. Now admin+physician. Audited.

### Admin manages members
- Members list shows, per member: an **Admin** badge/toggle and a **clinical function** selector (`physician`/`assistant`/`none`).
- An admin can:
  - Change a member's `clinical_role` (server action, DB update; setting `physician` requires a specialty).
  - Toggle a member's `is_admin` (DB update **and** bump their Clerk membership role `org:admin`↔`org:member` so Clerk-native management stays consistent).
  - Invite a member (existing Clerk invitation) carrying the intended `clinical_role` in invitation metadata, applied on join by sync.
- Guardrails: an org must always retain **at least one admin** (cannot remove/demote the last admin); a member cannot demote themselves out of the last admin slot.

## UI changes

- `src/app/(practice)/account/page.tsx` — member rows render Admin + clinical-function controls; add the declare-physician button + dialog. Replace the old single-role select/badges (`ROLE_OPTIONS`, `ROLE_BADGES`, `ROLE_LABELS`) with the two-dimension controls.
- New dialog component for declare-physician (explanation + specialty select + Accept/Cancel), reusing the existing `NMDialog`/`NMSelect` primitives.
- Server actions in `src/features/onboarding/server/actions.ts` for: set clinical role, toggle admin, declare-self-physician, invite-with-clinical-role. All gated by `isAdmin` (declare-self additionally scoped to self).

## Mock data

`scripts/seed-mock-data.ts` (run via `node --env-file=.env.local --import tsx`), idempotent and tagged (a stable marker so re-runs upsert and a cleanup is possible):

- Target org: **Cabinet Dr. House** (the founder is admin; the script ensures the founder is admin+physician so clinical screens are visible).
- Seeds Romanian-realistic data: a few physicians (incl. the founder) + assistants; ~40 patients; appointments spread across past and upcoming weeks; visits with notes and prescriptions; a set of WhatsApp conversations; open/closed tasks; form templates + versions.
- Scoped so RLS lets the founder see content: clinical rows owned by / visible to the founder's physician identity; operational rows (appointments, tasks, conversations) at practice scope.
- Writes go through the admin connection or the audited system/practice context as appropriate; PHI rows respect the tier2 model.

## Testing

- **Unit:** capability derivation (`capabilities.ts`) across all `(is_admin × clinical_role)` combinations; the declare-physician and role-change action validation (specialty required for physician; last-admin guardrail).
- **Isolation (live DB):** RLS under the new session context — pure admin sees no PHI; physician sees own patients; assistant/admin see operational tasks; physician task scoping. Onboarding produces `is_admin=true, clinical=none`.
- **Gate checks:** each `(practice)` page renders/blocks per capability.
- Mock-data script is verified by a smoke check (row counts per entity in the target org) rather than a unit test.

## Rollout

1. Migration `0019` applied to the (new, user-owned) database via the existing postgres.js apply path.
2. Code refactor (context, session, capabilities, gates, UI, actions).
3. Seed script run against Cabinet Dr. House.
4. Founder restarts dev, confirms admin+physician self-declaration and populated screens.

## Open questions

None blocking. The one implementation judgment call is whether to physically rename `role` → `clinical_role` (preferred) or keep the column name; decided during planning based on call-site blast radius, with the semantics fixed either way.
