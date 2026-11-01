import "server-only";

import { randomUUID } from "node:crypto";
import { eq, sql, type SQL } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import type { ClinicalRole } from "@/lib/auth/capabilities";
import { runWithAuditedPracticeContext, runWithAuditedSystemContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { formTemplates, formTemplateVersions, members } from "@/lib/db/tier1/schema";
import { eventAudience, type PatientEvent, type PatientEventKind } from "@/features/notifications/center";
import { filterMembersWantingPush } from "@/features/notifications/server/prefs";
import { sendPushToMembers } from "@/features/notifications/server/push";
import type { NotificationType } from "@/features/notifications/types";

// The notification center's two tables (0142, #180): what patients did on
// their own (tier2.notification_events) and what each member has read
// (tier2.notification_reads).

/** How far back the panel looks for patient events. */
export const EVENT_WINDOW_DAYS = 14;

export function eventType(kind: PatientEventKind): NotificationType {
  return kind === "form_completed" ? "form_completed" : "portal_appointment";
}

function textArray(values: string[]): SQL {
  return sql`ARRAY[${sql.join(
    values.map((v) => sql`${v}`),
    sql`, `,
  )}]::text[]`;
}

// Called right after the patient's own action succeeded. Best-effort: the
// booking, the move or the form is already saved, and a failed notice must
// never undo it or show the patient an error.
export async function recordPatientEvent(input: {
  practiceId: string;
  kind: PatientEventKind;
  physicianId: string | null;
  patientId: string;
  detail: PatientEvent["detail"];
}): Promise<void> {
  const id = randomUUID();
  try {
    // No RETURNING: the select policy has no arm for the system context.
    await runWithAuditedSystemContext(
      input.practiceId,
      { action: "notification_event.write", resourceTable: "tier2.notification_events", resourceId: id },
      (tx) =>
        tx.execute(sql`
          insert into tier2.notification_events (id, practice_id, kind, physician_id, patient_id, detail)
          values (${id}, ${input.practiceId}, ${input.kind}, ${input.physicianId}, ${input.patientId},
                  ${JSON.stringify(input.detail)}::jsonb)
        `),
    );
  } catch (err) {
    console.error("[notifications] patient event not recorded:", err instanceof Error ? err.message : err);
    return;
  }
  await pushPatientEvent(input).catch((err) =>
    console.error("[notifications] patient event push failed:", err instanceof Error ? err.message : err),
  );
}

// A form a patient filled in on their own (the portal or the e-mailed link).
// The form's name is the cabinet's own template name: no answers ever go here.
export async function recordFormCompleted(input: {
  practiceId: string;
  physicianId: string | null;
  patientId: string;
  form: { templateId: string } | { templateVersionId: string };
}): Promise<void> {
  let formName: string | undefined;
  try {
    const [row] =
      "templateId" in input.form
        ? await db1
            .select({ name: formTemplates.name })
            .from(formTemplates)
            .where(eq(formTemplates.id, input.form.templateId))
            .limit(1)
        : await db1
            .select({ name: formTemplates.name })
            .from(formTemplateVersions)
            .innerJoin(formTemplates, eq(formTemplates.id, formTemplateVersions.templateId))
            .where(eq(formTemplateVersions.id, input.form.templateVersionId))
            .limit(1);
    formName = row?.name;
  } catch {
    // The notice still goes out, without the name.
  }
  await recordPatientEvent({
    practiceId: input.practiceId,
    kind: "form_completed",
    physicianId: input.physicianId,
    patientId: input.patientId,
    detail: formName ? { formName } : {},
  });
}

// A content-minimal push to whoever the event reaches and wants push for its
// type (off by default, Profil → Notificări).
async function pushPatientEvent(input: { practiceId: string; kind: PatientEventKind; physicianId: string | null }) {
  const team = await db1
    .select({ id: members.id, role: members.role, isAdmin: members.isAdmin })
    .from(members)
    .where(eq(members.practiceId, input.practiceId));
  const entitled = team
    .filter((m) => eventAudience(input, { memberId: m.id, clinicalRole: m.role as ClinicalRole, isAdmin: m.isAdmin }))
    .map((m) => m.id);
  const recipients = await filterMembersWantingPush(entitled, eventType(input.kind));
  await sendPushToMembers(recipients, {
    title: "NeuralMed",
    body: "Aveți o notificare nouă în aplicație.",
    url: "/notifications",
  });
}

/** The patient events this member may see (RLS), newest first. */
export async function listPatientEventsForContext(ctx: PracticeContext, now: Date = new Date()): Promise<PatientEvent[]> {
  const since = new Date(now.getTime() - EVENT_WINDOW_DAYS * 86_400_000).toISOString();
  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "notification_event.read", resourceTable: "tier2.notification_events" },
    async (tx) =>
      (await tx.execute(sql`
        select e.id, e.kind, e.patient_id, e.detail, e.created_at, p.full_name
          from tier2.notification_events e
          left join tier2.patients p on p.id = e.patient_id
         where e.created_at >= ${since}::timestamptz
         order by e.created_at desc
         limit 50
      `)) as unknown as {
        id: string;
        kind: PatientEventKind;
        patient_id: string;
        detail: PatientEvent["detail"];
        created_at: string | Date;
        full_name: string | null;
      }[],
  );
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    patientId: r.patient_id,
    patientName: r.full_name ?? "Pacient",
    createdAt: new Date(r.created_at).toISOString(),
    detail: r.detail ?? {},
  }));
}

/** Which of these notification ids this member has read. */
export async function readIdsForContext(ctx: PracticeContext, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "notification_read.read", resourceTable: "tier2.notification_reads" },
    async (tx) =>
      (await tx.execute(sql`
        select item_id from tier2.notification_reads where item_id = any(${textArray(ids)})
      `)) as unknown as { item_id: string }[],
  );
  return new Set(rows.map((r) => r.item_id));
}

// Marks are kept 90 days: past that, every source has long moved on (events
// leave the panel after 14, tasks get resolved), so the table stays small.
export async function markReadForContext(ctx: PracticeContext, ids: string[]): Promise<void> {
  const clean = [...new Set(ids)].filter((id) => id.length > 0 && id.length <= 120).slice(0, 200);
  if (clean.length === 0) return;
  await runWithAuditedPracticeContext(
    ctx,
    { action: "notification_read.write", resourceTable: "tier2.notification_reads" },
    async (tx) => {
      await tx.execute(sql`
        insert into tier2.notification_reads (member_id, practice_id, item_id)
        select ${ctx.memberId}::uuid, ${ctx.practiceId}::uuid, unnest(${textArray(clean)})
        on conflict (member_id, item_id) do nothing
      `);
      await tx.execute(sql`
        delete from tier2.notification_reads where read_at < now() - interval '90 days'
      `);
    },
  );
}
