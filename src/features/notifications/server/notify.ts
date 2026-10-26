import "server-only";

import { and, eq, or } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import { members } from "@/lib/db/tier1/schema";
import { filterMembersWantingPush } from "@/features/notifications/server/prefs";
import { sendPushToMembers, type PushPayload } from "@/features/notifications/server/push";
import type { NotificationType } from "@/features/notifications/types";

// High-priority task → content-minimal Web Push (TASK-063, §4). Resolves the
// task's assignees from tier1 (non-PHI) and sends a generic nudge — the
// clinical detail stays in-app. Best-effort: this never throws into the task
// creation path (a push failure must not lose the task).
//
// Assignees who turned push off for this type (0054) are dropped before the
// send. `source` is optional because not every caller is a task: the stuck-
// visit sweep pushes an ops-level nudge that is not one of the member-routable
// types, so it has no preference to honour and reaches everyone entitled.

// Task sources are HIGH-priority notifications (role matrix §3.1/§3.2):
// follow-up escalations, reception handoffs, urgency triage. portal_link and
// missing_email are normal: their push starts off in the preferences.
const MINIMAL_PAYLOAD: PushPayload = {
  title: "NeuralMed",
  body: "Aveți o alertă nouă în aplicație.",
  url: "/notifications",
};

const RECEPTION_SOURCES = new Set<NotificationType>(["portal_link", "missing_email"]);

// physician task → that physician; assistant task → every assistant + admin
// of the practice, plus Recepția for a portal link or a missing email (the
// audience the role-shaped RLS shows it to, 0108/0118).
async function resolveAssignees(input: {
  practiceId: string;
  assigneeRole: "physician" | "assistant";
  physicianId?: string;
  source?: NotificationType;
}): Promise<string[]> {
  if (input.assigneeRole === "physician") {
    return input.physicianId ? [input.physicianId] : [];
  }
  const rows = await db1
    .select({ id: members.id })
    .from(members)
    .where(
      and(
        eq(members.practiceId, input.practiceId),
        or(
          eq(members.role, "assistant"),
          eq(members.isAdmin, true),
          ...(input.source && RECEPTION_SOURCES.has(input.source) ? [eq(members.role, "receptionist")] : []),
        ),
      ),
    );
  return rows.map((r) => r.id);
}

export async function pushHighPriorityTask(input: {
  practiceId: string;
  assigneeRole: "physician" | "assistant";
  physicianId?: string;
  source?: NotificationType;
}): Promise<void> {
  try {
    const entitled = await resolveAssignees(input);
    // Entitlement first, preference second: the filter can only ever remove
    // members from an already-authorized list, never add one.
    const recipients = input.source
      ? await filterMembersWantingPush(entitled, input.source)
      : entitled;
    await sendPushToMembers(recipients, MINIMAL_PAYLOAD);
  } catch (err) {
    console.error(
      "[notifications] high-priority push failed (task unaffected):",
      err instanceof Error ? err.message : err,
    );
  }
}
