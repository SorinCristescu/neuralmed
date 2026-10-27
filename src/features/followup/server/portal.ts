import "server-only";

import { inArray } from "drizzle-orm";
import { sql } from "drizzle-orm";

import { parseFormSchema, type FormSchema } from "@/features/forms/schema";
import { submittedValues } from "@/features/forms/server/submit";
import { listPortalFamily } from "@/features/portal/server/practices";
import { inngest } from "@/inngest/client";
import { systemPracticeContext } from "@/lib/auth/context";
import { logAccess, type AuditAction } from "@/lib/db/audit/log";
import { runWithPracticeContext, type PatientPortalContext, type Tier2Tx } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { formTemplateVersions, members } from "@/lib/db/tier1/schema";

// The follow-up in the portal (ticket #93): the questionnaire the Medic
// scheduled, answered by any account that sees the Pacient. The answer goes
// into tier2.followups exactly as the WhatsApp reply did (status 'responded',
// response) and emits `followup.responded`, so the classification and the
// Medic's tasks stay what they were (classify-followup-response.ts).
//
// ⚠️ tier2.followups has no portal policy: since 0033 only the treating
// Medic and the member-less system context read it, and only the system
// context writes it. Rather than widen that table to the portal, this module
// is the boundary: the Pacienți come from the account's own verified links
// (listPortalFamily), only their follow-ups at their own cabinets are read,
// and every read and write is audited under the ACCOUNT, not "system".

export type PortalFollowup = {
  id: string;
  patientId: string;
  personName: string;
  practiceId: string;
  practiceName: string;
  physicianName: string;
  sentAt: string; // ISO
  title: string;
  schema: FormSchema;
};

type Row = { id: string; patient_id: string; physician_id: string; template_version_id: string; sent_at: string | Date };

/** The cabinet's member-less context, audited as the account that acts. */
async function asAccountAt<T>(
  ctx: PatientPortalContext,
  practiceId: string,
  audit: { action: AuditAction; patientId?: string; resourceId?: string },
  fn: (tx: Tier2Tx) => Promise<T>,
): Promise<T> {
  await logAccess({ actorClerkId: ctx.clerkUserId, practiceId, resourceTable: "tier2.followups", ...audit });
  return runWithPracticeContext(systemPracticeContext(practiceId), fn);
}

/** The follow-ups waiting for an answer, for every Pacient of the account. */
export async function portalFollowupsDue(ctx: PatientPortalContext): Promise<PortalFollowup[]> {
  const family = await listPortalFamily(ctx);
  // Each cabinet, with the account's Pacienți who attend it.
  const byPractice = new Map<string, { name: string; people: Map<string, string> }>();
  for (const person of family) {
    for (const practice of person.practices) {
      const entry = byPractice.get(practice.id) ?? { name: practice.name, people: new Map<string, string>() };
      entry.people.set(person.id, person.fullName);
      byPractice.set(practice.id, entry);
    }
  }

  const found: (Row & { practiceId: string; practiceName: string; personName: string })[] = [];
  for (const [practiceId, { name, people }] of byPractice) {
    const ids = [...people.keys()];
    const rows = (await asAccountAt(ctx, practiceId, { action: "portal_followup.read" }, (tx) =>
      tx.execute(sql`
        select id, patient_id, physician_id, template_version_id, sent_at
          from tier2.followups
         where practice_id = ${practiceId}
           and patient_id in (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)})
           and status = 'sent'
         order by sent_at desc
      `),
    )) as unknown as Row[];
    for (const r of rows) found.push({ ...r, practiceId, practiceName: name, personName: people.get(r.patient_id) ?? "" });
  }
  if (found.length === 0) return [];

  const versions = await db1
    .select({ id: formTemplateVersions.id, schema: formTemplateVersions.schema })
    .from(formTemplateVersions)
    .where(inArray(formTemplateVersions.id, [...new Set(found.map((f) => f.template_version_id))]));
  const schemas = new Map(versions.flatMap((v) => {
    const parsed = parseFormSchema(v.schema);
    return parsed.success ? [[v.id, parsed.data] as const] : [];
  }));
  const doctors = await db1
    .select({ id: members.id, name: members.displayName })
    .from(members)
    .where(inArray(members.id, [...new Set(found.map((f) => f.physician_id))]));
  const doctor = new Map(doctors.map((d) => [d.id, d.name]));

  return found.flatMap((f) => {
    const schema = schemas.get(f.template_version_id);
    if (!schema) return [];
    return [
      {
        id: f.id,
        patientId: f.patient_id,
        personName: f.personName,
        practiceId: f.practiceId,
        practiceName: f.practiceName,
        physicianName: doctor.get(f.physician_id) ?? "Medicul dumneavoastră",
        sentAt: new Date(f.sent_at).toISOString(),
        title: schema.title,
        schema,
      },
    ];
  });
}

/** One follow-up waiting for this account's answer; null otherwise. */
export async function getPortalFollowup(ctx: PatientPortalContext, followupId: string): Promise<PortalFollowup | null> {
  return (await portalFollowupsDue(ctx)).find((f) => f.id === followupId) ?? null;
}

export type FollowupAnswerResult = { ok: true } | { ok: false; error: "not_found" | "invalid" };

/**
 * The account answers. The answer is stored, the follow-up becomes
 * 'responded' (once: a second answer finds it no longer 'sent'), and
 * `followup.responded` goes to the classification.
 */
export async function answerPortalFollowup(
  ctx: PatientPortalContext,
  input: { followupId: string; values: unknown },
  deps: { emit?: (event: { name: "followup.responded"; data: { followupId: string; practiceId: string } }) => Promise<unknown> } = {},
): Promise<FollowupAnswerResult> {
  const followup = await getPortalFollowup(ctx, input.followupId);
  if (!followup) return { ok: false, error: "not_found" };
  const answers = submittedValues(followup.schema, input.values);
  if (!answers) return { ok: false, error: "invalid" };

  const updated = (await asAccountAt(
    ctx,
    followup.practiceId,
    { action: "portal_followup.write", patientId: followup.patientId, resourceId: followup.id },
    (tx) =>
      tx.execute(sql`
        update tier2.followups
           set response = ${JSON.stringify({ answers, via: "portal" })}::jsonb, status = 'responded'
         where id = ${followup.id} and status = 'sent'
        returning id
      `),
  )) as unknown as { id: string }[];
  if (updated.length === 0) return { ok: false, error: "not_found" };

  const event = { name: "followup.responded" as const, data: { followupId: followup.id, practiceId: followup.practiceId } };
  try {
    await (deps.emit ?? ((e) => inngest.send(e)))(event);
  } catch (err) {
    // The answer is stored; a lost event leaves it 'responded' for a retry, not lost.
    console.error("[followup] followup.responded emit failed:", err instanceof Error ? err.message : err);
  }
  return { ok: true };
}
