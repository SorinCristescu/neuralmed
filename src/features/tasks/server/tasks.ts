import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";

import { canClinical } from "@/lib/auth/capabilities";
import type { PracticeContext } from "@/lib/auth/context";
import {
  runWithAuditedPracticeContext,
  runWithAuditedSystemContext,
} from "@/lib/db/session";
import { pushHighPriorityTask } from "@/features/notifications/server/notify";

// Staff tasks core (TASK-053) — context-explicit, isolation-tested; the
// Clerk+Zod boundary lives in actions.ts. RLS (0017) shapes visibility by
// role, so list/resolve need no role logic here.

export type TaskSource =
  | "reception_handoff"
  | "urgency_triage"
  | "followup_urgent"
  | "followup_attention"
  | "patient_recall"
  // W7 (audit I-8): a `red_flag` form field whose answer was marked. Routed
  // exactly like followup_urgent — clinically scoped to the treating
  // physician, durable in-app, optional push. See features/forms/red-flags.ts.
  | "red_flag_response"
  // Spec #1, D13: the portal could not tell which record of a family an
  // account is. Recepția sees it (0108) and calls the person back.
  | "portal_link"
  // Ticket #76: a phone booking left the Fișă without an email. Recepția
  // sees it (0118) and calls the Pacient for it. One open per Pacient.
  | "missing_email";

export type StaffTask = {
  id: string;
  assigneeRole: "physician" | "assistant";
  source: TaskSource;
  detail: Record<string, unknown>;
  status: "open" | "done" | "dismissed";
  createdAt: string;
};

// Creation path for the member-less webhook/agent flows. detail stays in
// tier2 — it may carry the conversation id, matched keyword, phone. Any
// off-platform notification about it must stay content-minimal (§4).
// The id is generated app-side, NOT via RETURNING: an INSERT..RETURNING row
// must also pass the SELECT policy, and the role-shaped tasks_select_role
// (rightly) has no arm for the member-less system context. A task a unique
// index already holds open (missing_email, 0118) is not created twice:
// created is false and nobody is notified again. An address dictated later
// is added to that open task, if it has none yet (0118 lets the system
// context see and update open missing_email tasks, and only those).
export async function createSystemTask(input: {
  practiceId: string;
  assigneeRole: "physician" | "assistant";
  source: TaskSource;
  detail: Record<string, unknown>;
  physicianId?: string;
  patientId?: string;
}): Promise<{ taskId: string; created: boolean }> {
  const taskId = randomUUID();
  const detail = JSON.stringify(input.detail);
  const missingEmail = input.source === "missing_email";
  const written = await runWithAuditedSystemContext(
    input.practiceId,
    { action: "task.write", resourceTable: "tier2.tasks", resourceId: taskId },
    (tx) =>
      tx.execute(sql`
        insert into tier2.tasks
          (id, practice_id, assignee_role, physician_id, patient_id, source, detail)
        values (${taskId}, ${input.practiceId}, ${input.assigneeRole},
                ${input.physicianId ?? null}, ${input.patientId ?? null},
                ${input.source}, ${detail}::jsonb)
        ${
          missingEmail
            ? sql`on conflict (practice_id, patient_id) where source = 'missing_email' and status = 'open'
                do update set detail = tier2.tasks.detail || excluded.detail
                where tier2.tasks.detail->>'dictatedEmail' is null and excluded.detail->>'dictatedEmail' is not null
                returning (xmax = 0) as inserted`
            : sql``
        }
      `),
  );
  if (missingEmail && (written as unknown as { inserted: boolean }[])[0]?.inserted !== true) {
    return { taskId, created: false };
  }
  // Every task source but portal_link and missing_email is a HIGH-priority
  // notification (role matrix §3); their push starts off. Send the assignees a
  // content-minimal Web Push, minus anyone who turned push off for this
  // source. Best-effort and non-blocking: the in-app task above is
  // the durable channel (TASK-063), and it is not preference-gated.
  await pushHighPriorityTask({
    practiceId: input.practiceId,
    assigneeRole: input.assigneeRole,
    physicianId: input.physicianId,
    source: input.source,
  });
  return { taskId, created: true };
}

// Open tasks visible to THIS member — RLS does the role shaping.
function withoutKeyword(detail: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(detail).filter(([key]) => key !== "matched"));
}

export async function listOpenTasksForContext(
  ctx: PracticeContext,
): Promise<StaffTask[]> {
  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "task.read", resourceTable: "tier2.tasks" },
    async (tx) =>
      (await tx.execute(sql`
        select id, assignee_role, source, detail, status, created_at
        from tier2.tasks
        where status = 'open'
        order by created_at desc
        limit 50
      `)) as unknown as {
        id: string;
        assignee_role: StaffTask["assigneeRole"];
        source: TaskSource;
        detail: Record<string, unknown>;
        status: StaffTask["status"];
        created_at: string | Date;
      }[],
  );
  // The urgency keyword a patient wrote is clinical: a member without a
  // clinical role (an admin, whom RLS lets read assistant tasks) gets the
  // task without it (spec #1, D19).
  const clinical = canClinical(ctx);
  return rows.map((r) => ({
    id: r.id,
    assigneeRole: r.assignee_role,
    source: r.source,
    detail: clinical ? r.detail : withoutKeyword(r.detail),
    status: r.status,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

// Resolve/dismiss — the UPDATE is RLS-guarded to the same visibility as
// SELECT; the status guard makes resolution idempotent and first-wins.
export async function resolveTaskForContext(
  ctx: PracticeContext,
  input: { taskId: string; resolution: "done" | "dismissed" },
): Promise<{ ok: true } | { ok: false }> {
  const rows = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "task.write",
      resourceTable: "tier2.tasks",
      resourceId: input.taskId,
    },
    async (tx) =>
      (await tx.execute(sql`
        update tier2.tasks
        set status = ${input.resolution},
            resolved_by = ${ctx.memberId},
            resolved_at = now()
        where id = ${input.taskId} and status = 'open'
        returning id
      `)) as unknown as { id: string }[],
  );
  return rows.length > 0 ? { ok: true } : { ok: false };
}
