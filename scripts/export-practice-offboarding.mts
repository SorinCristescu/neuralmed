// Whole-practice offboarding export — W0 of the completion plan; the step-2
// package docs/runbooks/offboarding-export.md promises ("export first,
// never delete first").
//
// Assembles, per practice: tier1 (appointments, visit types, invoices, form
// templates + versions, members), tier2 under the admin connection
// (patients, visits, notes + amendments, prescriptions, intake responses,
// summaries, follow-ups, conversations, consents, transcripts), and the
// practice's audit slice. Output: a timestamped directory of JSON files +
// SHA-256 manifest. Audio (storage bucket prefix) is listed in the manifest
// as a separate step — bucket copy runs via the Supabase CLI, not here.
//
// OPERATOR script; every run writes its own audit row (practice.export).
//
// Run:
//   node --env-file=.env.local --import tsx scripts/export-practice-offboarding.mts \
//     --practice <practiceId> [--out exports/]

import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import postgres from "postgres";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function main() {
  const url = process.env.DATABASE_URL_ADMIN;
  if (!url) throw new Error("DATABASE_URL_ADMIN is not set");
  const practiceId = arg("practice");
  if (!practiceId || !UUID_RE.test(practiceId)) {
    console.error(
      "Usage: node --env-file=.env.local --import tsx scripts/export-practice-offboarding.mts --practice <uuid> [--out dir]",
    );
    process.exit(1);
  }

  const sql = postgres(url, { prepare: false });
  try {
    const [practice] = await sql<{ id: string; name: string }[]>`
      select id, name from tier1.practices where id = ${practiceId}
    `;
    if (!practice) throw new Error("practice not found");

    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const outDir = join(
      arg("out") ?? "exports",
      `practice-${practiceId.slice(0, 8)}-${stamp}`,
    );
    mkdirSync(outDir, { recursive: true });

    const sections: Record<string, readonly unknown[]> = {
      // tier1 — operational record
      practice: await sql`select * from tier1.practices where id = ${practiceId}`,
      members: await sql`select * from tier1.members where practice_id = ${practiceId}`,
      visit_types: await sql`select * from tier1.visit_types where practice_id = ${practiceId}`,
      appointments: await sql`select * from tier1.appointments where practice_id = ${practiceId}`,
      invoices: await sql`select * from tier1.invoices where practice_id = ${practiceId}`,
      form_templates: await sql`select * from tier1.form_templates where practice_id = ${practiceId}`,
      form_template_versions: await sql`
        select v.* from tier1.form_template_versions v
        join tier1.form_templates t on t.id = v.template_id
        where t.practice_id = ${practiceId}
      `,
      // tier2 — the clinical record (admin connection, cross-RLS by design)
      patients: await sql`select * from tier2.patients where created_by_practice_id = ${practiceId}`,
      consents: await sql`select * from tier2.consents where practice_id = ${practiceId}`,
      visits: await sql`select * from tier2.visits where practice_id = ${practiceId}`,
      notes: await sql`
        select n.* from tier2.notes n
        join tier2.visits v on v.id = n.visit_id
        where v.practice_id = ${practiceId}
      `,
      note_amendments: await sql`
        select * from tier2.note_amendments where practice_id = ${practiceId}
      `,
      prescriptions: await sql`select * from tier2.prescriptions where practice_id = ${practiceId}`,
      // W5: the medication lines are ROWS (tier2.prescription_line), not a
      // jsonb column on the parent — see export-patient-record.mts.
      prescription_lines: await sql`
        select * from tier2.prescription_line where practice_id = ${practiceId}
        order by prescription_id, line_no
      `,
      intake_responses: await sql`select * from tier2.intake_responses where practice_id = ${practiceId}`,
      visit_summaries: await sql`
        select s.* from tier2.visit_summaries s
        join tier2.visits v on v.id = s.visit_id
        where v.practice_id = ${practiceId}
      `,
      followups: await sql`select * from tier2.followups where practice_id = ${practiceId}`,
      conversations: await sql`select * from tier2.conversations where practice_id = ${practiceId}`,
      transcripts: await sql`
        select t.* from tier2.transcripts t
        join tier2.visits v on v.id = t.visit_id
        where v.practice_id = ${practiceId}
      `,
      tasks: await sql`select * from tier2.tasks where practice_id = ${practiceId}`,
      // accountability record
      audit_slice: await sql`
        select * from audit.access_log
        where practice_id = ${practiceId} order by at
      `,
    };

    const manifest: { file: string; rows: number; sha256: string }[] = [];
    for (const [name, rows] of Object.entries(sections)) {
      const file = `${name}.json`;
      const body = JSON.stringify(rows, null, 2);
      writeFileSync(join(outDir, file), body);
      manifest.push({
        file,
        rows: rows.length,
        sha256: createHash("sha256").update(body).digest("hex"),
      });
    }
    writeFileSync(
      join(outDir, "MANIFEST.json"),
      JSON.stringify(
        {
          kind: "practice-offboarding-export",
          practiceId,
          practiceName: practice.name,
          generatedAt: new Date().toISOString(),
          audioStep:
            `Consultation audio: copy the storage prefix visit-recordings/${practiceId}/ ` +
            "via the Supabase CLI and add its checksum here before handover.",
          files: manifest,
        },
        null,
        2,
      ),
    );

    await sql`
      insert into audit.access_log
        (actor_clerk_id, practice_id, action, resource_table)
      values ('operator:export-script', ${practiceId}, 'practice.export', 'tier2.*')
    `;

    console.log(`Export written to ${outDir}`);
    for (const m of manifest) console.log(`  ${m.rows}\t${m.file}`);
    console.log(
      "Next (runbook step 3): checksum verification, authenticated delivery, written receipt.",
    );
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
