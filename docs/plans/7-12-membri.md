# 7.12 Membri: Activ/Suspendat, Rol clinic informativ, Admin temporar

> **Stare (2 noiembrie 2026):** livrat — #236, #239.

Ticket #178. Plan: `docs/plans/etapa-7.md` § 7.12.

## Today

- `tier1.members`: `role` (clinical function), `is_admin`, `specialty`. No status, no expiry.
- `is_admin` mirrors the Clerk role `org:admin` / `org:member`. `setMemberAdmin` writes the DB first, then updates Clerk (best-effort). The membership webhook rewrites `is_admin` from the Clerk role.
- The titular is the Clerk `org:owner` (the `owner` persona in the demo). They cannot be removed.
- Organizație › Membri: every row has a „Rol clinic” select and an „Admin” checkbox that save immediately. Status is always „Activ”.

## Migration 01xx_member_status.sql

```sql
ALTER TABLE tier1.members
  ADD COLUMN status VARCHAR(12) NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'suspended')),
  ADD COLUMN suspended_at TIMESTAMPTZ,
  ADD COLUMN admin_until TIMESTAMPTZ;   -- NULL = permanent admin
```

Additive and idempotent (`IF NOT EXISTS`). Applied to the demo, then to production.

## Suspension

- `getPracticeContext` (and the demo persona context) refuses a suspended member with a typed `MemberSuspendedError`.
  - The `(practice)` layout catches it and shows the „Accesul la acest cabinet este suspendat” screen, with the cabinet switcher and „Ieșiți din cont”.
  - Server actions and API routes fail closed.
- `suspendMember` / `reactivateMember` (admin only):
  - refused for the titular and for one's own account;
  - refused for the last active admin;
  - after the DB update, revoke the user's active Clerk sessions (best-effort; skipped in the demo).
- Revoking signs the person out of every cabinet they belong to. They can sign back in to the others; this one stays closed until reactivation.
- Open drafts do not block suspension, because it is reversible. Removal keeps its existing guard.

## Admin temporar

- A temporary admin has `is_admin = true` and `admin_until = <date>`.
- Effective admin = `is_admin AND (admin_until IS NULL OR admin_until > now())`. It is computed in `getPracticeContext`, so a lapsed admin loses their rights at once, even before the nightly job or a late Clerk webhook.
- Inngest cron `expire-temporary-admins` (daily, 01:00 Europe/Bucharest):
  - sets `is_admin = false`, `admin_until = NULL`;
  - sets the Clerk role to `org:member`.
- The change rules keep at least one permanent, active admin in every cabinet (a last permanent admin cannot be made temporary, demoted or suspended), so expiry never leaves a cabinet without one.

## Organizație › Membri

- Columns: Membru · Rol clinic · Admin · Status · actions.
  - **Rol clinic** is text: „Medic · Cardiologie”, „Asistent”, „Recepționer”, „—”.
  - **Admin** is text: „Da”, „Până la 12.11.2026” or „—”.
  - **Status:** „Activ” / „Suspendat” / „În așteptare” for invitations.
- „Modifică” (admins only) opens one dialog with:
  - Rol clinic + Specialitate (specialty required for a physician);
  - Administrator ☐ + Temporar, până la [dată] (date in the future);
  - Acces: Activ / Suspendat. Hidden for the titular and one's own row, with a hint explaining why.
  - „Salvează” sends only the fields that changed. „Suspendat” asks for confirmation inside the dialog: „X nu va mai putea intra în cabinet până la reactivare.”
- Non-admins see the text columns without „Modifică”.

## Demo

Same behaviour, without Clerk calls.
- The `owner` persona cannot be suspended, so the visitor can always switch back to it.
- Suspending the doctor persona shows the suspended screen when the visitor switches to it. Demo reset clears it.

## Tests (TDD, through the module interfaces)

- `members.ts` cores:
  - suspend/reactivate guards (titular, self, last admin, non-admin caller);
  - temporary admin with a past date refused;
  - effective-admin computation.
- `getPracticeContext` path: a suspended member is refused, and a lapsed temporary admin is not an admin.
- The expiry job: demotes the lapsed admins, leaves the permanent ones, keeps the last admin.
- The demo seed builder still matches the schema.

## Decided (2026-11-02)

1. **Seats:** a suspended physician still counts as a paid seat. To stop paying for one, remove them.
2. **Agenda:** a suspended physician is offered for no NEW booking: slot engine, Recepția AI (providers + prompt staff), portal / patient app, staff booking and moves onto them are refused. Their existing appointments stay on the agenda and can still be moved in time.
