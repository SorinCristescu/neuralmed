import postgres from "postgres";

// Prune test/e2e practices, keeping an explicit allow-list.
//
// WHY A SCRIPT AND NOT A ONE-LINER: tier1 cascades but TIER2 DOES NOT. The
// tier separation means tier2 tables carry practice_id with NO foreign key to
// tier1.practices, so deleting a practice leaves its patients, visits, notes,
// prescriptions and conversations orphaned — invisible to the app and
// impossible to attribute later. Every tier2 table has to be cleared
// explicitly, in FK order, inside one transaction.
//
// Usage:
//   node --env-file=.env.local --import tsx scripts/prune-test-practices.ts          # dry run
//   node --env-file=.env.local --import tsx scripts/prune-test-practices.ts --apply  # execute

const KEEP_CLERK_ORG_IDS = [
  "org_3G6MokCrUmOnjKfXCD0hma4ZLjf", // Cabinet Dr. House
  "org_3G7lXTCGf1sZL1VuyCkex2y7GGM", // Cabinet Dr. Popescu Liviu
  "org_3G6dP1k6qyeaRDJJGXnWf7BJOC5", // Cabinet Dr. House 2
  "test:reception", // Cabinet Test Recepție — Platformă → Configurare recepție
];

// CLINICAL RECORDS ARE NOT DELETED. tier2.notes, note_amendments and
// prescriptions carry `_immutable` DELETE triggers implementing Law 95/2006
// record integrity; removing them would mean switching a compliance control
// off. They stay, orphaned, referencing practices that no longer exist.
//
// That choice propagates: notes and note_amendments hold NO ACTION foreign
// keys to visits and patients, so those rows must survive too or the delete
// fails on the constraint. Hence visits are pruned only where no surviving
// clinical record points at them, and patients are left entirely alone (they
// are shareable across practices anyway — no single practice owns one).
//
// Children before parents.
const TIER2_TABLES = [
  "note_drafts",
  "transcripts",
  "recordings",
  "visit_summaries",
  "referral_letters",
  "lab_results",
  "intake_responses",
  "consents",
  "followups",
  "conversations",
  "tasks",
  "rls_canary",
];

const apply = process.argv.includes("--apply");

const url = process.env.DATABASE_URL_ADMIN;
if (!url) {
  console.error("DATABASE_URL_ADMIN is not set (add it to .env.local).");
  process.exit(1);
}
const sql = postgres(url, { ssl: "require", max: 1, idle_timeout: 10 });

async function main() {
  const keep = (await sql`
    select id, name, clerk_org_id from tier1.practices
    where clerk_org_id in ${sql(KEEP_CLERK_ORG_IDS)}
  `) as unknown as { id: string; name: string; clerk_org_id: string }[];

  if (keep.length !== KEEP_CLERK_ORG_IDS.length) {
    // Refuse rather than delete against a partially-matched allow-list — a
    // typo in one id would otherwise silently delete a practice we meant to
    // keep.
    console.error(
      `Allow-list mismatch: expected ${KEEP_CLERK_ORG_IDS.length} practices, matched ${keep.length}.`,
    );
    console.error("Matched:", keep.map((k) => k.name).join(", ") || "(none)");
    process.exit(1);
  }

  const keepIds = keep.map((k) => k.id);
  const doomed = (await sql`
    select id, name from tier1.practices where id not in ${sql(keepIds)}
  `) as unknown as { id: string; name: string }[];

  console.log("KEEP:");
  for (const k of keep) console.log(`  ✓ ${k.name}  (${k.clerk_org_id})`);
  console.log(`\nDELETE: ${doomed.length} practices`);

  const [counts] = (await sql`
    select
      (select count(*)::int from tier1.appointments where practice_id not in ${sql(keepIds)}) appts,
      (select count(*)::int from tier1.members       where practice_id not in ${sql(keepIds)}) members,
      (select count(*)::int from tier2.visits        where practice_id not in ${sql(keepIds)}) visits,
      (select count(*)::int from tier2.conversations where practice_id not in ${sql(keepIds)}) convos
  `) as unknown as { appts: number; members: number; visits: number; convos: number }[];
  console.log(
    `  cascades: ${counts.appts} appointments, ${counts.members} members, ` +
      `${counts.visits} visits, ${counts.convos} conversations`,
  );

  if (!apply) {
    console.log("\nDRY RUN — nothing deleted. Re-run with --apply to execute.");
    await sql.end({ timeout: 5 });
    return;
  }

  await sql.begin(async (tx) => {
    // tier2 first and explicitly: no FK means no cascade would reach these.
    for (const table of TIER2_TABLES) {
      const res = await tx.unsafe(
        `delete from tier2.${table} where practice_id not in (${keepIds
          .map((_, i) => `$${i + 1}`)
          .join(",")})`,
        keepIds,
      );
      if (res.count) console.log(`  tier2.${table}: ${res.count}`);
    }

    // Visits: only those no retained clinical record still points at. A visit
    // referenced by a kept note or amendment must stay, or the NO ACTION
    // foreign key rejects the delete.
    const visits = await tx.unsafe(
      `delete from tier2.visits v
        where v.practice_id not in (${keepIds.map((_, i) => `$${i + 1}`).join(",")})
          and not exists (select 1 from tier2.notes n            where n.visit_id = v.id)
          and not exists (select 1 from tier2.note_amendments a  where a.visit_id = v.id)`,
      keepIds,
    );
    if (visits.count) console.log(`  tier2.visits: ${visits.count}`);

    // tier2.patients is deliberately untouched: retained notes and
    // prescriptions reference them, and a patient may legitimately be shared
    // with a surviving practice.

    // tier1 last — its FKs cascade the rest.
    const gone = await tx.unsafe(
      `delete from tier1.practices where id not in (${keepIds
        .map((_, i) => `$${i + 1}`)
        .join(",")})`,
      keepIds,
    );
    console.log(`  tier1.practices: ${gone.count}`);
  });

  const [after] = (await sql`
    select count(*)::int practices,
      (select count(*)::int from tier1.appointments) appts,
      (select count(*)::int from tier1.members) members,
      (select count(*)::int from tier1.medicines) medicines
    from tier1.practices
  `) as unknown as {
    practices: number;
    appts: number;
    members: number;
    medicines: number;
  }[];
  console.log(
    `\nAFTER: ${after.practices} practices, ${after.appts} appointments, ` +
      `${after.members} members, ${after.medicines} medicines (global, untouched)`,
  );
  await sql.end({ timeout: 5 });
}

main().catch((err) => {
  console.error("FAILED:", err instanceof Error ? err.message : err);
  process.exit(1);
});
