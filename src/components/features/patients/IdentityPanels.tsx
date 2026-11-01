import { insuredCategoryLabel } from "@/features/forms/cnas-insured-categories";
import type { PatientIdentity } from "@/features/patients/server/medical-record";
import type { PatientAppointment } from "@/features/schedule/server/appointments";
import { formatAppTime } from "@/lib/datetime";
import { STATUS_LABEL_RO } from "@/components/features/schedule/calendar/types";

// What each status means for the reception: the badge's hint.
const APPOINTMENT_STATUS_HINT: Record<string, string> = {
  booked: "Făcută, încă neconfirmată de pacient",
  confirmed: "Pacientul a confirmat că vine",
  completed: "Consultația a avut loc",
  no_show: "Pacientul nu s-a prezentat",
  cancelled: "Anulată; ora a fost eliberată",
};
import { Datum, day, EmptyState, SectionTitle, StatusPill } from "./record-ui";

// The non-clinical side of the Fișa pacientului (spec #1, D19): Datele de
// identitate and the patient's appointments. Every member of the cabinet sees
// these; Recepția sees nothing else. Server components; no client JS.

const SEX_LABEL: Record<string, string> = {
  M: "Masculin",
  F: "Feminin",
  unspecified: "Nespecificat",
};
const ID_DOC_LABEL: Record<string, string> = { CI: "CI", passport: "Pașaport", other: "Alt act" };

/**
 * Date de identificare și asigurare. `showExemption` is off for a member
 * without a clinical role: the exemption basis can name a chronic illness,
 * so the row is left out (and the server never read it).
 */
export function IdentityInsuranceSection({
  identity,
  insurance,
  showExemption,
}: PatientIdentity & { showExemption: boolean }) {
  const idDoc =
    identity.idDocNumber &&
    `${ID_DOC_LABEL[identity.idDocType ?? ""] ?? identity.idDocType ?? ""} ${identity.idDocNumber}`.trim();
  const validity =
    insurance && (insurance.validFrom || insurance.validTo)
      ? `${day(insurance.validFrom) ?? "—"} – ${day(insurance.validTo) ?? "prezent"}`
      : null;

  return (
    <section className="grid gap-2">
      <SectionTitle>Date de identificare și asigurare</SectionTitle>
      <dl className="grid grid-cols-2 gap-x-8 gap-y-3 border border-border-muted bg-card p-4 md:grid-cols-4">
        <Datum label="Sex" value={identity.sex ? (SEX_LABEL[identity.sex] ?? identity.sex) : null} />
        <Datum label="Cetățenie" value={identity.citizenship} />
        <Datum label="Act de identitate" value={idDoc || null} />
        <Datum label="Cod intern" value={identity.internalCode} />
        <div className="col-span-2 min-w-0">
          <Datum label="Adresă" value={identity.address} />
        </div>
        <Datum label="Medic de familie" value={identity.familyDoctor} />
        <Datum label="În evidență din" value={day(identity.firstSeenAt)} />
        <Datum label="Asigurat" value={insurance ? (insurance.insured ? "Da" : "Nu") : null} />
        <Datum label="Casa de asigurări" value={insurance?.houseCode ?? null} />
        <Datum label="Categorie" value={insuredCategoryLabel(insurance?.category)} />
        {showExemption && <Datum label="Scutire" value={insurance?.exemptionBasis ?? null} />}
        <Datum label="Valabilitate" value={validity} />
        <div className="col-span-2 min-w-0 md:col-span-3">
          <Datum
            label="Verificat"
            value={
              insurance?.verifiedAt
                ? `${day(insurance.verifiedAt)}${insurance.verifiedSource ? ` · ${insurance.verifiedSource}` : ""}`
                : null
            }
          />
        </div>
      </dl>
    </section>
  );
}


/** The patient's appointments in this cabinet: when, with whom, for what, and how it ended. */
export function PatientAppointmentsPanel({ appointments }: { appointments: PatientAppointment[] }) {
  if (appointments.length === 0) {
    return <EmptyState>Nicio programare în acest cabinet.</EmptyState>;
  }
  return (
    <section className="grid gap-2">
      <SectionTitle>Programări ({appointments.length})</SectionTitle>
      <ul className="grid gap-px border border-border-muted bg-border-muted">
        {appointments.map((a) => (
          <li key={a.id} className="flex items-center justify-between gap-4 bg-card p-4">
            <span className="min-w-0">
              <span className="block truncate font-mono text-sm text-foreground">
                {formatAppTime(a.startsAt)}
              </span>
              <span className="block truncate font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                {a.physicianName} · {a.visitTypeName}
              </span>
            </span>
            <StatusPill hint={APPOINTMENT_STATUS_HINT[a.status]}>
              {STATUS_LABEL_RO[a.status] ?? a.status}
            </StatusPill>
          </li>
        ))}
      </ul>
    </section>
  );
}
