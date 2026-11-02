import { redirect } from "next/navigation";

import { PortalIdentityForm } from "@/components/features/portal/PortalIdentityForm";
import { CONTACT_MESSAGE } from "@/components/features/portal/portalLinkCopy";
import { PortalScreen } from "@/components/features/portal/shell/PortalScreen";
import { Folder, isUpcoming, List, Row, Section } from "@/components/features/portal/shell/pieces";
import { LinkQuestions } from "@/components/features/portal/shell/LinkQuestions";
import { NotYetAPatient } from "@/components/features/portal/shell/NotYetAPatient";
import {
  deliverMyProfile,
  getLinkQuestions,
  getMyFollowupsDue,
  getMyFormsDue,
  getBookingOptions,
  getPortalAppointments,
  getPortalFamily,
  getPortalLinkState,
} from "@/features/portal/server/actions";
import { formatAppTime } from "@/lib/datetime";

export const metadata = { title: "Portal pacient" };

// The portal's start screen (#142, DESIGN.md § 14): Familia mea, one folder
// per person the account sees (#82), each opening into that person's screen.
// Auth is Clerk (email code, no password; the proxy gate requires a session);
// the account↔record binding happens on first load from Clerk-VERIFIED
// phone/email only, and RLS makes anything beyond the account's own Pacienți
// unreachable.

const HOME = { label: "Acasă", href: "/portal" };

export default async function PortalHome({ searchParams }: { searchParams: Promise<{ pacient?: string }> }) {
  // Links from before the folders (#82) opened a person with ?pacient=.
  const { pacient } = await searchParams;
  if (pacient) redirect(`/portal/persoana/${encodeURIComponent(pacient)}`);

  // The questions first: answering them can link records (#83).
  const questions = await getLinkQuestions();
  const [family, appointments, formsDue, followups, booking] = await Promise.all([
    getPortalFamily(),
    getPortalAppointments(),
    getMyFormsDue(),
    getMyFollowupsDue(),
    getBookingOptions(),
  ]);
  // Teleconsultații (#252, Q-B1): a row of its own when a cabinet of the family offers them.
  const teleconsult = booking.some((p) => p.practices.some((c) => c.visitTypes.some((t) => t.modality === "video")));

  if (family.length === 0 && questions.length > 0) {
    return (
      <PortalScreen title="Bun venit" section={HOME}>
        <LinkQuestions questions={questions} />
      </PortalScreen>
    );
  }

  if (family.length === 0) {
    // Several patients of a cabinet on this phone or email (a family): the
    // portal asks who is signing in before it opens a record (spec #1, D13).
    const state = await getPortalLinkState();
    return (
      <PortalScreen title="Portal pacient" section={HOME}>
        <div className="grid max-w-md gap-3 rounded-[var(--r-card)] border border-border-muted bg-card p-6">
          {state === "ask" || state === "retry" ? (
            <>
              <p className="text-sm text-muted-foreground">
                Pe acest număr de telefon sau email sunt mai mulți pacienți. Spuneți-ne cine sunteți, ca să vă deschidem fișa
                dumneavoastră, nu a altui membru al familiei.
              </p>
              <PortalIdentityForm afterFailure={state === "retry"} />
            </>
          ) : state === "contact" ? (
            <p role="status" className="text-sm text-muted-foreground">
              {CONTACT_MESSAGE}
            </p>
          ) : (
            <NotYetAPatient />
          )}
        </div>
      </PortalScreen>
    );
  }

  // Records linked since the last visit receive the account's profile (#85).
  await deliverMyProfile();

  const today = formatAppTime(new Date(), "EEEE, d MMMM");
  const nextOf = (id: string) => appointments.filter((a) => a.patientId === id && isUpcoming(a))[0];
  const toFill = formsDue.flatMap((due) => {
    const appointment = appointments.find((a) => a.id === due.appointmentId && isUpcoming(a));
    return due.toFill > 0 && appointment ? [{ due, appointment, person: family.find((p) => p.id === due.patientId) }] : [];
  });
  const cabinets = [...new Map(family.flatMap((p) => p.practices).map((c) => [c.id, c])).values()];

  return (
    <PortalScreen title="Familia mea" subtitle={today.charAt(0).toUpperCase() + today.slice(1)} section={HOME}>
      {questions.length > 0 && <LinkQuestions questions={questions} />}
      {/* The forms the family still owes (#88), each opening its Programare,
          and the follow-ups waiting for an answer (#93). */}
      {(toFill.length > 0 || followups.length > 0) && (
        <Section title="De completat">
          <List>
            {followups.map((f) => (
              <Row
                key={f.id}
                href={`/portal/follow-up/${f.id}`}
                title={`${f.title}${family.length > 1 ? ` · ${f.personName}` : ""}`}
                subtitle={`Întrebări de la ${f.physicianName} · ${f.practiceName}`}
              />
            ))}
            {toFill.map(({ due, appointment, person }) => (
              <Row
                key={due.appointmentId}
                href={`/portal/programari/${due.appointmentId}#formulare`}
                title={`${due.toFill === 1 ? "Un formular" : `${due.toFill} formulare`}${family.length > 1 && person ? ` pentru ${person.fullName}` : ""}`}
                subtitle={`${appointment.visitTypeName} · ${formatAppTime(appointment.startsAt, "EEEE, d MMMM, 'ora' HH:mm")}`}
              />
            ))}
          </List>
        </Section>
      )}
      <div className="grid gap-5 md:grid-cols-2">
        {family.map((p) => (
          <Folder key={p.id} person={p} people={family} next={nextOf(p.id)} />
        ))}
      </div>
      {teleconsult && (
        <Section title="Teleconsultație">
          <List>
            <Row href="/portal/programari/noua?mod=video" title="Programați o teleconsultație" subtitle="Consultație prin video, de acasă" />
          </List>
        </Section>
      )}
      {cabinets.length > 0 && (
        <Section title="Cabinetele dumneavoastră">
          <List>
            {cabinets.map((c) => (
              <Row key={c.id} title={c.name} />
            ))}
          </List>
        </Section>
      )}
    </PortalScreen>
  );
}
