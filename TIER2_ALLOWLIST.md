# Tier-2 (PHI) client import allowlist

Only the files listed below may import `src/lib/db/tier2/client.ts` (or
anything under `src/lib/db/tier2/`). The `neuralmed/tier2-import-boundary`
rule in `eslint.config.mjs` reads this file at lint time and fails the build
for any other importer.

Adding a file here is a security-review event: the entry must come with a
PR explaining why the file needs raw tier2 access instead of going through
the session context helper (`withPracticeContext`, TASK-009).

## Allowlist

- src/lib/db/session.ts
- scripts/db-smoke.ts
- tests/isolation/tier.test.ts
- tests/isolation/tenant.test.ts
