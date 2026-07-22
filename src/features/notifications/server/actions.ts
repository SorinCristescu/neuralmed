"use server";

import { z } from "zod";

import { getPracticeContext } from "@/lib/auth/context";
import { isPhysician } from "@/lib/auth/capabilities";
import {
  listOpenTasksForContext,
  resolveTaskForContext,
  type TaskSource,
} from "@/features/tasks/server/tasks";
import { getReviewQueueForContext } from "@/features/scribe/server/queue";
import {
  saveSubscription,
  deleteSubscription,
  pushPublicKey,
  isAllowedPushEndpoint,
} from "@/features/notifications/server/push";

// Notification center (TASK-063, reports-and-notifications §3). Aggregates
// the role-appropriate in-app notifications for the current member — the
// role shaping is enforced by the tasks RLS + the physician-only review
// queue, so a notification can only ever reach the right role. High-priority
// items also fire a content-minimal Web Push at creation time (notify.ts).

export type NotificationPriority = "high" | "normal";

export type NotificationItem = {
  id: string;
  priority: NotificationPriority;
  title: string;
  detail: string | null;
  href: string;
  createdAt: string;
  // Task-backed items can be dismissed; derived items (draft-ready) cannot.
  dismissible: boolean;
};

// Task source → (title, priority). Every task source is a high-priority
// escalation in the current matrix (§3.1/§3.2).
const TASK_META: Record<
  TaskSource,
  { title: string; priority: NotificationPriority; href: string }
> = {
  reception_handoff: {
    title: "Conversație WhatsApp de preluat",
    priority: "high",
    href: "/dashboard",
  },
  urgency_triage: {
    title: "Alertă urgență — pacient redirecționat la 112",
    priority: "high",
    href: "/dashboard",
  },
  followup_urgent: {
    title: "Răspuns follow-up urgent",
    priority: "high",
    href: "/dashboard",
  },
  followup_attention: {
    title: "Răspuns follow-up de verificat",
    priority: "high",
    href: "/dashboard",
  },
  patient_recall: {
    title: "Pacient de rechemat — fără vizită recentă",
    priority: "normal" as NotificationPriority,
    href: "/dashboard",
  },
};

function taskDetail(detail: Record<string, unknown>): string | null {
  const d = detail as { matched?: string; patientPhone?: string; reason?: string };
  const parts = [
    d.matched ? `cuvânt-cheie: „${d.matched}"` : null,
    d.reason ?? null,
    d.patientPhone ?? null,
  ].filter((p): p is string => Boolean(p));
  return parts.length > 0 ? parts.join(" · ") : null;
}

export async function getNotifications(): Promise<{
  items: NotificationItem[];
  highCount: number;
}> {
  const ctx = await getPracticeContext();

  const tasks = await listOpenTasksForContext(ctx);
  const items: NotificationItem[] = tasks.map((t) => {
    const meta = TASK_META[t.source] ?? {
      title: t.source,
      priority: "normal" as const,
      href: "/dashboard",
    };
    return {
      id: t.id,
      priority: meta.priority,
      title: meta.title,
      detail: taskDetail(t.detail),
      href: meta.href,
      createdAt: t.createdAt,
      dismissible: true,
    };
  });

  // Physicians also get "note draft ready" (Normal, in-app only) from the
  // review queue — one derived, non-dismissible item per waiting draft.
  if (isPhysician(ctx)) {
    const queue = await getReviewQueueForContext(ctx);
    for (const q of queue.items) {
      items.push({
        id: `draft:${q.visitId}`,
        priority: "normal",
        title: "Notă gata de revizuire",
        detail: `${q.patientName} · ${q.formName}`,
        href: `/visits/${q.visitId}`,
        createdAt: q.draftReadyAt,
        dismissible: false,
      });
    }
  }

  // High priority first, then newest.
  items.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority === "high" ? -1 : 1;
    return b.createdAt.localeCompare(a.createdAt);
  });
  return { items, highCount: items.filter((i) => i.priority === "high").length };
}

const dismissSchema = z.object({ taskId: z.uuid() });

export async function dismissNotification(
  input: z.infer<typeof dismissSchema>,
): Promise<{ ok: boolean }> {
  const parsed = dismissSchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  const ctx = await getPracticeContext();
  const result = await resolveTaskForContext(ctx, {
    taskId: parsed.data.taskId,
    resolution: "dismissed",
  });
  return { ok: result.ok };
}

// --- Web Push subscription lifecycle (client toggle calls these) ---

export async function getPushPublicKey(): Promise<{ key: string }> {
  return { key: pushPublicKey() };
}

const subSchema = z.object({
  // Only the real browser push services — an arbitrary URL here would be an
  // SSRF sink (the server POSTs to this endpoint when sending push).
  endpoint: z.string().url().refine(isAllowedPushEndpoint, {
    message: "endpoint host not allowed",
  }),
  p256dh: z.string().min(1).max(255),
  auth: z.string().min(1).max(255),
});

export async function subscribeToPush(
  input: z.infer<typeof subSchema>,
): Promise<{ ok: boolean }> {
  const parsed = subSchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  const ctx = await getPracticeContext();
  await saveSubscription(ctx.memberId, parsed.data);
  return { ok: true };
}

export async function unsubscribeFromPush(input: {
  endpoint: string;
}): Promise<{ ok: boolean }> {
  if (!input.endpoint) return { ok: false };
  await deleteSubscription(input.endpoint);
  return { ok: true };
}
