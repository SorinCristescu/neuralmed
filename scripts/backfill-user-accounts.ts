// One-time backfill: project every existing tier2 patient's NON-MEDICAL fields
// (full_name / email / phone) into the tier1 user_accounts directory so the
// Platform HQ "Utilizatori" view is populated from day one.
//
// This is the ONLY code that reads tier2 — a one-shot migration, run manually
// via the admin (postgres) connection which can read across practices. Platform
// RUNTIME code never touches tier2. It copies name/email/phone ONLY — never
// CNP, date_of_birth, or any clinical data. Idempotent on patient_ref, so it is
// safe to re-run.
//
// Run: npm run backfill:user-accounts   (node --env-file=.env.local --import tsx)

import postgres from "postgres";

async function main() {
  const url = process.env.DATABASE_URL_ADMIN;
  if (!url) throw new Error("DATABASE_URL_ADMIN is not set");

  const sql = postgres(url, { prepare: false });
  try {
    const [{ count: patientCount }] = await sql<{ count: number }[]>`
      select count(*)::int as count from tier2.patients
    `;
    const [{ count: before }] = await sql<{ count: number }[]>`
      select count(*)::int as count from tier1.user_accounts
    `;

    // Only non-medical columns are selected — CNP / date_of_birth / clinical
    // data are never read into tier1.
    const inserted = await sql<{ id: string }[]>`
      insert into tier1.user_accounts (patient_ref, full_name, email, phone, status)
      select id, full_name, email, phone, 'active'
      from tier2.patients
      on conflict (patient_ref) where patient_ref is not null do nothing
      returning id
    `;

    const [{ count: after }] = await sql<{ count: number }[]>`
      select count(*)::int as count from tier1.user_accounts
    `;

    console.log(`tier2.patients:            ${patientCount}`);
    console.log(`user_accounts before:      ${before}`);
    console.log(`inserted this run:         ${inserted.length}`);
    console.log(`user_accounts after:       ${after}`);
    if (after < patientCount) {
      console.warn(
        `note: ${patientCount - after} patient(s) have no account row — investigate if unexpected.`,
      );
    }
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
