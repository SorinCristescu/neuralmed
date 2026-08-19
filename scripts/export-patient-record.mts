// One-patient GDPR export (Art. 15 access / Art. 20 portability) — W0 of
// the completion plan; the tooling docs/runbooks/gdpr-requests.md promises.
//
// "Same shape as the offboarding package but filtered to one patient":
// tier2 rows by patient_id, tier1 appointments by patient_ref, the
// patient's audit slice. Output: a timestamped directory of JSON files +
// SHA-256 checksums manifest. PHI stays on the operator's machine — nothing
// leaves this process.
//
// This is an OPERATOR script (admin connection, cross-RLS by design), never
// an in-app button. Every run WRITES ITS OWN AUDIT ROW (action
// 'patient.export') so the export itself appears in the accountability
// record it exports.
//
// Run:
//   node --env-file=.env.local --import tsx scripts/export-patient-record.mts \
//     --practice <practiceId> --patient <patientId> [--out exports/]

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
  const patientId = arg("patient");
  if (!practiceId || !UUID_RE.test(practiceId) || !patientId || !UUID_RE.test(patientId)) {
    console.error(
      "Usage: node --env-file=.env.local --import tsx scripts/export-patient-record.mts --practice <uuid> --patient <uuid> [--out dir]",
    );
    process.exit(1);
  }

  const sql = postgres(url, { prepare: false });
  try {
    // The patient must belong to the named practice — a wrong pairing must
    // export nothing, loudly.
    const [patient] = await sql<{ id: string; full_name: string }[]>`
      select id, full_name from tier2.patients
      where id = ${patientId} and created_by_practice_id = ${practiceId}
    `;
    if (!patient) {
      throw new Error(
        "patient not found in that practice — check --practice/--patient pairing",
      );
    }

    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const outDir = join(
      arg("out") ?? "exports",
      `patient-${patientId.slice(0, 8)}-${stamp}`,
    );
    mkdirSync(outDir, { recursive: true });

    // Every section: name → rows. tier2 by patient_id; tier1 appointments
    // by patient_ref; audit by patient_id (their accountability slice).
    const sections: Record<string, readonly unknown[]> = {
      patient: await sql`
        select * from tier2.patients where id = ${patientId}
      `,
      consents: await sql`
        select * from tier2.consents
        where patient_id = ${patientId} and practice_id = ${practiceId}
      `,
      appointments: await sql`
        select * from tier1.appointments
        where patient_ref = ${patientId} and practice_id = ${practiceId}
      `,
      visits: await sql`
        select * from tier2.visits
        where patient_id = ${patientId} and practice_id = ${practiceId}
      `,
      notes: await sql`
        select n.* from tier2.notes n
        join tier2.visits v on v.id = n.visit_id
        where n.patient_id = ${patientId} and v.practice_id = ${practiceId}
      `,
      note_amendments: await sql`
        select * from tier2.note_amendments
        where patient_id = ${patientId} and practice_id = ${practiceId}
      `,
      prescriptions: await sql`
        select * from tier2.prescriptions
        where patient_id = ${patientId} and practice_id = ${practiceId}
      `,
      // W5: the medication lines are ROWS (tier2.prescription_line), not a
      // jsonb column on the parent. Omitting this table would silently empty
      // the medication history from an Art. 20 portability export while the
      // export still looked complete.
      prescription_lines: await sql`
        select * from tier2.prescription_line
        where patient_id = ${patientId} and practice_id = ${practiceId}
        order by prescription_id, line_no
      `,
      // intake_responses carry no patient_id — resolve via the patient's
      // appointments (admin connection may cross-schema join).
      intake_responses: await sql`
        select ir.* from tier2.intake_responses ir
        join tier1.appointments a on a.id = ir.appointment_ref
        where a.patient_ref = ${patientId} and ir.practice_id = ${practiceId}
      `,
      visit_summaries: await sql`
        select s.* from tier2.visit_summaries s
        join tier2.visits v on v.id = s.visit_id
        where v.patient_id = ${patientId} and v.practice_id = ${practiceId}
      `,
      followups: await sql`
        select * from tier2.followups
        where patient_id = ${patientId} and practice_id = ${practiceId}
      `,
      transcripts: await sql`
        select t.* from tier2.transcripts t
        join tier2.visits v on v.id = t.visit_id
        where v.patient_id = ${patientId} and v.practice_id = ${practiceId}
      `,
      audit_slice: await sql`
        select * from audit.access_log
        where patient_id = ${patientId} and practice_id = ${practiceId}
        order by at
      `,
    };

    // Conversations are keyed by phone, not patient_id — include threads
    // matching the patient's stored phone (practice judgment on whether
    // they form part of the record, per the runbook).
    const [{ phone }] = await sql<{ phone: string | null }[]>`
      select phone from tier2.patients where id = ${patientId}
    `;
    sections.conversations = phone
      ? await sql`
          select * from tier2.conversations
          where practice_id = ${practiceId} and patient_phone = ${phone}
        `
      : [];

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
          kind: "gdpr-patient-export",
          practiceId,
          patientId,
          generatedAt: new Date().toISOString(),
          note: "Audio recordings (storage bucket) are exported separately per the runbook when requested.",
          files: manifest,
        },
        null,
        2,
      ),
    );

    // The export itself is an access event — record it.
    await sql`
      insert into audit.access_log
        (actor_clerk_id, practice_id, action, patient_id, resource_table)
      values ('operator:export-script', ${practiceId}, 'patient.export',
              ${patientId}, 'tier2.*')
    `;

    console.log(`Export written to ${outDir}`);
    for (const m of manifest) console.log(`  ${m.rows}\t${m.file}`);
    console.log("Verify checksums against MANIFEST.json before handover.");
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
