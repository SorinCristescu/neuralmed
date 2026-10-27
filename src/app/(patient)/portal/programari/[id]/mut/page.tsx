import { notFound, redirect } from "next/navigation";

import { PortalScreen } from "@/components/features/portal/shell/PortalScreen";
import { MoveSlotPicker } from "@/components/features/schedule/self-service/MoveSlotPicker";
import { moveMyAppointment } from "@/features/portal/server/appointment-actions";
import { getMyAppointment, getMyAppointmentFreeSlots } from "@/features/portal/server/actions";
import { byDay, callLineFor } from "@/features/schedule/move-days";
import { formatAppTime } from "@/lib/datetime";

export const metadata = { title: "Mutați programarea" };

// «Mut» in the portal (#86): the free hours of the same Medic, for the same
// visit type (the e-mail page's rule, #72). Past the deadline, or for a
// Programare no longer live, back to the Programare, which says why.

export default async function MovePortalAppointment({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [appt, free] = await Promise.all([getMyAppointment(id), getMyAppointmentFreeSlots(id)]);
  if (!appt) notFound();
  const back = `/portal/programari/${appt.id}`;
  if (!free.ok) redirect(back);

  const { page } = appt;
  const callLine = callLineFor(page.practicePhone);
  return (
    <PortalScreen
      title="Mutați programarea"
      section={{ label: "Programări", href: "/portal/programari" }}
      back={{ label: page.visitTypeName, href: back }}
    >
      <div className="grid gap-5 rounded-[var(--r-card)] border border-border-muted bg-card p-4 lg:border-border lg:p-6">
        <p className="text-sm text-muted-foreground">
          {page.visitTypeName}, cu {page.physicianName}, la {page.practiceName}. Acum:{" "}
          {formatAppTime(page.startsAt, "EEEE, d MMMM")}, ora {formatAppTime(page.startsAt, "HH:mm")}.
        </p>
        {free.slots.length > 0 ? (
          <MoveSlotPicker
            onMove={moveMyAppointment.bind(null, appt.id)}
            invalidLine="Programarea nu a fost găsită în contul dumneavoastră."
            days={byDay(free.slots)}
            backHref={back}
            callLine={callLine}
          />
        ) : (
          <p className="rounded-[var(--r-ctl)] border border-border-muted p-3 text-sm">
            {page.physicianName} nu mai are ore libere în următoarele 4 săptămâni. {callLine}
          </p>
        )}
      </div>
    </PortalScreen>
  );
}
