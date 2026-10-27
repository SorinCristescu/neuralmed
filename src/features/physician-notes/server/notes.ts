import "server-only";

import { sql } from "drizzle-orm";

import { cleanNote } from "@/features/physician-notes/notes";
import { patientAccountsEnabled } from "@/features/portal/patient-accounts";
import { requestRecordNews, type RecordNews } from "@/features/portal/server/record-news";
import { isPhysician } from "@/lib/auth/capabilities";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";

// The cabinet's side of the Note de la medic (ticket #92, 0127). Only a Medic
// sends one, as themselves, to a Pacient the cabinet sees; the database
// refuses anything else. A Notă is sent once and never edited. The patient
// finds it in the portal's Fișa and is told by e-mail and push, without a
// word of it.
//
// It exists only with the patient portal (PATIENT_ACCOUNTS_ENABLED=1): with
// the portal off there is nowhere for the patient to read it.

export type PhysicianNote = { id: string; body: string; source: "record" | "assistant"; createdAt: string };

export type SendNoteResult = { ok: true; noteId: string } | { ok: false; error: "forbidden" | "off" | "invalid" | "not_found" };

export async function sendPhysicianNoteForContext(
  ctx: PracticeContext,
  input: { patientId: string; body: unknown; source: PhysicianNote["source"] },
  deps: { enabled?: boolean; announce?: (news: RecordNews) => Promise<void> } = {},
): Promise<SendNoteResult> {
  if (!isPhysician(ctx)) return { ok: false, error: "forbidden" };
  if (!(deps.enabled ?? patientAccountsEnabled())) return { ok: false, error: "off" };
  const body = cleanNote(input.body);
  if (!body) return { ok: false, error: "invalid" };

  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "physician_note.write", resourceTable: "tier2.physician_notes", patientId: input.patientId },
    (tx) =>
      tx.execute(sql`
        insert into tier2.physician_notes (practice_id, patient_id, physician_id, body, source)
        values (${ctx.practiceId}, ${input.patientId}, ${ctx.memberId}, ${body}, ${input.source})
        returning id
      `),
  ).catch(() => [] as unknown);
  const id = (rows as { id: string }[])[0]?.id;
  // A Pacient the cabinet does not see, or not a Pacient at all: refused alike.
  if (!id) return { ok: false, error: "not_found" };

  await (deps.announce ?? requestRecordNews)({ practiceId: ctx.practiceId, patientId: input.patientId, kind: "note" });
  return { ok: true, noteId: id };
}

/** The notes this Medic sent the Pacient, newest first. */
export async function listPhysicianNotesForContext(ctx: PracticeContext, patientId: string): Promise<PhysicianNote[]> {
  if (!isPhysician(ctx)) return [];
  const rows = (await runWithAuditedPracticeContext(
    ctx,
    { action: "physician_note.read", resourceTable: "tier2.physician_notes", patientId },
    (tx) =>
      tx.execute(sql`
        select id, body, source, created_at from tier2.physician_notes
         where patient_id = ${patientId}
         order by created_at desc
      `),
  )) as unknown as { id: string; body: string; source: PhysicianNote["source"]; created_at: string | Date }[];
  return rows.map((r) => ({ id: r.id, body: r.body, source: r.source, createdAt: new Date(r.created_at).toISOString() }));
}
