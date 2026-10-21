import { z } from "zod";

import {
  DEFAULT_PREFS,
  NON_DISABLEABLE_IN_APP,
  NOTIFICATION_TYPES,
  type ApptChannels,
  type Channels,
  type NotificationPrefs,
  type NotificationType,
  type SoundPrefs,
} from "@/features/notifications/types";

// The zod side of notification prefs, kept out of types.ts so client
// components never bundle zod (TASK-080). The `satisfies` checks keep these
// schemas and the plain types in types.ts in step.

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

channelsSchema satisfies z.ZodType<Channels>;
apptSchema satisfies z.ZodType<ApptChannels>;
soundSchema satisfies z.ZodType<SoundPrefs>;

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

