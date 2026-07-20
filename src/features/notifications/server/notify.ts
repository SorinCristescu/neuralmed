import "server-only";

import { and, eq, or } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import { members } from "@/lib/db/tier1/schema";
import { sendPushToMembers, type PushPayload } from "@/features/notifications/server/push";

// High-priority task → content-minimal Web Push (TASK-063, §4). Resolves the
// task's assignees from tier1 (non-PHI) and sends a generic nudge — the
// clinical detail stays in-app. Best-effort: this never throws into the task
// creation path (a push failure must not lose the task).

// Every current task source is a HIGH-priority notification (role matrix
// §3.1/§3.2): follow-up escalations, reception handoffs, urgency triage.
const MINIMAL_PAYLOAD: PushPayload = {
  title: "NeuralMed",
  body: "Aveți o alertă nouă în aplicație.",
  url: "/notifications",
};

// physician task → that physician; assistant task → every assistant + admin
// of the practice (the audience the role-shaped RLS shows it to).
async function resolveAssignees(input: {
  practiceId: string;
  assigneeRole: "physician" | "assistant";
  physicianId?: string;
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
        or(eq(members.role, "assistant"), eq(members.isAdmin, true)),
      ),
    );
  return rows.map((r) => r.id);
}

export async function pushHighPriorityTask(input: {
  practiceId: string;
  assigneeRole: "physician" | "assistant";
  physicianId?: string;
}): Promise<void> {
  try {
    const memberIds = await resolveAssignees(input);
    await sendPushToMembers(memberIds, MINIMAL_PAYLOAD);
  } catch (err) {
    console.error(
      "[notifications] high-priority push failed (task unaffected):",
      err instanceof Error ? err.message : err,
    );
  }
}
