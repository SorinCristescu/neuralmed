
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
  | "appointment_upcoming"
  | "patient_message"
  // What a patient did on their own (0142, #180): a booking, a move or a
  // cancellation from the portal or the patient app; a form filled in.
  | "portal_appointment"
  | "form_completed"
  // A patient in the waiting room of the doctor's Teleconsultație (#253, Q-C2).
  | "teleconsult_waiting"
  // A patient's «Nu s-a ținut» the cabinet has not answered yet (#256, Q-E2).
  | "teleconsult_report";

export type NotificationPriority = "high" | "normal";

export const NOTIFICATION_META: Record<
  NotificationType,
  { title: string; priority: NotificationPriority; href: string }
> = {
  reception_handoff: {
    title: "Pacient de preluat de la recepția AI",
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
  portal_link: {
    title: "Cont din portal de legat — sunați pacientul",
    priority: "normal",
    href: "/notifications",
  },
  missing_email: {
    title: "Lipsește emailul — sunați pacientul",
    priority: "normal",
    href: "/notifications",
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
  patient_message: {
    title: "Mesaj nou de la un pacient",
    priority: "normal",
    href: "/mesaje",
  },
  portal_appointment: {
    title: "Programare făcută, mutată sau anulată de pacient",
    priority: "normal",
    href: "/appointments",
  },
  form_completed: {
    title: "Formular completat de pacient",
    priority: "normal",
    href: "/notifications",
  },
  teleconsult_waiting: {
    title: "Pacient în sala de așteptare a teleconsultației",
    priority: "high",
    href: "/dashboard",
  },
  teleconsult_report: {
    title: "Teleconsultație semnalată „Nu s-a ținut”",
    priority: "normal",
    href: "/notifications",
  },
};

// Derived from the metadata so there is no second list to drift.
export const NOTIFICATION_TYPES = Object.keys(
  NOTIFICATION_META,
) as NotificationType[];

// Fed by the review queue, which is physician-only — the settings form hides
// these rows for everyone else rather than offering a dead toggle.
// The Teleconsultație's waiting room: only the appointment's doctor lets the patient in.
export const PHYSICIAN_ONLY_TYPES: NotificationType[] = ["draft_ready", "teleconsult_waiting"];

// Fed by the Mesaje (#90), which only the Recepție and the Admini read.
export const MESSAGE_ONLY_TYPES: NotificationType[] = ["patient_message"];

// The Recepție does not see completed forms (0142): a form is clinical.
// Nor «Nu s-a ținut»: the cabinet's Admin or the appointment's doctor answers it.
export const NOT_FOR_RECEPTION_TYPES: NotificationType[] = ["form_completed", "teleconsult_report"];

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

// Plain types: this module is imported by client components, so it must not
// pull zod into the browser bundle (TASK-080). The zod schemas that sanitize
// stored prefs live in prefs-schema.ts and are checked against these types.
export type Channels = { inApp: boolean; push: boolean; spoken: boolean };
// leadMinutes: how far ahead "următorul pacient" starts showing up (1–120).
export type ApptChannels = Channels & { leadMinutes: number };
// Audible reminder: one member-wide switch over "is anything still open".
export type SoundPrefs = { enabled: boolean; intervalMinutes: number };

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
  portal_link: channels(true, false),
  missing_email: channels(true, false),
  draft_ready: channels(true, false),
  // A patient waiting for an answer: the Recepție's phone buzzes (#90).
  patient_message: channels(true, true),
  // Information, not work: in the panel, no phone buzz unless asked for.
  portal_appointment: channels(true, false),
  form_completed: channels(true, false),
  // A patient waiting on camera: the doctor hears a chime in the app (Q-C2).
  teleconsult_waiting: channels(true, false),
  teleconsult_report: channels(true, false),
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
