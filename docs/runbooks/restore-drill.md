# Backup & restore drill (TASK-085)

**Rule (NFR Reliability): the restore path is tested before the first pilot
practice stores PHI.** A backup that has never been restored is a hope, not
a backup.

## What protects the data

| Layer | Mechanism | Where |
|---|---|---|
| Continuous | Supabase PITR (Pro plan; WAL, ~2-min RPO) | Supabase → Database → Backups |
| Daily | Supabase automated daily snapshots | same |
| Storage | `visit-recordings` bucket versioned by chunk; audio is durable **before** transcription starts (pipeline claim order) | Supabase Storage |
| Config | migrations `db/migrations/0001..NNNN` re-create schema + roles + RLS from scratch | git |

Both databases (tier1 + tier2) live in the same Supabase project — one PITR
restore covers both, INCLUDING the audit schema.

## Drill procedure (staging / a scratch project — never production)

1. **Record the target**: pick a restore point T (e.g. 10 minutes ago).
   Note current row counts as the comparison baseline:
   ```sql
   select 'tier1.practices', count(*) from tier1.practices
   union all select 'tier2.patients', count(*) from tier2.patients
   union all select 'tier2.visits',   count(*) from tier2.visits
   union all select 'audit.access_log', count(*) from audit.access_log;
   ```
2. **Restore**: Supabase Dashboard → Database → Backups → PITR → choose T →
   restore **to a new project** (never in-place for a drill). Start a timer.
3. **Verify** on the restored project:
   - [ ] the four counts match the baseline (minus post-T writes)
   - [ ] RLS still ENABLE+FORCE: `select relname, relforcerowsecurity from pg_class join pg_namespace n on n.oid=relnamespace where n.nspname='tier2' and relkind='r';` — every row `t`
   - [ ] worker roles exist and hold no BYPASSRLS: `select rolname, rolbypassrls from pg_roles where rolname in ('tier1_worker','tier2_worker');`
   - [ ] a spot-check read through the app pointed at the restored DB works
4. **Record timings** below. The RTO story we tell pilots must be measured,
   not guessed.

## Drill log

| Date | Restore point age | Wall-clock to restored+verified | Performed by | Notes |
|---|---|---|---|---|
| _pending — founder: run once before pilot PHI_ | | | | |

## Founder checklist

- [ ] Supabase Pro plan + PITR enabled on the production project
- [ ] Drill executed on a scratch project and logged above
- [ ] Repeat the drill after any major schema change (>5 migrations) and at
      least quarterly
