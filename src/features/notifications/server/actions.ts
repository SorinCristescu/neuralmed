"use server";

import { z } from "zod";

import { getPracticeContext } from "@/lib/auth/context";
import { canMessage, isPhysician } from "@/lib/auth/capabilities";
import { formatAppTime } from "@/lib/datetime";
import {
  listOpenTasksForContext,
  resolveTaskForContext,
} from "@/features/tasks/server/tasks";
import { getReviewQueueForContext } from "@/features/scribe/server/queue";
import { listCalendarDataForContext } from "@/features/schedule/server/appointments";
import { countNotificationsForContext } from "@/features/notifications/server/count";
import { listInboxForContext } from "@/features/messages/server/inbox";
import { getNotificationPrefs } from "@/features/notifications/server/prefs";
import { eventNotification, teleconsultReportItem, teleconsultWaitingItem } from "@/features/notifications/center";
import { reportsAwaitingCabinet } from "@/features/telemedicine/server/reports";
import { waitingForMe } from "@/features/telemedicine/server/live";
import {
  eventType,
  listPatientEventsForContext,
  markReadForContext,
  readIdsForContext,
} from "@/features/notifications/server/center";
import { taskDetail, taskHref } from "@/features/notifications/task-items";
import {
  isUpcoming,
  NOTIFICATION_META,
  type NotificationPriority,
  type SoundPrefs,
} from "@/features/notifications/types";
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
//
// Each type is routable per member (0054): a type whose `inApp` is off never
// reaches this list. urgency_triage needs no special case here — mergePrefs
// guarantees its inApp is true, so it survives the filter by construction on
// every path, forever.

// NB: no `export type { NotificationPriority }` here. In a "use server" file
// the actions transform turns a type-only RE-EXPORT of an imported name into a
// runtime export binding and then fails to resolve it — tsc sees nothing
// wrong, the bundler 500s. Consumers import the type from ../types directly.
export type NotificationItem = {
  id: string;
  priority: NotificationPriority;
  title: string;
  detail: string | null;
  href: string;
  createdAt: string;
  // Task-backed items can be dismissed; derived items (draft-ready) cannot.
  dismissible: boolean;
  // Read by this member (0142, #180). An urgent item stays in the bell's
  // count while open, read or not.
  read: boolean;
};

export async function getNotifications(): Promise<{
  items: NotificationItem[];
}> {
  const ctx = await getPracticeContext();
  const prefs = await getNotificationPrefs(ctx.memberId);

  const tasks = await listOpenTasksForContext(ctx);
  const items: NotificationItem[] = tasks
    // `?.` keeps a future task source visible rather than silently dropping
    // it: an unlabelled source is a bug to notice, not a notification to lose.
    .filter((t) => prefs[t.source]?.inApp !== false)
    .map((t) => {
      const meta = NOTIFICATION_META[t.source] ?? {
        title: t.source,
        priority: "normal" as const,
        href: "/dashboard",
      };
      return {
        id: t.id,
        priority: meta.priority,
        title: meta.title,
        detail: taskDetail(t.source, t.detail),
        href: taskHref(t.source, t.detail) ?? meta.href,
        createdAt: t.createdAt,
        dismissible: true,
        read: false,
      };
    });

  // Physicians also get "note draft ready" (Normal, in-app only) from the
  // review queue — one derived, non-dismissible item per waiting draft.
  if (isPhysician(ctx) && prefs.draft_ready.inApp) {
    const queue = await getReviewQueueForContext(ctx);
    for (const q of queue.items) {
      items.push({
        id: `draft:${q.visitId}`,
        priority: "normal",
        title: NOTIFICATION_META.draft_ready.title,
        detail: `${q.patientName} · ${q.formName}`,
        href: `/visits/${q.visitId}`,
        createdAt: q.draftReadyAt,
        dismissible: false,
        read: false,
      });
    }
  }

  // Mesaje (#90): the Recepție and the Admini, one derived item per thread
  // with an unread Mesaj. Reading the thread clears it; nothing to dismiss.
  if (canMessage(ctx) && prefs.patient_message.inApp) {
    for (const t of await listInboxForContext(ctx)) {
      if (t.unread === 0) continue;
      items.push({
        // The last Mesaj is part of the id: a new one makes the thread unread again.
        id: messageItemId(t.patientId, t.last.createdAt),
        priority: "normal",
        title: NOTIFICATION_META.patient_message.title,
        detail: t.unread > 1 ? `${t.patientName} · ${t.unread} mesaje` : t.patientName,
        href: `/mesaje/${t.patientId}`,
        createdAt: t.last.createdAt,
        dismissible: false,
        read: false,
      });
    }
  }

  // "Next patient in N minutes" — derived at read time, never stored: a
  // time-window notification is only ever true relative to now, so a row for
  // it would be wrong the moment it was written.
  if (prefs.appointment_upcoming.inApp) {
    const lead = prefs.appointment_upcoming.leadMinutes;
    const now = new Date();
    // A window, not the day: smaller, and correct across midnight (at 23:55
    // this still sees an 00:10 appointment, which a day query would miss).
    const calendar = await listCalendarDataForContext(ctx, {
      from: now,
      to: new Date(now.getTime() + lead * 60_000),
    }).catch(() => null);

    if (calendar?.ok) {
      for (const a of calendar.appointments) {
        // The calendar query matches on overlap, so an appointment already
        // under way comes back too — isUpcoming is what excludes it.
        if (!isUpcoming(a.startsAt, now, lead)) continue;
        if (a.status !== "booked" && a.status !== "confirmed") continue;
        // A physician sees only their own list; assistants and receptionists
        // keep the whole day, same rule as the Azi dashboard.
        if (isPhysician(ctx) && a.physician.id !== ctx.memberId) continue;

        const minutes = Math.max(
          1,
          Math.round((new Date(a.startsAt).getTime() - now.getTime()) / 60_000),
        );
        items.push({
          id: `appt:${a.id}`,
          priority: "normal",
          title: `Următorul pacient peste ${minutes} min`,
          detail: `${formatAppTime(new Date(a.startsAt), "HH:mm")} · ${a.patientName} · ${a.visitTypeName}`,
          href: `/patients/${a.patientRef}`,
          // `now`, not the appointment time: relativeTimeRo clamps future
          // dates to "chiar acum", so a forward timestamp would render wrong.
          // The real clock time is in `detail`, and this sorts the warning to
          // the top of the normal band — where a 10-minute warning belongs.
          createdAt: now.toISOString(),
          dismissible: false,
          read: false,
        });
      }
    }
  }

  // A patient in the waiting room of the doctor's Teleconsultație (#253, Q-C2).
  if (prefs.teleconsult_waiting.inApp) {
    for (const w of await waitingForMe(ctx).catch(() => [])) items.push(teleconsultWaitingItem(w));
  }
  // A «Nu s-a ținut» the cabinet owes an answer to (#256).
  if (prefs.teleconsult_report.inApp) {
    for (const r of await reportsAwaitingCabinet(ctx).catch(() => [])) items.push(teleconsultReportItem(r));
  }

  // What patients did on their own (#180): bookings, moves, cancellations
  // and forms. RLS decides who sees which (0142).
  const events = await listPatientEventsForContext(ctx).catch(() => []);
  for (const e of events) {
    if (prefs[eventType(e.kind)].inApp === false) continue;
    items.push(eventNotification(e));
  }

  const read = await readIdsForContext(
    ctx,
    items.map((i) => i.id),
  ).catch(() => new Set<string>());
  for (const i of items) i.read = read.has(i.id);

  // High priority first, then newest.
  items.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority === "high" ? -1 : 1;
    return b.createdAt.localeCompare(a.createdAt);
  });
  return { items };
}

// The thread's id carries its last Mesaj (epoch ms), like count.ts builds it.
function messageItemId(patientId: string, lastAt: string): string {
  return `msg:${patientId}:${new Date(lastAt).getTime()}`;
}

const markSchema = z.object({ ids: z.array(z.string().min(1).max(120)).min(1).max(200) });

// „Citit”: one item when it is opened, or the whole panel at once (#180).
export async function markNotificationsRead(input: z.infer<typeof markSchema>): Promise<{ ok: boolean }> {
  const parsed = markSchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  const ctx = await getPracticeContext();
  await markReadForContext(ctx, parsed.data.ids);
  return { ok: true };
}

// Badge count for the header bell — the cheap sibling of getNotifications.
// See count.ts for why it does not simply call the aggregator and measure.
//
// The audible-reminder settings ride along: the bell needs them to decide
// whether to chime, and this call has already paid for the prefs row, so
// fetching them separately would double the work for one boolean.
export async function getNotificationCount(): Promise<{
  count: number;
  sound: SoundPrefs;
}> {
  const ctx = await getPracticeContext();
  const prefs = await getNotificationPrefs(ctx.memberId);
  return {
    count: await countNotificationsForContext(ctx, prefs),
    sound: prefs.sound,
  };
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
