import { redirect } from "next/navigation";

import { appointmentPagePath } from "@/features/schedule/server/action-key";
import { freeSlotsByKey, openAppointmentByKey } from "@/features/schedule/server/action-link";
import { formatAppTime } from "@/lib/datetime";

import { InvalidLink, Shell } from "../Shell";
import { MoveSlotPicker, type MoveDay } from "./MoveSlotPicker";

export const metadata = { title: "Mutați programarea", robots: { index: false } };
export const dynamic = "force-dynamic";

// «Mut» from the Programare's page (ticket #72, spec #65): the free hours of
// the same Medic, for the same visit type, from the slot engine. Opening it
// changes nothing (mail scanners open links); only «Da, mut» moves. Past the
// Cabinet's deadline, or for a Programare no longer live, it goes back to
// /programare/<key>, which says why and gives the Cabinet's phone.

export default async function MovePage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const [page, free] = await Promise.all([openAppointmentByKey(key), freeSlotsByKey(key)]);

  if (!page.found) {
    return (
      <Shell>
        <InvalidLink />
      </Shell>
    );
  }
  const back = appointmentPagePath(key);
  if (!free.ok) redirect(back);

  const phone = page.practicePhone;
  const callLine = phone ? `Sunați la cabinet, la ${phone}.` : "Vă rugăm să sunați la cabinet.";

  return (
    <Shell>
      <div className="grid gap-2">
        <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">{page.practiceName}</p>
        <h1 className="text-2xl font-medium text-balance">Mutați programarea</h1>
        <p className="text-sm text-muted-foreground">
          {page.visitTypeName}, cu {page.physicianName}. Acum:{" "}
          {formatAppTime(page.startsAt, "EEEE, d MMMM")}, ora {formatAppTime(page.startsAt, "HH:mm")}.
        </p>
      </div>
      {free.slots.length > 0 ? (
        <MoveSlotPicker appointmentKey={key} days={byDay(free.slots)} backHref={back} callLine={callLine} />
      ) : (
        <div className="grid gap-3">
          <p className="border border-border-muted p-3 text-sm">
            {page.physicianName} nu mai are ore libere în următoarele 4 săptămâni. {callLine}
          </p>
        </div>
      )}
    </Shell>
  );
}

/** The free hours, by the Cabinet's calendar day, as the page shows them. */
function byDay(slots: { startsAt: Date }[]): MoveDay[] {
  const days: MoveDay[] = [];
  for (const s of slots) {
    const id = formatAppTime(s.startsAt, "yyyy-MM-dd");
    let day = days.at(-1);
    if (day?.id !== id) {
      day = { id, label: formatAppTime(s.startsAt, "EEE, d MMM"), longLabel: formatAppTime(s.startsAt, "EEEE, d MMMM"), times: [] };
      days.push(day);
    }
    day.times.push({ startsAt: s.startsAt.toISOString(), label: formatAppTime(s.startsAt, "HH:mm") });
  }
  return days;
}
