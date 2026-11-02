import "server-only";

import { eq } from "drizzle-orm";

import type { PushSender } from "@/features/notifications/server/push";
import { notifyPatient } from "@/features/portal/server/push";
import type { AppointmentChannel } from "@/features/schedule/server/appointments";
import { formatAppTime } from "@/lib/datetime";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, practices } from "@/lib/db/tier1/schema";

// The push beside a Programare's e-mail (ticket #89): booked, moved,
// cancelled, reminded. To the accounts that see the Pacient in the portal,
// whether or not the Fișa has an e-mail. Content-minimal: the cabinet and the
// time, never the visit type or anything clinical; the tap opens the
// Programare in the portal, behind the sign-in. Never throws.

export type AppointmentPushKind = "booked" | "moved" | "cancelled" | "reminder" | "teleconsult_soon";

const TITLE: Record<AppointmentPushKind, string> = {
  booked: "Programare nouă",
  moved: "Programare mutată",
  cancelled: "Programare anulată",
  reminder: "Programarea de mâine",
  // A Teleconsultație, 10 minutes before (#252, Q-B4).
  teleconsult_soon: "Teleconsultația începe în 10 minute",
};

export async function pushAppointmentEvent(
  input: { practiceId: string; appointmentId: string; kind: AppointmentPushKind; channel?: AppointmentChannel },
  sender?: PushSender,
): Promise<{ sent: number }> {
  // Venit direct: the patient is at the desk.
  if (input.channel === "direct") return { sent: 0 };
  try {
    const [a] = await db1
      .select({ patientId: appointments.patientRef, startsAt: appointments.startsAt, practiceName: practices.name })
      .from(appointments)
      .innerJoin(practices, eq(practices.id, appointments.practiceId))
      .where(eq(appointments.id, input.appointmentId))
      .limit(1);
    if (!a) return { sent: 0 };
    const when = formatAppTime(a.startsAt, "EEEE, d MMMM, 'ora' HH:mm");
    const body = {
      booked: `${a.practiceName}: ${when}.`,
      moved: `${a.practiceName}: noua oră este ${when}.`,
      cancelled: `${a.practiceName}: programarea de ${when} nu mai are loc.`,
      reminder: `${a.practiceName}: ${when}. Vă așteptăm.`,
      teleconsult_soon: `${a.practiceName}: ${formatAppTime(a.startsAt, "'ora' HH:mm")}. Intrați din portal.`,
    }[input.kind];
    return await notifyPatient(
      {
        practiceId: input.practiceId,
        patientId: a.patientId,
        payload: {
          title: TITLE[input.kind],
          body,
          // The Teleconsultație's memento opens the call itself (#253).
          url: input.kind === "teleconsult_soon" ? `/portal/teleconsultatie/${input.appointmentId}` : `/portal/programari/${input.appointmentId}`,
          tag: `programare-${input.appointmentId}`,
        },
      },
      sender,
    );
  } catch (err) {
    console.error("[schedule] appointment push failed:", err instanceof Error ? err.message : err);
    return { sent: 0 };
  }
}
