import "server-only";

import { and, eq } from "drizzle-orm";

import { selfServiceHours } from "@/features/reception/selfService";
import { hashAppointmentKey } from "@/features/schedule/server/action-key";
import { cancelAppointmentForContext, confirmAppointmentForContext } from "@/features/schedule/server/appointments";
import { systemPracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { appointmentActionKeys, appointments, members, practices, visitTypes } from "@/lib/db/tier1/schema";

// The Programare's page (ticket #71, spec #65): the link in a Programare's
// e-mail opens /programare/<key>, where the Pacient confirms or cancels it.
//
// The key is the only credential (action-key.ts mints it, 0115 stores its
// hash). Every e-mail mints its own, so a newer one never kills an older link.
//
// Opening the page changes nothing: mail scanners open links on their own
// (the rule of the unsubscribe page). Only the buttons act, and each one
// re-derives what it may do from the Programare at that moment:
//   - «Confirm prezența»: a booked Programare that has not started becomes
//     confirmed, so it is never marked a neprezentare;
//   - «Anulez»: until the Cabinet's deadline, its self-service window
//     (Organizație › Recepție, 24 h by default). Later, the page sends the
//     Pacient to the Cabinet's phone.
// The writes go through the Programare's own funnel functions, so whatever
// they do (revoking the forms, the e-mails) happens here too.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What the page shows: the Programare, and which buttons it offers. */
export type AppointmentPage =
  | { found: false }
  | {
      found: true;
      practiceName: string;
      practicePhone: string | null;
      address: string | null;
      startsAt: Date;
      physicianName: string;
      visitTypeName: string;
      /** «past»: it has started, or it was held or missed. */
      state: "booked" | "confirmed" | "cancelled" | "past";
      canConfirm: boolean;
      canCancel: boolean;
      /** The Cabinet's deadline: cancelling ends this many hours before. */
      cancelHours: number;
    };

/** The Programare a key opens. Reads only. */
export async function openAppointmentByKey(key: string, now: Date = new Date()): Promise<AppointmentPage> {
  const found = await findByKey(key);
  if (!found) return { found: false };
  const { appt } = found;
  const cancelHours = selfServiceHours(appt.settings);
  const started = appt.startsAt.getTime() <= now.getTime();
  const state =
    appt.status === "cancelled"
      ? "cancelled"
      : started || appt.status === "completed" || appt.status === "no_show"
        ? "past"
        : (appt.status as "booked" | "confirmed");
  const live = state === "booked" || state === "confirmed";
  return {
    found: true,
    practiceName: appt.practiceName,
    practicePhone: appt.contactPhone,
    address: [appt.addressLine, appt.city, appt.county].filter(Boolean).join(", ") || null,
    startsAt: appt.startsAt,
    physicianName: appt.physicianName,
    visitTypeName: appt.visitTypeName,
    state,
    canConfirm: state === "booked",
    canCancel: live && beforeDeadline(appt.startsAt, cancelHours, now),
    cancelHours,
  };
}

export type KeyActionResult = { ok: true } | { ok: false; reason: "invalid" | "closed" | "too_late" };

/**
 * «Confirm prezența»: a booked Programare that has not started becomes
 * confirmed. Pressing it again on a confirmed one is fine; a cancelled or
 * past Programare is «closed».
 */
export async function confirmAppointmentByKey(key: string, now: Date = new Date()): Promise<KeyActionResult> {
  const found = await findByKey(key);
  if (!found) return { ok: false, reason: "invalid" };
  const { appt } = found;
  if (appt.status === "confirmed" && appt.startsAt.getTime() > now.getTime()) return { ok: true };
  if (appt.status !== "booked" || appt.startsAt.getTime() <= now.getTime()) return { ok: false, reason: "closed" };
  const result = await confirmAppointmentForContext(systemPracticeContext(appt.practiceId), {
    appointmentId: appt.id,
  });
  return result.ok ? { ok: true } : { ok: false, reason: "closed" };
}

/**
 * «Anulez»: until the Cabinet's deadline (its self-service window). Past it,
 * «too_late», and the page sends the Pacient to the Cabinet's phone. The
 * cancellation goes through the Programare's cancel funnel, like a cancel
 * from the calendar: the forms' link stops. Ticket #70 (1.3) adds the
 * cancellation e-mail to that funnel, so a cancel from this page sends it
 * once #70 lands.
 */
export async function cancelAppointmentByKey(key: string, now: Date = new Date()): Promise<KeyActionResult> {
  const found = await findByKey(key);
  if (!found) return { ok: false, reason: "invalid" };
  const { appt } = found;
  if (appt.status !== "booked" && appt.status !== "confirmed") return { ok: false, reason: "closed" };
  if (!beforeDeadline(appt.startsAt, selfServiceHours(appt.settings), now)) return { ok: false, reason: "too_late" };
  const result = await cancelAppointmentForContext(systemPracticeContext(appt.practiceId), {
    appointmentId: appt.id,
  });
  return result.ok ? { ok: true } : { ok: false, reason: "closed" };
}

function beforeDeadline(startsAt: Date, cancelHours: number, now: Date): boolean {
  return now.getTime() <= startsAt.getTime() - cancelHours * 3_600_000;
}

async function findByKey(key: string) {
  if (!key || key.length > 200) return null;
  const practiceId = key.slice(0, key.indexOf("."));
  if (!UUID_RE.test(practiceId)) return null;
  const [appt] = await db1
    .select({
      id: appointments.id,
      practiceId: appointments.practiceId,
      status: appointments.status,
      startsAt: appointments.startsAt,
      physicianName: members.displayName,
      visitTypeName: visitTypes.name,
      practiceName: practices.name,
      settings: practices.settings,
      addressLine: practices.addressLine,
      city: practices.city,
      county: practices.county,
      contactPhone: practices.contactPhone,
    })
    .from(appointmentActionKeys)
    .innerJoin(appointments, eq(appointments.id, appointmentActionKeys.appointmentId))
    .innerJoin(practices, eq(practices.id, appointments.practiceId))
    .innerJoin(members, eq(members.id, appointments.physicianId))
    .innerJoin(visitTypes, eq(visitTypes.id, appointments.visitTypeId))
    .where(
      and(
        eq(appointmentActionKeys.keyHash, hashAppointmentKey(key)),
        // The practice in the key must be the Programare's own.
        eq(appointmentActionKeys.practiceId, practiceId),
        eq(appointments.practiceId, practiceId),
      ),
    )
    .limit(1);
  return appt ? { appt } : null;
}
