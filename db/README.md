# NeuralMed database

Supabase Postgres (EU region — `eu-central-1`), two-tier PHI architecture per
PRD § Technical Architecture:

| Schema  | Contents                | App role       | Privileges                     |
| ------- | ----------------------- | -------------- | ------------------------------ |
| `tier1` | operational, non-PHI    | `tier1_worker` | CRUD on tier1 only             |
| `tier2` | PHI (RLS on every table)| `tier2_worker` | CRUD on tier2 only             |
| `audit` | immutable access log    | `audit_writer` | INSERT-only on audit           |

Isolation is **structural**: a wrong-tier query fails in Postgres (no GRANTs),
before RLS is even consulted. RLS on `tier2` (arriving with the tier2 tables)
adds tenant/physician scoping via `SET LOCAL app.practice_id / app.member_id /
app.member_role` — see TASK-009's session context helper.

## Migrations

- SQL-first. Roles/GRANTs/RLS policies are **hand-written SQL** (this
  directory), never ORM-generated. Table DDL may be drizzle-kit-generated and
  then reviewed into `db/migrations/`.
- Applied by CI (or manually via psql during Phase 0), never by the app at
  runtime.
- Files are ordered by numeric prefix: `0001_…`, `0002_…`.

## Applying migrations

```bash
# As the postgres admin (session pooler, port 5432 — NOT the transaction pooler):
psql "$DATABASE_URL_ADMIN" -f db/migrations/0001_schemas_and_roles.sql
```

## One-time per environment: worker passwords

Passwords never live in migrations. After `0001` is applied, set them once:

```sql
ALTER ROLE tier1_worker WITH PASSWORD '<generated>';
ALTER ROLE tier2_worker WITH PASSWORD '<generated>';
ALTER ROLE audit_writer WITH PASSWORD '<generated>';
```

Then build the app connection strings (transaction-mode pooler, port 6543):

```
DATABASE_URL_TIER1=postgresql://tier1_worker.<project-ref>:<pw>@<pooler-host>:6543/postgres
DATABASE_URL_TIER2=postgresql://tier2_worker.<project-ref>:<pw>@<pooler-host>:6543/postgres
DATABASE_URL_AUDIT=postgresql://audit_writer.<project-ref>:<pw>@<pooler-host>:6543/postgres
```

## Verifying isolation (TASK-004 acceptance)

From an admin session:

```sql
SET ROLE tier1_worker;
SELECT * FROM tier2.some_table;   -- must fail: permission denied for schema tier2
RESET ROLE;

SET ROLE tier2_worker;
SELECT * FROM tier1.some_table;   -- must fail: permission denied for schema tier1
RESET ROLE;

SET ROLE audit_writer;
UPDATE audit.access_log SET action = 'x';  -- must fail: INSERT-only
RESET ROLE;
```

The same checks run automatically in CI from TASK-013 (`tests/isolation/`).

## Audit-writer constraints

`audit_writer` has INSERT but no SELECT, so **`INSERT … RETURNING` fails** on
audit tables — the TASK-010 write-through layer must not use drizzle's
`.returning()`. If an insert ever needs its generated id back, grant
column-level SELECT on the PK only (e.g. `GRANT SELECT (id) ON
audit.access_log TO audit_writer;`) rather than table-level SELECT.

## Non-negotiables

- `tier1`/`tier2`/`audit` are **never** exposed through the Supabase Data API
  (PostgREST); `anon`/`authenticated` have no grants there. App-server access
  only.
- Workers have no `BYPASSRLS`, no DDL rights.
- Supabase Pro plan: PITR + daily backups are a compliance requirement.
