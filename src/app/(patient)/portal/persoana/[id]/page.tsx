import { ViewTransition } from "react";
import { notFound } from "next/navigation";

import { PortabilityCard } from "@/components/features/portability/PortabilityCard";
import { PortalScreen } from "@/components/features/portal/shell/PortalScreen";
import { RecordView } from "@/components/features/portal/shell/RecordView";
import {
  AppointmentCard,
  Avatar,
  colorOf,
  Empty,
  famInk,
  famSoft,
  isUpcoming,
  LinkSegments,
  relationLabel,
} from "@/components/features/portal/shell/pieces";
import { getPortalAppointments, getPortalFamily, getPortalRecord } from "@/features/portal/server/actions";
import { getPortabilityView } from "@/features/portability/server/actions";

export const metadata = { title: "Portal pacient" };

// One person of the account (#142): their folder, opened. The header keeps
// the folder's colour and morphs from it (ViewTransition name person-<id>);
// below, the person's parts: Programări (read-only until #86) and Fișa.
// Formulare joins with #88. A person the account is not linked to is a 404.

export default async function PersonPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ parte?: string; cand?: string }>;
}) {
  const [{ id }, { parte, cand }] = await Promise.all([params, searchParams]);
  const family = await getPortalFamily();
  const person = family.find((p) => p.id === id);
  if (!person) notFound();

  const color = colorOf(family, person.id);
  const part = parte === "fisa" ? "fisa" : "programari";
  const past = cand === "trecute";
  const base = `/portal/persoana/${person.id}`;

  return (
    <PortalScreen title={person.fullName} section={{ label: "Acasă", href: "/portal" }} back={{ label: "Acasă", href: "/portal" }}>
      <ViewTransition name={`person-${person.id}`} share="morph">
        <div className="flex items-center gap-4 rounded-[var(--r-card)] border border-border-muted p-5" style={{ background: famSoft(color) }}>
          <Avatar name={person.fullName} color={color} size="xl" />
          <div className="grid min-w-0 gap-0.5">
            <span className="font-mono text-xs" style={{ color: famInk(color) }}>
              {relationLabel(person)}
            </span>
            {person.practices.length > 0 && <span className="text-xs text-muted-foreground">{person.practices.map((c) => c.name).join(" · ")}</span>}
          </div>
        </div>
      </ViewTransition>

      <LinkSegments
        options={[
          { label: "Programări", href: base, on: part === "programari" },
          { label: "Fișa", href: `${base}?parte=fisa`, on: part === "fisa" },
        ]}
      />

      {part === "programari" ? (
        <Appointments personId={person.id} family={family} past={past} base={base} />
      ) : (
        <Record personId={person.id} self={person.relation === "self"} />
      )}
    </PortalScreen>
  );
}

async function Appointments({ personId, family, past, base }: { personId: string; family: Awaited<ReturnType<typeof getPortalFamily>>; past: boolean; base: string }) {
  const all = (await getPortalAppointments()).filter((a) => a.patientId === personId);
  const list = past ? all.filter((a) => !isUpcoming(a)).reverse() : all.filter((a) => isUpcoming(a));
  return (
    <div className="grid gap-4">
      <LinkSegments
        size="sm"
        options={[
          { label: "Viitoare", href: base, on: !past },
          { label: "Trecute", href: `${base}?cand=trecute`, on: past },
        ]}
      />
      {list.length === 0 ? (
        <Empty>{past ? "Nicio programare trecută" : "Nicio programare viitoare"}</Empty>
      ) : (
        <div className="grid gap-3">
          {list.map((a) => (
            <AppointmentCard key={a.id} a={a} people={family} showPerson={false} />
          ))}
        </div>
      )}
    </div>
  );
}

async function Record({ personId, self }: { personId: string; self: boolean }) {
  const [record, portability] = await Promise.all([
    getPortalRecord(personId),
    // Dark until the portability gate completes (PORTABILITY_ENABLED).
    self ? getPortabilityView().catch(() => null) : Promise.resolve(null),
  ]);
  if (!record) return <Empty>Fișa nu poate fi deschisă acum</Empty>;
  return (
    <div className="grid gap-6">
      {portability && <PortabilityCard view={portability} />}
      <RecordView record={record} />
    </div>
  );
}
