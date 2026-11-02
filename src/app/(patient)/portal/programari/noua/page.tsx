import { NewAppointment } from "@/components/features/portal/shell/NewAppointment";
import { PortalScreen } from "@/components/features/portal/shell/PortalScreen";
import { Empty } from "@/components/features/portal/shell/pieces";
import { getBookingOptions } from "@/features/portal/server/actions";

export const metadata = { title: "Programare nouă" };

// «Programare nouă» (ticket #87): at a Cabinet where the person is already a
// Pacient, for the visit types it allows online, at a free hour.

export default async function NewPortalAppointment({ searchParams }: { searchParams: Promise<{ mod?: string }> }) {
  const people = await getBookingOptions();
  const { mod } = await searchParams;
  return (
    <PortalScreen
      title="Programare nouă"
      section={{ label: "Programări", href: "/portal/programari" }}
      back={{ label: "Programări", href: "/portal/programari" }}
    >
      {people.length === 0 ? (
        <Empty>Cabinetele dumneavoastră nu primesc încă programări online. Sunați la cabinet.</Empty>
      ) : (
        <div className="rounded-[var(--r-card)] border border-border-muted bg-card p-4 lg:border-border lg:p-6">
          <NewAppointment people={people} initialMode={mod === "video" ? "video" : undefined} />
        </div>
      )}
    </PortalScreen>
  );
}
