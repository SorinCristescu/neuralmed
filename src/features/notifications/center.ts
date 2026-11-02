// The notification center behind the bell (7.14, #180): grouping, the unread
// count and the patient events' wording. Pure and client-safe — the server
// aggregator and the panel share it.

import type { ClinicalRole } from "@/lib/auth/capabilities";
import { addAppDays, appDayKey, formatAppTime } from "@/lib/datetime";
import type { NotificationPriority } from "@/features/notifications/types";

export type CenterItem = {
  id: string;
  priority: NotificationPriority;
  title: string;
  detail: string | null;
  href: string;
  createdAt: string;
  // Task-backed items can be closed; the rest go away on their own.
  dismissible: boolean;
  read: boolean;
};

export type CenterGroup = { key: "urgent" | "today" | "yesterday" | "earlier"; label: string; items: CenterItem[] };

const LABELS: Record<CenterGroup["key"], string> = {
  urgent: "Urgente",
  today: "Azi",
  yesterday: "Ieri",
  earlier: "Mai devreme",
};

// Urgent work first, however old: an escalation from last week that is still
// open matters more than this morning's booking. The rest by Romania's
// calendar day, newest first.
export function groupNotifications(items: CenterItem[], now: Date): CenterGroup[] {
  const today = appDayKey(now);
  const yesterday = addAppDays(today, -1);
  const buckets: Record<CenterGroup["key"], CenterItem[]> = { urgent: [], today: [], yesterday: [], earlier: [] };
  for (const it of items) {
    if (it.priority === "high") {
      buckets.urgent.push(it);
      continue;
    }
    const day = appDayKey(it.createdAt);
    buckets[day === today ? "today" : day === yesterday ? "yesterday" : "earlier"].push(it);
  }
  return (Object.keys(buckets) as CenterGroup["key"][])
    .filter((k) => buckets[k].length > 0)
    .map((k) => ({
      key: k,
      label: LABELS[k],
      items: [...buckets[k]].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    }));
}

/** The bell's number: unread items, plus every urgent item still open. */
export function unreadCount(items: Pick<CenterItem, "priority" | "read">[]): number {
  return items.filter((i) => !i.read || i.priority === "high").length;
}

export type PatientEventKind = "portal_booked" | "portal_moved" | "portal_cancelled" | "form_completed";

export type PatientEvent = {
  id: string;
  kind: PatientEventKind;
  patientId: string;
  patientName: string;
  createdAt: string;
  detail: { appointmentId?: string; startsAt?: string; previousStartsAt?: string; formName?: string };
};

const EVENT_TITLES: Record<PatientEventKind, string> = {
  portal_booked: "Programare nouă din portal",
  portal_moved: "Programare mutată din portal",
  portal_cancelled: "Programare anulată din portal",
  form_completed: "Formular completat de pacient",
};

const when = (iso: string) => formatAppTime(new Date(iso), "dd.MM, HH:mm");

export function eventNotification(e: PatientEvent): CenterItem {
  const { appointmentId, startsAt, previousStartsAt, formName } = e.detail;
  let detail: string = e.patientName;
  let href = `/patients/${e.patientId}`;
  if (e.kind === "form_completed") {
    if (formName) detail += ` · ${formName}`;
  } else if (startsAt) {
    detail += ` · ${e.kind === "portal_moved" && previousStartsAt ? `${when(previousStartsAt)} → ` : ""}${when(startsAt)}`;
    href = `/appointments?date=${appDayKey(startsAt)}${appointmentId ? `&appointment=${appointmentId}` : ""}`;
  }
  return {
    id: `event:${e.id}`,
    priority: "normal",
    title: EVENT_TITLES[e.kind],
    detail,
    href,
    createdAt: e.createdAt,
    dismissible: false,
    read: false,
  };
}

// Who an event reaches. The database decides (0142's select policy); this is
// the same rule in code, for tests and for the push recipients.
export function eventAudience(
  e: { kind: PatientEventKind; physicianId: string | null },
  m: { memberId: string; clinicalRole: ClinicalRole; isAdmin: boolean },
): boolean {
  if (m.isAdmin) return true;
  if (m.clinicalRole === "physician") return e.physicianId === m.memberId;
  if (e.kind === "form_completed") return m.clinicalRole === "assistant";
  return m.clinicalRole === "assistant" || m.clinicalRole === "receptionist";
}

export type PatientEventInput = {
  practiceId: string;
  kind: PatientEventKind;
  physicianId: string | null;
  patientId: string;
  detail: PatientEvent["detail"];
};

// What a patient's own action on an appointment tells the cabinet. A
// confirmation tells nothing new (the agenda shows it); a move or a
// cancellation does.
export function portalAppointmentEvent(
  appt: { id: string; practiceId: string; physicianId: string; patientRef: string; startsAt: Date },
  action: { kind: "confirm" } | { kind: "cancel" } | { kind: "move"; startsAt: string },
): PatientEventInput | null {
  const base = { practiceId: appt.practiceId, physicianId: appt.physicianId, patientId: appt.patientRef };
  if (action.kind === "cancel") {
    return { ...base, kind: "portal_cancelled", detail: { appointmentId: appt.id, startsAt: appt.startsAt.toISOString() } };
  }
  if (action.kind === "move") {
    return {
      ...base,
      kind: "portal_moved",
      detail: {
        appointmentId: appt.id,
        startsAt: new Date(action.startsAt).toISOString(),
        previousStartsAt: appt.startsAt.toISOString(),
      },
    };
  }
  return null;
}

/** The bell's item for a patient in a Teleconsultație's waiting room (#253, Q-C2). */
type WaitingTeleconsult = { appointmentId: string; patientRef: string; startsAt: string; waitingSince: string | null };

export function teleconsultWaitingItemId(w: Pick<WaitingTeleconsult, "appointmentId">): string {
  return `tele:${w.appointmentId}`;
}

export function teleconsultWaitingItem(w: WaitingTeleconsult, now: Date = new Date()): CenterItem {
  const since = w.waitingSince ? new Date(w.waitingSince) : now;
  const minutes = Math.max(1, Math.floor((now.getTime() - since.getTime()) / 60_000));
  return {
    id: teleconsultWaitingItemId(w),
    priority: "high",
    title: "Pacientul vă așteaptă la teleconsultație",
    detail: `Programarea de la ${formatAppTime(new Date(w.startsAt), "HH:mm")} · în sala de așteptare de ${minutes} min`,
    href: `/patients/${w.patientRef}?teleconsult=${w.appointmentId}`,
    createdAt: since.toISOString(),
    dismissible: false,
    read: false,
  };
}

/** The bell's item for a «Nu s-a ținut» the cabinet has not answered yet (#256, Q-E2). */
export function teleconsultReportItem(r: { appointmentId: string; reportedAt: string; startsAt: string }): CenterItem {
  return {
    id: `tele-report:${r.appointmentId}`,
    priority: "normal",
    title: "Un pacient spune că teleconsultația nu s-a ținut",
    detail: `Teleconsultația din ${formatAppTime(new Date(r.startsAt), "d MMMM, HH:mm")} · scrieți versiunea cabinetului`,
    href: `/appointments/semnalari/${r.appointmentId}`,
    createdAt: r.reportedAt,
    dismissible: false,
    read: false,
  };
}
