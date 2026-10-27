import { PortalScreen } from "@/components/features/portal/shell/PortalScreen";
import { AppointmentCard, Empty, isUpcoming, LinkSegments, PersonChips } from "@/components/features/portal/shell/pieces";
import Link from "next/link";

import { nmButtonVariants } from "@/components/nm/button";
import { getBookingOptions, getPortalAppointments, getPortalFamily } from "@/features/portal/server/actions";

export const metadata = { title: "Programări" };

// Every Programare of the family, at every cabinet (#142). Each opens its
// page, with «Confirm prezența», «Mut» and «Anulez» (#86); «Programare
// nouă» books one where a Cabinet allows it online (#87).

export default async function PortalAppointments({ searchParams }: { searchParams: Promise<{ persoana?: string; cand?: string }> }) {
  const { persoana, cand } = await searchParams;
  const [family, appointments, bookable] = await Promise.all([getPortalFamily(), getPortalAppointments(), getBookingOptions()]);
  const who = family.some((p) => p.id === persoana) ? persoana! : null;
  const past = cand === "trecute";

  const href = (next: { persoana?: string | null; cand?: string | null }) => {
    const q = new URLSearchParams();
    const p = next.persoana === undefined ? who : next.persoana;
    const c = next.cand === undefined ? (past ? "trecute" : null) : next.cand;
    if (p) q.set("persoana", p);
    if (c) q.set("cand", c);
    const s = q.toString();
    return s ? `/portal/programari?${s}` : "/portal/programari";
  };

  const mine = appointments.filter((a) => !who || a.patientId === who);
  const list = past ? mine.filter((a) => !isUpcoming(a)).reverse() : mine.filter((a) => isUpcoming(a));

  return (
    <PortalScreen
      title="Programări"
      section={{ label: "Programări", href: "/portal/programari" }}
      action={
        bookable.length > 0 ? (
          <Link href="/portal/programari/noua" transitionTypes={["nav-forward"]} data-slot="nm-button" className={nmButtonVariants({ size: "sm" })}>
            Programare nouă
          </Link>
        ) : undefined
      }
    >
      {family.length > 1 && <PersonChips people={family} current={who} hrefFor={(id) => href({ persoana: id })} />}
      <LinkSegments
        size="sm"
        options={[
          { label: "Viitoare", href: href({ cand: null }), on: !past },
          { label: "Trecute", href: href({ cand: "trecute" }), on: past },
        ]}
      />
      {list.length === 0 ? (
        <Empty>{past ? "Nicio programare trecută" : "Nicio programare viitoare"}</Empty>
      ) : (
        <div className="grid gap-3">
          {list.map((a) => (
            <AppointmentCard key={a.id} a={a} people={family} showPerson={family.length > 1} />
          ))}
        </div>
      )}
    </PortalScreen>
  );
}
