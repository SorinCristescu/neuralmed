import Link from "next/link";
import { notFound } from "next/navigation";

import { PortalScreen } from "@/components/features/portal/shell/PortalScreen";
import { PatientCallLoader } from "@/components/features/telemedicine/call/PatientCallLoader";
import { getMyCall } from "@/features/telemedicine/server/call-actions";
import { JOIN_OPENS_MINUTES } from "@/features/telemedicine/call-window";
import { formatAppTime } from "@/lib/datetime";

export const metadata = { title: "Teleconsultație" };

// The way into a Teleconsultație (#253): the camera check, the waiting room
// and the call, on one page. Only the account's own Programare, after the
// HG 1133 information was accepted, from 10 minutes before (Q-B4).

export default async function TeleconsultPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const access = await getMyCall(id);
  const back = { label: "Programarea", href: `/portal/programari/${id}` };
  if (!access.ok && (access.reason === "not_found" || access.reason === "not_video" || access.reason === "unavailable")) notFound();

  if (!access.ok) {
    const opens = access.startsAt
      ? formatAppTime(new Date(new Date(access.startsAt).getTime() - JOIN_OPENS_MINUTES * 60_000), "HH:mm")
      : null;
    const line =
      access.reason === "consent"
        ? "Înainte de apel, citiți informațiile și dați-vă acordul pe pagina programării."
        : access.reason === "early"
          ? `Intrarea se deschide la ${opens}, cu ${JOIN_OPENS_MINUTES} minute înainte. Primiți un memento atunci.`
          : access.reason === "cancelled"
            ? "Programarea a fost anulată."
            : "Teleconsultația s-a încheiat.";
    return (
      <PortalScreen title="Teleconsultație" back={back} section={{ label: "Programări", href: "/portal/programari" }}>
        <div className="grid gap-3 rounded-[var(--r-card)] border border-border-muted bg-card p-4">
          <p className="text-sm">{line}</p>
          <Link href={back.href} className="text-sm text-primary underline-offset-4 hover:underline">
            {access.reason === "consent" ? "Citiți și acceptați" : "Înapoi la programare"}
          </Link>
        </div>
      </PortalScreen>
    );
  }

  return (
    <PortalScreen
      title="Teleconsultație"
      subtitle={`${access.physicianName} · ${formatAppTime(new Date(access.startsAt), "HH:mm")}`}
      back={back}
      section={{ label: "Programări", href: "/portal/programari" }}
    >
      <PatientCallLoader
        appointmentId={access.appointmentId}
        provider={access.provider}
        roomUrl={access.roomUrl}
        physicianName={access.physicianName}
        practiceName={access.practiceName}
      />
    </PortalScreen>
  );
}
