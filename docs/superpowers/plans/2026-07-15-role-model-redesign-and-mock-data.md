# Role Model Redesign + Mock Data Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the single-enum member role with two independent dimensions — `is_admin` (manage) + `clinical_role` (physician/assistant/none) — with the database as the source of truth for authorization, and richly seed one org so every screen shows data.

**Architecture:** `tier1.members` gains `is_admin boolean` and its `role` column becomes `clinical_role` (`physician|assistant|none`). All authorization derives from these two DB fields via a single `capabilities.ts` helper; Clerk drops to built-in `org:admin`/`org:member` auth only. The org creator becomes a pure admin and self-declares physician through a specialty dialog; admins edit members' dimensions. A tagged, idempotent seeder populates Cabinet Dr. House.

**Tech Stack:** Next.js 16 (App Router), React 19, Drizzle ORM (schema mirrors SQL), Postgres 17 on Supabase with RLS, postgres.js (migration apply path), Clerk, Vitest (unit + live-DB isolation), tsx scripts.

## Global Constraints

- This is a modified Next.js — read the relevant guide in `node_modules/next/dist/docs/` before writing App Router / server-action code.
- Migrations are **SQL-first** in `db/migrations/NNNN_*.sql`, applied as the `postgres` admin via postgres.js (no psql in product flow); the Drizzle schema in `src/lib/db/tier1/schema.ts` **mirrors** the SQL (SQL is source of truth).
- tier2 tables keep **RLS ENABLED + FORCED**; the "pure admin sees no PHI" invariant must hold.
- Session variables set per transaction: `app.practice_id`, `app.member_id`, `app.member_role` (now the **clinical** role), and new `app.is_admin`.
- User-facing copy is **Romanian**.
- Ponytail: shortest working diff; reuse existing NM UI primitives (`NMDialog`, `NMSelect`, `NMButton`) and the existing action/result (`{ ok, error }`) convention.
- Every task ends green: `npm run test` (unit) and/or `npm run test:isolation` (live DB) for touched areas, plus `npx tsc --noEmit` and `npm run lint`.
- Known-noise: 4 isolation failures in redaction suites (spaCy sidecar not running locally) are pre-existing and unrelated — ignore them.

---

### Task 1: Migration `0019` — two-dimensional member roles + RLS rework

**Files:**
- Create: `db/migrations/0019_member_two_dimensional_roles.sql`
- Modify: `src/lib/db/tier1/schema.ts` (members table: add `isAdmin`, rename `role`→`clinicalRole`, new check)
- Test: `tests/isolation/member-roles-migration.test.ts`

**Interfaces:**
- Produces: `tier1.members.is_admin boolean NOT NULL DEFAULT false`; `tier1.members.clinical_role varchar(20) NOT NULL DEFAULT 'none' CHECK IN ('physician','assistant','none')`. RLS on `tier2.tasks` reads `app.is_admin='true'` for the assistant-task arm.

- [ ] **Step 1: Write the migration SQL**

Create `db/migrations/0019_member_two_dimensional_roles.sql`:

```sql
-- 0019: member roles become two independent dimensions.
--   is_admin      -> manage the organization (business surface)
--   clinical_role -> physician | assistant | none (clinical surface + scoping)
-- Authorization moves fully to the DB; Clerk keeps only built-in org:admin/member.

-- DECISION (pre-flight): keep the column named `role` (it now holds the
-- CLINICAL function physician|assistant|none) to avoid churning appointments.ts
-- + ~7 test seeds. Only the admin dimension is new.
ALTER TABLE tier1.members
  ADD COLUMN is_admin boolean NOT NULL DEFAULT false;

-- Widen `role`'s domain to the clinical function and default to 'none'.
ALTER TABLE tier1.members DROP CONSTRAINT members_role_check;
ALTER TABLE tier1.members ALTER COLUMN role SET DEFAULT 'none';

-- Backfill: admins lose their clinical function; physicians/assistants keep it.
UPDATE tier1.members SET is_admin = true, role = 'none' WHERE role = 'admin';
-- (physician/assistant rows already hold the correct role; is_admin stays false)

ALTER TABLE tier1.members
  ADD CONSTRAINT members_role_check
  CHECK (role IN ('physician','assistant','none'));

-- Rework tier2.tasks RLS: the old policies granted assistant tasks to
-- member_role IN ('assistant','admin'). 'admin' is no longer a member_role;
-- an admin is now flagged by app.is_admin. Recreate both policies.
DROP POLICY tasks_select_role ON tier2.tasks;
DROP POLICY tasks_update_role ON tier2.tasks;

CREATE POLICY tasks_select_role ON tier2.tasks
  FOR SELECT TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND (
      (assignee_role = 'assistant'
        AND (NULLIF(current_setting('app.member_role', true), '') = 'assistant'
             OR current_setting('app.is_admin', true) = 'true'))
      OR (assignee_role = 'physician'
        AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
        AND (physician_id IS NULL
             OR physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid))
    )
  );

CREATE POLICY tasks_update_role ON tier2.tasks
  FOR UPDATE TO tier2_worker
  USING (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
    AND (
      (assignee_role = 'assistant'
        AND (NULLIF(current_setting('app.member_role', true), '') = 'assistant'
             OR current_setting('app.is_admin', true) = 'true'))
      OR (assignee_role = 'physician'
        AND NULLIF(current_setting('app.member_role', true), '') = 'physician'
        AND (physician_id IS NULL
             OR physician_id = NULLIF(current_setting('app.member_id', true), '')::uuid))
    )
  )
  WITH CHECK (
    practice_id = NULLIF(current_setting('app.practice_id', true), '')::uuid
  );
```

> Note: copy the exact original `WITH CHECK (...)` body of `tasks_update_role` from `0017_tasks.sql` (lines after `WITH CHECK (`) if it differs from the practice-scope check above; preserve the original semantics.

- [ ] **Step 2: Apply the migration to the dev DB**

Run (uses the admin connection; `sql.unsafe` runs the whole file as one implicit transaction):

```bash
node --env-file=.env.local -e '
  const fs=require("node:fs");const postgres=require("postgres");
  const sql=postgres(process.env.DATABASE_URL_ADMIN,{prepare:false,max:1});
  sql.unsafe(fs.readFileSync("db/migrations/0019_member_two_dimensional_roles.sql","utf8"))
    .then(()=>{console.log("0019 applied");return sql.end();})
    .catch(e=>{console.error("FAIL",e.message);return sql.end().then(()=>process.exit(1));});
'
```
Expected: `0019 applied`

- [ ] **Step 3: Update the Drizzle schema mirror**

In `src/lib/db/tier1/schema.ts`, in the `members` table definition, **keep** the `role` field/column, add its default, add `isAdmin`, and widen the check:

```ts
// keep column name `role`; it now holds the clinical function.
role: varchar("role", { length: 20 }).notNull().default("none"),
isAdmin: boolean("is_admin").notNull().default(false),
// ...
check("members_role_check", sql`${t.role} IN ('physician','assistant','none')`),
```
Add `boolean` to the `drizzle-orm/pg-core` import if not already present. Do **not** rename the column — `appointments.ts` and the test seeds keep using `members.role`.

- [ ] **Step 4: Write the isolation test**

Create `tests/isolation/member-roles-migration.test.ts`:

```ts
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db1 } from "@/lib/db/tier1/client";

describe("0019 two-dimensional member roles (live DB)", () => {
  it("members gained is_admin; role now allows 'none' and no legacy 'admin' rows remain", async () => {
    const cols = (await db1.execute(sql`
      select column_name from information_schema.columns
      where table_schema='tier1' and table_name='members'
        and column_name in ('is_admin','role')
      order by column_name`)) as unknown as { column_name: string }[];
    const names = cols.map((c) => c.column_name);
    expect(names).toContain("is_admin");
    expect(names).toContain("role");

    const legacy = (await db1.execute(sql`
      select count(*)::int n from tier1.members where role = 'admin'`)) as unknown as { n: number }[];
    expect(legacy[0].n).toBe(0);
  });

  it("rejects an invalid role value ('admin' is no longer allowed)", async () => {
    await expect(
      db1.execute(sql`
        insert into tier1.members (practice_id, clerk_user_id, role, display_name)
        values (${randomUUID()}, ${"u_" + randomUUID()}, 'admin', 'Bad')`),
    ).rejects.toThrow();
  });
});
```

- [ ] **Step 5: Run the isolation test**

Run: `npm run test:isolation -- member-roles-migration`
Expected: PASS (2 tests).

- [ ] **Step 6: Commit**

```bash
git add db/migrations/0019_member_two_dimensional_roles.sql src/lib/db/tier1/schema.ts tests/isolation/member-roles-migration.test.ts
git commit -m "feat(db): two-dimensional member roles (is_admin + clinical_role) + tasks RLS rework"
```

---

### Task 2: Capability derivation helper

**Files:**
- Create: `src/lib/auth/capabilities.ts`
- Test: `tests/unit/capabilities.test.ts`

**Interfaces:**
- Consumes: `ClinicalRole` type (defined here).
- Produces: `type ClinicalRole = "physician" | "assistant" | "none"`; `type MemberCaps = { isAdmin: boolean; clinicalRole: ClinicalRole }`; and pure predicates `canManage(c)`, `canClinical(c)`, `canSchedule(c)`, `isPhysician(c)` all `(c: MemberCaps) => boolean`.

- [ ] **Step 1: Write the failing test**

Create `tests/unit/capabilities.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { canClinical, canManage, canSchedule, isPhysician } from "@/lib/auth/capabilities";

const C = (isAdmin: boolean, clinicalRole: "physician" | "assistant" | "none") => ({ isAdmin, clinicalRole });

describe("capabilities", () => {
  it("pure admin: manage yes, clinical no", () => {
    const c = C(true, "none");
    expect(canManage(c)).toBe(true);
    expect(canClinical(c)).toBe(false);
    expect(canSchedule(c)).toBe(false);
    expect(isPhysician(c)).toBe(false);
  });
  it("admin+physician: everything", () => {
    const c = C(true, "physician");
    expect(canManage(c)).toBe(true);
    expect(canClinical(c)).toBe(true);
    expect(canSchedule(c)).toBe(true);
    expect(isPhysician(c)).toBe(true);
  });
  it("physician: clinical yes, manage no", () => {
    const c = C(false, "physician");
    expect(canManage(c)).toBe(false);
    expect(isPhysician(c)).toBe(true);
    expect(canClinical(c)).toBe(true);
  });
  it("assistant: clinical+schedule yes, physician no", () => {
    const c = C(false, "assistant");
    expect(canClinical(c)).toBe(true);
    expect(canSchedule(c)).toBe(true);
    expect(isPhysician(c)).toBe(false);
    expect(canManage(c)).toBe(false);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npm run test -- capabilities`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement**

Create `src/lib/auth/capabilities.ts`:

```ts
export type ClinicalRole = "physician" | "assistant" | "none";

export type MemberCaps = {
  isAdmin: boolean;
  clinicalRole: ClinicalRole;
};

// Business/management surface: org settings, invites, member roles.
export const canManage = (c: MemberCaps) => c.isAdmin;

// Clinical surface: patients, medications, the calendar. Physicians and
// assistants both qualify; a pure admin does not.
export const canClinical = (c: MemberCaps) => c.clinicalRole !== "none";

// Shared calendar: same set as clinical today (kept separate for intent).
export const canSchedule = (c: MemberCaps) => c.clinicalRole !== "none";

// Signing clinical content: scribe capture/review/confirm, prescriptions.
export const isPhysician = (c: MemberCaps) => c.clinicalRole === "physician";
```

- [ ] **Step 4: Run to verify it passes**

Run: `npm run test -- capabilities`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add src/lib/auth/capabilities.ts tests/unit/capabilities.test.ts
git commit -m "feat(auth): capability derivation from is_admin + clinical_role"
```

---

### Task 3: Context + session refactor to two dimensions

**Files:**
- Modify: `src/lib/auth/context.ts` (PracticeContext shape, `getPracticeContext`, `systemPracticeContext`)
- Modify: `src/lib/db/session.ts:44-49` (set `app.member_role` from clinicalRole + new `app.is_admin`)
- Modify worker-constructed contexts: `src/app/api/webhooks/deepgram/route.ts:78`, `src/inngest/process-visit-recording.ts:57`
- Test: `tests/isolation/session-context-2d.test.ts`

**Interfaces:**
- Consumes: `ClinicalRole` from Task 2.
- Produces: `PracticeContext = { practiceId; memberId; isAdmin: boolean; clinicalRole: ClinicalRole; clerkUserId?; system?: true }`. `MemberRole` type is **removed**; import `ClinicalRole`/`MemberCaps` from `@/lib/auth/capabilities`.

- [ ] **Step 1: Update `PracticeContext` and `getPracticeContext`**

In `src/lib/auth/context.ts`: remove `export type MemberRole = ...`. Import `ClinicalRole` from `@/lib/auth/capabilities`. Change the type and the two constructors:

```ts
export type PracticeContext = {
  practiceId: string;
  memberId: string;
  isAdmin: boolean;
  clinicalRole: ClinicalRole;
  clerkUserId?: string;
  system?: true;
};

export function systemPracticeContext(practiceId: string): PracticeContext {
  return { practiceId, memberId: "", isAdmin: false, clinicalRole: "none", system: true };
}
```

In `getPracticeContext`, change the final return to read the new columns:

```ts
  return {
    practiceId: practice.id,
    memberId: member.id,
    isAdmin: member.isAdmin,
    clinicalRole: member.role as ClinicalRole, // DB column `role` holds the clinical function
    clerkUserId: userId,
  };
```

> Note (applies to every task): the DB column and Drizzle field stay named **`role`** and hold the clinical function (`physician|assistant|none`). The app-level vocabulary is `clinicalRole` (in `PracticeContext`/`MemberCaps`); the mapping is `clinicalRole ⇄ members.role`. Anywhere a code block below writes `clinicalRole:` inside a Drizzle `.values(...)`/`.set(...)`, use `role:` instead.

- [ ] **Step 2: Update the session variable setter**

In `src/lib/db/session.ts`, replace the `set_config` block (lines ~45-49) so it sets the clinical role into `app.member_role` and adds `app.is_admin`:

```ts
    await tx.execute(sql`
      SELECT set_config('app.practice_id', ${ctx.practiceId}, true),
             set_config('app.member_id', ${ctx.memberId}, true),
             set_config('app.member_role', ${ctx.clinicalRole}, true),
             set_config('app.is_admin', ${ctx.isAdmin ? "true" : "false"}, true)
    `);
```

- [ ] **Step 3: Update worker-constructed contexts**

In `src/app/api/webhooks/deepgram/route.ts:78` and `src/inngest/process-visit-recording.ts:57`, the inline context literals set `memberRole: "physician"`. Replace with:

```ts
    isAdmin: false,
    clinicalRole: "physician",
```
(Remove the `memberRole: "physician"` line in each.)

- [ ] **Step 4: Write the isolation test**

Create `tests/isolation/session-context-2d.test.ts` — seed a practice + an admin-only member (is_admin=true, clinical_role=none) and a physician; assert the admin, under their context, sees zero tier2 patients (no clinical access) while the physician sees their own:

```ts
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";

describe("session context 2D (live DB)", () => {
  it("pure admin sees no tier2 patients; physician sees own", async () => {
    const s = randomUUID().slice(0, 12);
    const [p] = await db1.insert(practices).values({
      clerkOrgId: `org_ctx_${s}`, name: "Cabinet Ctx", specialty: "cardiologie",
    }).returning({ id: practices.id });
    const [admin] = await db1.insert(members).values({
      practiceId: p.id, clerkUserId: `u_${s}_a`, isAdmin: true, clinicalRole: "none", displayName: "Admin",
    }).returning({ id: members.id });
    const [doc] = await db1.insert(members).values({
      practiceId: p.id, clerkUserId: `u_${s}_d`, isAdmin: false, clinicalRole: "physician",
      specialty: "cardiologie", displayName: "Dr X",
    }).returning({ id: members.id });

    const adminCtx = { practiceId: p.id, memberId: admin.id, isAdmin: true, clinicalRole: "none" as const };
    const docCtx = { practiceId: p.id, memberId: doc.id, isAdmin: false, clinicalRole: "physician" as const };

    // Physician registers a patient (created_by_practice_id = practice) then reads it.
    const patId = await runWithPracticeContext(docCtx, async (tx) => {
      const r = (await tx.execute(sql`
        insert into tier2.patients (full_name, phone, phone_hash, created_by_practice_id)
        values ('Pac Ctx', '+40700000000', md5('+40700000000'), ${p.id}) returning id`)) as unknown as { id: string }[];
      return r[0].id;
    });
    expect(patId).toBeTruthy();

    const adminSees = await runWithPracticeContext(adminCtx, async (tx) =>
      ((await tx.execute(sql`select count(*)::int n from tier2.patients where id=${patId}`)) as unknown as { n: number }[])[0].n);
    expect(adminSees).toBe(0); // pure admin: no clinical access
  });
});
```

- [ ] **Step 5: Run isolation test + typecheck**

Run: `npm run test:isolation -- session-context-2d` (Expected: PASS)
Run: `npx tsc --noEmit` (Expected: errors ONLY in files handled by later tasks — note them; they become the todo for Task 5. If any are in files not owned by a later task, fix here.)

- [ ] **Step 6: Commit**

```bash
git add src/lib/auth/context.ts src/lib/db/session.ts src/app/api/webhooks/deepgram/route.ts src/inngest/process-visit-recording.ts tests/isolation/session-context-2d.test.ts
git commit -m "refactor(auth): PracticeContext carries isAdmin + clinicalRole; session sets app.is_admin"
```

---

### Task 4: Sync — mirror admin from Clerk, preserve clinical_role

**Files:**
- Modify: `src/features/onboarding/server/sync.ts` (`ROLE_MAP`/`mapClerkRole` → admin flag; `upsertMember` writes `is_admin` + optional `clinical_role` from invite metadata)
- Test: `tests/unit/sync-roles.test.ts` (or extend the existing sync test if present)

**Interfaces:**
- Consumes: Clerk built-in role strings `org:admin` / `org:member`; invitation `publicMetadata.clinicalRole?: "physician"|"assistant"` and `specialty?`.
- Produces: `upsertMember` sets `is_admin = (clerkRole === "org:admin")`; sets `clinical_role`/`specialty` from invite metadata when present; **never downgrades** an existing member's `clinical_role` on a plain membership sync.

- [ ] **Step 1: Rewrite the role mapping**

In `src/features/onboarding/server/sync.ts`, replace `ROLE_MAP`/`mapClerkRole` with an admin predicate, and update `upsertMember` to write the two dimensions. Key rules: `is_admin` mirrors Clerk `org:admin`; `clinical_role` comes from invitation metadata on first join and is otherwise left untouched (so an in-app clinical change isn't clobbered by a later Clerk membership webhook). Show the full updated `upsertMember` body and the new helper:

```ts
export function isClerkAdmin(clerkRole: string): boolean {
  return clerkRole === "org:admin";
}
```

Update `upsertMember(params)` to accept `{ clerkOrgId, clerkUserId, clerkRole, displayName, clinicalRole?, specialty? }` and, in its upsert:
- On INSERT: `is_admin: isClerkAdmin(params.clerkRole)`, `clinical_role: params.clinicalRole ?? "none"`, `specialty: params.specialty ?? null`.
- On CONFLICT (existing member) DO UPDATE: set `is_admin`, `display_name`; set `clinical_role`/`specialty` **only if** `params.clinicalRole` is provided (invite path), else leave as-is.

(Preserve the existing `SELECT ... FOR UPDATE` / conflict-key structure in the file; only the column set changes.)

- [ ] **Step 2: Update callers of `upsertMember`**

`getPracticeContext` self-heal (`src/lib/auth/context.ts`) calls `upsertMember({ ... clerkRole: orgRole ?? "org:member" })` — this now yields `is_admin` correctly with `clinical_role` untouched/`none`; no signature break. The Clerk webhook (`src/app/api/webhooks/clerk/route.ts:80`) passes `clerkRole: data.role`; when the membership was created from an invitation carrying `publicMetadata.clinicalRole`/`specialty`, forward those into `upsertMember`. Read `node_modules/next/dist/docs/` only if the webhook route API is unclear.

- [ ] **Step 3: Write the unit test**

Create `tests/unit/sync-roles.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { isClerkAdmin } from "@/features/onboarding/server/sync";

describe("isClerkAdmin", () => {
  it("org:admin is admin", () => expect(isClerkAdmin("org:admin")).toBe(true));
  it("org:member is not admin", () => expect(isClerkAdmin("org:member")).toBe(false));
  it("unknown role is not admin", () => expect(isClerkAdmin("org:physician")).toBe(false));
});
```

- [ ] **Step 4: Run tests**

Run: `npm run test -- sync-roles` (Expected: PASS)

- [ ] **Step 5: Commit**

```bash
git add src/features/onboarding/server/sync.ts src/lib/auth/context.ts src/app/api/webhooks/clerk/route.ts tests/unit/sync-roles.test.ts
git commit -m "refactor(onboarding): sync mirrors is_admin from Clerk; clinical_role from invite metadata"
```

---

### Task 5: Refactor all authorization gates to capabilities

**Files:**
- Modify: `src/app/(practice)/layout.tsx:20-64` (caps from DB context, not Clerk `has()`)
- Modify: `src/app/(practice)/appointments/page.tsx:36`, `patients/page.tsx:17`, `patients/[id]/page.tsx:50,66`
- Modify: `src/features/scribe/server/actions.ts:52-58` (`requirePhysician`)
- Modify: `src/features/patients/server/actions.ts:47-51` (`requirePatientAccess`)
- Modify: `src/features/forms/guard.ts` (`canManageKind` takes caps), and its callers `src/app/(practice)/forms/page.tsx:21-22`, `src/features/forms/server/upload.ts:45,94`, `src/features/forms/server/actions.ts:229,289,359,398`
- Test: `tests/unit/forms-guard.test.ts` (update for new signature)

**Interfaces:**
- Consumes: `canClinical`, `isPhysician`, `canManage` from Task 2; `PracticeContext` from Task 3.
- Produces: `canManageKind(caps: MemberCaps, kind: FormKind): boolean`.

- [ ] **Step 1: Layout caps from the DB context**

In `src/app/(practice)/layout.tsx`, replace the Clerk-derived `clinical`/`manage`/`schedule` block with a `getPracticeContext()` call and the capability helpers:

```ts
import { getPracticeContext } from "@/lib/auth/context";
import { canClinical, canManage, canSchedule } from "@/lib/auth/capabilities";
// ... after the orgId guard:
const ctx = await getPracticeContext();
const caps: NavCaps = {
  clinical: canClinical(ctx),
  manage: canManage(ctx),
  schedule: canSchedule(ctx),
};
// OfflineManualNoteSync stays gated on `caps.clinical` (physicians only enforced server-side).
```
Remove the `CLINICAL_ROLES`/`MANAGE_ROLES` sets and `has`/`orgRole` usage in this file.

- [ ] **Step 2: Page gates**

- `appointments/page.tsx:36` and `patients/page.tsx:17`: change `if (ctx.memberRole === "admin")` → `if (!canClinical(ctx))`.
- `patients/[id]/page.tsx:50`: `if (!canClinical(ctx)) notFound();`; line 66 `const isPhysicianView = isPhysician(ctx);` (rename local, update usages).
- Import `canClinical`/`isPhysician` from `@/lib/auth/capabilities` in each.

- [ ] **Step 3: Server-action gates**

- `scribe/server/actions.ts` `requirePhysician`: `return isPhysician(ctx) ? ctx : null;`
- `patients/server/actions.ts` `requirePatientAccess`: `return canClinical(ctx) ? ctx : null;`

- [ ] **Step 4: Forms guard takes caps**

Rewrite `src/features/forms/guard.ts` `canManageKind`:

```ts
import type { MemberCaps } from "@/lib/auth/capabilities";
// physicians manage every kind; admins only non-clinical kinds; assistants none.
export function canManageKind(caps: MemberCaps, kind: FormKind): boolean {
  if (caps.clinicalRole === "physician") return true;
  if (caps.isAdmin) return NON_CLINICAL_KINDS.has(kind);
  return false;
}
```
Update every caller to pass `ctx` (the context is a `MemberCaps` superset) instead of `ctx.memberRole`: `forms/page.tsx:21-22`, `forms/server/upload.ts` (`canUpload`/`canManageKind`), `forms/server/actions.ts:229,289,359,398`. If `canUpload` also took `MemberRole`, give it the same caps treatment.

- [ ] **Step 5: Update forms-guard unit test**

Update `tests/unit/forms-guard.test.ts` to build caps objects: physician (`{isAdmin:false,clinicalRole:"physician"}`) manages all; admin (`{isAdmin:true,clinicalRole:"none"}`) manages only `consent`/`admin_doc`; assistant (`{isAdmin:false,clinicalRole:"assistant"}`) manages none.

- [ ] **Step 6: Typecheck + tests**

Run: `npx tsc --noEmit` (Expected: PASS — all `memberRole` references resolved)
Run: `npm run test -- forms-guard capabilities` (Expected: PASS)

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "refactor(auth): all page/action/nav gates derive from capabilities"
```

---

### Task 6: Server actions — declare physician, manage member roles

**Files:**
- Modify: `src/features/onboarding/server/actions.ts` (replace `requireOwner` with `requireAdmin`; add `declareSelfPhysician`, `setMemberClinicalRole`, `setMemberAdmin`; adapt `inviteTeamMember` to carry `clinicalRole`; update `getOnboarding` team shape + `physicianCount`)
- Modify: `src/features/onboarding/server/operational.ts:36-40,139` (`MANAGE_ROLES`/physician checks → capabilities)
- Test: `tests/isolation/member-management-actions.test.ts`

**Interfaces:**
- Consumes: `getPracticeContext`, `canManage`, `isPhysician`, `clerkClient`.
- Produces server actions returning the existing `{ ok, error }` union:
  - `declareSelfPhysician({ specialty }): Promise<Result>` — caller must be admin with `clinicalRole==='none'`; sets own `clinical_role='physician'` + specialty.
  - `setMemberClinicalRole({ memberId, clinicalRole, specialty? }): Promise<Result>` — admin-only; `physician` requires specialty.
  - `setMemberAdmin({ memberId, isAdmin }): Promise<Result>` — admin-only; enforces **last-admin guard**; bumps Clerk membership role `org:admin`↔`org:member`.

- [ ] **Step 1: Replace `requireOwner` with `requireAdmin`**

```ts
import { canManage } from "@/lib/auth/capabilities";
async function requireAdmin() {
  const [{ orgId }, ctx] = await Promise.all([auth(), getPracticeContext()]);
  if (!orgId || !canManage(ctx)) return { ctx: null, orgId: null } as const;
  return { ctx, orgId } as const;
}
```
Repoint `saveAccountStep`/`inviteTeamMember` to `requireAdmin`.

- [ ] **Step 2: Write the isolation test (failing)**

Create `tests/isolation/member-management-actions.test.ts` covering: (a) `setMemberClinicalRole` to physician without specialty → VALIDATION; (b) with specialty → member becomes physician; (c) `setMemberAdmin(false)` on the only admin → FORBIDDEN/last-admin; (d) `declareSelfPhysician` flips an admin to admin+physician. Drive them by seeding rows and calling the DB-facing core (factor the DB mutations into context-explicit helpers the test can call directly, mirroring the codebase's `*ForContext` pattern, since the Clerk `auth()` wrapper isn't available under vitest).

```ts
// Illustrative shape — assert the DB core helpers, not the Clerk wrapper:
import { setMemberClinicalRoleForContext, guardLastAdmin } from "@/features/onboarding/server/members";
// ... seed practice + two admins + one member, then:
// expect(await setMemberClinicalRoleForContext(adminCtx, { memberId, clinicalRole: "physician" })).toMatchObject({ ok: false, error: { code: "VALIDATION" } });
```

- [ ] **Step 3: Implement the member-management core + action wrappers**

Create `src/features/onboarding/server/members.ts` with context-explicit, testable cores:

```ts
import { and, eq, ne } from "drizzle-orm";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { members } from "@/lib/db/tier1/schema";
import type { ClinicalRole } from "@/lib/auth/capabilities";

type Result = { ok: true } | { ok: false; error: { code: string; message: string } };

export async function setMemberClinicalRoleForContext(
  ctx: PracticeContext,
  input: { memberId: string; clinicalRole: ClinicalRole; specialty?: string },
): Promise<Result> {
  if (input.clinicalRole === "physician" && !input.specialty) {
    return { ok: false, error: { code: "VALIDATION", message: "Specialitatea este obligatorie pentru medici." } };
  }
  await db1.update(members).set({
    clinicalRole: input.clinicalRole,
    specialty: input.clinicalRole === "physician" ? input.specialty! : null,
  }).where(and(eq(members.id, input.memberId), eq(members.practiceId, ctx.practiceId)));
  return { ok: true };
}

// Last-admin guard: block removing the final admin of a practice.
export async function setMemberAdminForContext(
  ctx: PracticeContext,
  input: { memberId: string; isAdmin: boolean },
): Promise<Result> {
  if (!input.isAdmin) {
    const others = await db1.query.members.findMany({
      where: and(eq(members.practiceId, ctx.practiceId), eq(members.isAdmin, true), ne(members.id, input.memberId)),
    });
    if (others.length === 0) {
      return { ok: false, error: { code: "FORBIDDEN", message: "Organizația trebuie să aibă cel puțin un administrator." } };
    }
  }
  await db1.update(members).set({ isAdmin: input.isAdmin })
    .where(and(eq(members.id, input.memberId), eq(members.practiceId, ctx.practiceId)));
  return { ok: true };
}
```

Then in `actions.ts`, thin wrappers: `declareSelfPhysician({ specialty })` calls `requireAdmin`, verifies `ctx.clinicalRole === "none"`, then `setMemberClinicalRoleForContext(ctx, { memberId: ctx.memberId, clinicalRole: "physician", specialty })`; `setMemberClinicalRole`/`setMemberAdmin` call `requireAdmin` then the core, and `setMemberAdmin` additionally calls Clerk `updateOrganizationMembership({ organizationId, userId, role })` to bump `org:admin`/`org:member` (best-effort try/catch, DB is truth).

- [ ] **Step 4: Adapt invite + getOnboarding + operational.ts**

- `inviteTeamMember`: keep the `role` input but map to `clinicalRole`/`isAdmin` intent; carry `publicMetadata: { clinicalRole, specialty }`; set the Clerk invite `role` to `org:admin` when the invite is for an admin, else `org:member`.
- `getOnboarding` team map: return `{ id, displayName, clinicalRole, isAdmin, specialty }`; `physicianCount = team.filter(m => m.clinicalRole === "physician").length`.
- `operational.ts`: `MANAGE_ROLES`/`orgRole` checks → `canManage(ctx)`; the `member.role !== "physician"` check (line 139) → `!isPhysician(...)` using the member's `clinicalRole`.

- [ ] **Step 5: Run tests + typecheck**

Run: `npm run test:isolation -- member-management-actions` (Expected: PASS)
Run: `npx tsc --noEmit` (Expected: PASS)

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat(onboarding): declare-self-physician + admin member-role management with last-admin guard"
```

---

### Task 7: Account page UI — two-dimension controls + declare dialog

**Files:**
- Modify: `src/app/(practice)/account/page.tsx` (member rows: Admin toggle + clinical-function select; declare-physician button)
- Create: `src/components/features/org/DeclarePhysicianDialog.tsx`
- Test: none new required (server logic covered in Task 6); manual verification steps below.

**Interfaces:**
- Consumes: the Task 6 server actions (`declareSelfPhysician`, `setMemberClinicalRole`, `setMemberAdmin`), the specialty list (`SPECIALTY_VALUES`), NM primitives.

- [ ] **Step 1: Build the declare dialog**

Create `src/components/features/org/DeclarePhysicianDialog.tsx` — a client component using `NMDialog`, `NMSelect` (specialty), `NMButton`. Copy (RO): title "Deveniți medic", body explaining the physician can create/sign clinical notes & prescriptions and takes clinical responsibility, a required specialty select, "Accept" (calls `declareSelfPhysician({ specialty })`, on `ok` refreshes via `router.refresh()`) and "Anulează".

- [ ] **Step 2: Rework the members list**

In `account/page.tsx`, replace the single-role `ROLE_OPTIONS`/`ROLE_BADGES`/`ROLE_LABELS` rendering with: per member, an **Admin** toggle (calls `setMemberAdmin`) and a **clinical function** `NMSelect` (`Medic`/`Asistent`/`Fără`, calls `setMemberClinicalRole`; choosing `Medic` prompts specialty). Show the declare-physician button (opening `DeclarePhysicianDialog`) when the current user is an admin with `clinicalRole==='none'`. Gate the whole management surface on the DB `manage` capability already threaded through the page (it currently uses `has({ permission })` — switch to reading the caps passed from the layout/context or fetch via a small server action).

- [ ] **Step 3: Verify build + lint**

Run: `npx tsc --noEmit` (Expected: PASS)
Run: `npm run lint` (Expected: PASS)

- [ ] **Step 4: Manual smoke (documented, not automated)**

Start dev (`npm run dev`), sign in as the founder, open **Organizație**: confirm the "Deveniți medic" button appears (you're admin/none), the dialog requires a specialty, and after accepting you gain the calendar/patients nav. Confirm you can change another member's clinical function and admin flag, and that removing the last admin is refused.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(account): two-dimension member controls + declare-physician dialog"
```

---

### Task 8: Mock-data seeder for Cabinet Dr. House

**Files:**
- Create: `scripts/seed-mock-data.ts`
- Modify: `package.json` (add `"seed:mock": "node --env-file=.env.local --import tsx scripts/seed-mock-data.ts"`)

**Interfaces:**
- Consumes: `db1`, the tier1/tier2 schemas, `runWithPracticeContext`/`runWithAuditedSystemContext`, the booking/patient helpers where convenient.

- [ ] **Step 1: Write the idempotent seeder**

Create `scripts/seed-mock-data.ts`. Behavior:
- Resolve the target practice by name **"Cabinet Dr. House"** (fail loudly if absent). Use a stable tag (e.g. patient phones under a reserved prefix, or a `mock_seed` marker in a JSONB/metadata field) so re-runs upsert and don't duplicate.
- Ensure the founder member (`clerk_user_id = user_3G6JjrZIGdrF0md9Gmc1vaQzdSJ`) is `is_admin=true, clinical_role='physician', specialty='cardiologie'` so clinical screens are visible.
- Seed: 2 physicians (incl. founder) + 1 assistant; ~40 patients (RO names, valid-shaped phones/CNP placeholders); visit types; appointments across the previous and next 2 weeks (mix of booked/completed/cancelled) via the appointment insert path; visits with confirmed notes + a prescription each for a subset; ~8 WhatsApp conversations in `tier2.conversations`; a handful of open + done `tier2.tasks`; 1–2 published form templates + versions.
- All tier2 writes run under the founder's physician context (so RLS-visible to them) or the audited system context for practice-scoped rows.
- Print a summary of rows created/updated per entity.

- [ ] **Step 2: Add the npm script**

In `package.json` scripts, add:
```json
"seed:mock": "node --env-file=.env.local --import tsx scripts/seed-mock-data.ts"
```

- [ ] **Step 3: Run it (twice) to prove idempotency**

Run: `npm run seed:mock` then `npm run seed:mock` again.
Expected: first run creates rows; second run reports upserts/no-ops, not duplicates (patient count stable).

- [ ] **Step 4: Smoke-verify visibility**

Query as the founder's physician context that patients/appointments/visits/tasks/conversations are non-zero for the practice (reuse the count pattern from earlier isolation tests).
Expected: every entity > 0.

- [ ] **Step 5: Commit**

```bash
git add scripts/seed-mock-data.ts package.json
git commit -m "feat(scripts): idempotent mock-data seeder for Cabinet Dr. House"
```

---

## Self-Review

**Spec coverage:**
- Two-dimensional model → Task 1 (schema) + Task 2 (caps). ✓
- DB source of truth / Clerk auth-only → Task 3 (context/session) + Task 4 (sync) + Task 5 (gates). ✓
- Creator = pure admin → Task 4 (sync writes is_admin, clinical none). ✓
- Declare-self-physician w/ specialty → Task 6 + Task 7. ✓
- Admin manages member roles + last-admin guard → Task 6 + Task 7. ✓
- Capability derivation replaces role strings → Task 2 + Task 5. ✓
- RLS reworked, "pure admin sees no PHI" invariant → Task 1 (tasks policy) + Task 3 (isolation test asserts it). ✓
- physician/assistant unchanged → no behavior change in caps for them (Task 2 tests). ✓
- Mock data for Cabinet Dr. House → Task 8. ✓
- Testing (unit + isolation + gates) → Tasks 1,2,3,4,5,6,8. ✓

**Placeholder scan:** Task 6 Step 2 test body and Task 7/8 UI/seeder are described with concrete-but-representative code because they wrap Clerk `auth()`/rich UI/large fixtures; the DB-facing cores they depend on (Task 6 `members.ts`) are fully specified. No `TBD`/`TODO`.

**Type consistency:** `MemberCaps`/`ClinicalRole` (Task 2) are the single shared vocabulary; `PracticeContext` (Task 3) is a `MemberCaps` superset so it passes directly to `canClinical`/`isPhysician`/`canManageKind`; `is_admin`/`clinical_role` column names match across migration (1), schema (1), context (3), sync (4), actions (6), seeder (8).

**Note on column naming (pre-flight decision):** The DB column stays **`role`** (holding `physician|assistant|none`) — NOT renamed — so `appointments.ts` and all existing `role:`-seed test files keep working untouched. Only `is_admin` is new and only the removed `'admin'` value changes meaning. The app-level name is `clinicalRole`, mapped to `members.role` in `context.ts`. After Task 5, `npx tsc --noEmit` must be clean.
