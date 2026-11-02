import { notFound } from "next/navigation";

import { PortalScreen } from "@/components/features/portal/shell/PortalScreen";
import { Badge, STATUS } from "@/components/features/portal/shell/pieces";
import { AppointmentButtons } from "@/components/features/schedule/self-service/AppointmentButtons";
import { cancelMyAppointment, confirmMyAppointment } from "@/features/portal/server/appointment-actions";
import { InvitationForms } from "@/components/features/onboarding/InvitationForms";
import { submitMyForm } from "@/features/portal/server/form-actions";
import { getMyAppointment, getMyAppointmentForms, getMyTeleconsult, getPortalFamily } from "@/features/portal/server/actions";
import { TeleconsultAcceptance } from "@/components/features/portal/shell/TeleconsultAcceptance";
import { TeleconsultAfter } from "@/components/features/telemedicine/TeleconsultAfter";
import { TeleconsultChat } from "@/components/features/telemedicine/chat/TeleconsultChat";
import { callLineFor, deadlineLine } from "@/features/schedule/move-days";
import { formatAppTime } from "@/lib/datetime";

export const metadata = { title: "Programarea" };

// One Programare of the account (#86): where the e-mails' buttons lead once
// patient accounts are on. «Confirm prezența», «Mut» and «Anulez», until the
// Cabinet's deadline, through the same rules as the e-mail's page. A
// Programare that is not the account's is a 404, like one that does not exist.

const NOT_FOUND = "Programarea nu a fost găsită în contul dumneavoastră.";

export default async function PortalAppointment({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ mutata?: string; noua?: string }>;
}) {
  const [{ id }, { mutata, noua }] = await Promise.all([params, searchParams]);
  const [appt, family, forms, teleconsult] = await Promise.all([
    getMyAppointment(id),
    getPortalFamily(),
    getMyAppointmentForms(id),
    getMyTeleconsult(id),
  ]);
  if (!appt) notFound();

  const { page } = appt;
  const person = family.find((p) => p.id === appt.patientId);
  const live = page.state === "booked" || page.state === "confirmed";
  const callLine = callLineFor(page.practicePhone);
  const st = STATUS[appt.status];
  const details: [string, string][] = [
    ...(person && family.length > 1 ? [["Pentru", person.fullName] as [string, string]] : []),
    ["Ziua", formatAppTime(page.startsAt, "EEEE, d MMMM yyyy")],
    ["Ora", formatAppTime(page.startsAt, "HH:mm")],
    ["Medic", page.physicianName],
    ["Cabinet", page.practiceName],
    // A Teleconsultație (#252) happens in the portal, not at the address.
    ...(appt.modality === "video"
      ? [["Unde", "Teleconsultație (video), din portal"] as [string, string]]
      : page.address
        ? [["Adresa", page.address] as [string, string]]
        : []),
    ...(page.practicePhone ? [["Telefon", page.practicePhone] as [string, string]] : []),
  ];
  const stateLine =
    noua && live
      ? "Programarea a fost făcută. Primiți confirmarea pe email."
      : mutata && live
      ? "Programarea a fost mutată. Noua oră este cea de mai sus."
      : page.state === "confirmed"
        ? "Prezența este confirmată. Vă așteptăm."
        : null;

  return (
    <PortalScreen
      title={page.visitTypeName}
      section={{ label: "Programări", href: "/portal/programari" }}
      back={{ label: "Programări", href: "/portal/programari" }}
    >
      <div className="grid gap-4 rounded-[var(--r-card)] border border-border-muted bg-card p-4 lg:border-border lg:p-6" data-doc="programare-portal">
        <Badge tone={st.tone}>{st.label}</Badge>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2 text-sm">
          {details.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="min-w-0 break-words">{value}</dd>
            </div>
          ))}
        </dl>
        {stateLine && (
          <p role="status" className="rounded-[var(--r-ctl)] border border-success bg-success-soft p-3 text-sm">
            {stateLine}
          </p>
        )}
        <AppointmentButtons
          onConfirm={confirmMyAppointment.bind(null, appt.id)}
          onCancel={cancelMyAppointment.bind(null, appt.id)}
          invalidLine={NOT_FOUND}
          canConfirm={page.canConfirm}
          canCancel={page.canCancel}
          moveHref={page.canMove ? `/portal/programari/${appt.id}/mut` : null}
          callLine={callLine}
        />
        {live && (
          <p className="text-sm text-muted-foreground">
            {deadlineLine(page.canCancel || page.canMove, page.cancelHours, page.practicePhone, "din portal")}
          </p>
        )}
      </div>

      {teleconsult && <TeleconsultAfter block={teleconsult} />}
      {teleconsult && <TeleconsultAcceptance block={teleconsult} />}
      {/* The chat with the doctor, from the booking until the call ends (#254). */}
      {teleconsult && (
        <section className="grid gap-3 rounded-[var(--r-card)] border border-border-muted bg-card p-4 lg:border-border lg:p-6" data-doc="mesaje-teleconsultatie">
          <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">Mesaje cu {teleconsult.doctor.name}</h2>
          <TeleconsultChat appointmentId={teleconsult.appointmentId} side="patient" otherName={teleconsult.doctor.name} className="max-h-[28rem]" />
        </section>
      )}

      {/* The forms this Programare owes (#88): where the invitation e-mail leads. */}
      {live && forms && (forms.forms.length > 0 || forms.inOffice.length > 0) && (
        <section
          id="formulare"
          className="grid gap-4 rounded-[var(--r-card)] border border-primary bg-card p-4 lg:p-6"
          data-doc="formulare-portal"
        >
          <InvitationForms
            embedded
            submit={submitMyForm}
            practiceName="Formulare de completat"
            forms={forms.forms}
            inOffice={forms.inOffice}
            forChild={forms.forChild}
            guardianDeclaration={forms.guardianDeclaration}
          />
        </section>
      )}
    </PortalScreen>
  );
}
