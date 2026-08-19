import { z } from "zod";

import type { TaskSource } from "@/features/tasks/server/tasks";

// Notification vocabulary — labels, priorities and per-member channel
// preferences. Pure and client-safe on purpose: the settings form and the
// server aggregator import the SAME metadata, so a type can never be routable
// in the UI but unlabelled on the server (or vice versa).
//
// The TaskSource import is type-only, so it is erased at build and this module
// stays free of server code. It is also what keeps the two lists provably in
// sync: NOTIFICATION_META is a Record over the union, so adding a task source
// without giving it a label is a compile error, not a silent gap.

export type NotificationType =
  | TaskSource
  | "draft_ready"
  | "appointment_upcoming";

export type NotificationPriority = "high" | "normal";

export const NOTIFICATION_META: Record<
  NotificationType,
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
    priority: "normal",
    href: "/dashboard",
  },
  red_flag_response: {
    title: "Răspuns semnalat într-un formular",
    priority: "high",
    href: "/dashboard",
  },
  draft_ready: {
    title: "Notă gata de revizuire",
    priority: "normal",
    href: "/dashboard",
  },
  appointment_upcoming: {
    title: "Următorul pacient",
    priority: "normal",
    href: "/dashboard",
  },
};

// Derived from the metadata so there is no second list to drift.
export const NOTIFICATION_TYPES = Object.keys(
  NOTIFICATION_META,
) as NotificationType[];

// Fed by the review queue, which is physician-only — the settings form hides
// these rows for everyone else rather than offering a dead toggle.
export const PHYSICIAN_ONLY_TYPES: NotificationType[] = ["draft_ready"];

// urgency_triage is the "patient redirected to 112" alert. Its IN-APP channel
// is not a preference: a member cannot switch off the one durable channel that
// carries a life-safety escalation. Push stays optional — an OS or a browser
// can revoke a subscription at any time, so presenting it as guaranteed would
// be a lie.
// W7: `red_flag_response` joins urgency_triage for the same reason. A form
// author tagged the field BECAUSE a marked answer needs a physician's eyes;
// letting a member switch off the one durable channel that carries it would
// re-create the exact gap W0 closed — a promise in the builder with nothing
// behind it — only worse, because this time the escalation exists and is
// silently discarded.
export const NON_DISABLEABLE_IN_APP: NotificationType[] = [
  "urgency_triage",
  "red_flag_response",
];

const channelsSchema = z.object({
  inApp: z.boolean(),
  push: z.boolean(),
  spoken: z.boolean(),
});

// leadMinutes: how far ahead "următorul pacient" starts showing up.
const apptSchema = channelsSchema.extend({
  leadMinutes: z.number().int().min(1).max(120),
});

// Audible reminder. Unlike everything above this is NOT per type: it is one
// switch over "is anything still open", so a doctor cannot end up with seven
// different chimes competing for the same ear.
const soundSchema = z.object({
  enabled: z.boolean(),
  // How often the reminder repeats while something is still open.
  intervalMinutes: z.number().int().min(1).max(120),
});

export type Channels = z.infer<typeof channelsSchema>;
export type ApptChannels = z.infer<typeof apptSchema>;
export type SoundPrefs = z.infer<typeof soundSchema>;

// Every key is a notification type EXCEPT `sound`, which is member-wide.
export type NotificationPrefs = Record<
  Exclude<NotificationType, "appointment_upcoming">,
  Channels
> & { appointment_upcoming: ApptChannels } & { sound: SoundPrefs };

const channels = (inApp: boolean, push: boolean): Channels => ({
  inApp,
  push,
  spoken: false,
});

// Push defaults to ON only for the high-priority escalations — a recall or a
// waiting draft is work, not an interruption worth a phone buzz. Every `spoken`
// starts off: nothing consumes it yet (the assistant announcement channel is
// designed but unbuilt), and a toggle that silently did nothing would be worse
// than one the user turned on deliberately.
export const DEFAULT_PREFS: NotificationPrefs = {
  reception_handoff: channels(true, true),
  urgency_triage: channels(true, true),
  followup_urgent: channels(true, true),
  followup_attention: channels(true, true),
  patient_recall: channels(true, false),
  red_flag_response: channels(true, true),
  draft_ready: channels(true, false),
  appointment_upcoming: {
    inApp: true,
    push: false,
    spoken: false,
    leadMinutes: 10,
  },
  // Off by default. A clinical app that started making noise on its own after
  // an update would be a support ticket, not a feature — this is opt-in.
  sound: { enabled: false, intervalMinutes: 15 },
};

// THE sanitizer. Deliberately used on BOTH sides of the DB:
//
//   reading — a blob written before a notification type existed falls back per
//             key, so a new type needs no backfill and a corrupt blob cannot
//             throw on a page load;
//   writing — saveNotificationPrefs stores mergePrefs(input), so a client that
//             posts urgency_triage.inApp=false, or a junk leadMinutes, is
//             corrected rather than trusted.
//
// One function in both directions is what makes the safety invariant
// unbypassable: there is no code path that persists or returns prefs without
// passing through here.
export function mergePrefs(raw: unknown): NotificationPrefs {
  const stored = (
    raw && typeof raw === "object" ? raw : {}
  ) as Record<string, unknown>;

  const types = {} as Record<NotificationType, Channels | ApptChannels>;
  for (const type of NOTIFICATION_TYPES) {
    const schema = type === "appointment_upcoming" ? apptSchema : channelsSchema;
    const parsed = schema.safeParse(stored[type]);
    types[type] = parsed.success ? parsed.data : DEFAULT_PREFS[type];
  }

  const sound = soundSchema.safeParse(stored.sound);
  const prefs = {
    ...types,
    sound: sound.success ? sound.data : DEFAULT_PREFS.sound,
  } as NotificationPrefs;

  for (const type of NON_DISABLEABLE_IN_APP) prefs[type].inApp = true;
  return prefs;
}

// Upcoming-appointment window. Pure so the boundaries are testable without a
// database: strictly after `now` (an appointment already under way is not
// "upcoming" — it is happening) and at most leadMinutes ahead, inclusive.
export function isUpcoming(
  startsAt: string | Date,
  now: Date,
  leadMinutes: number,
): boolean {
  const t = new Date(startsAt).getTime();
  if (Number.isNaN(t)) return false;
  return t > now.getTime() && t <= now.getTime() + leadMinutes * 60_000;
}
