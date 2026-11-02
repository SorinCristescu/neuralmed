import { formatAppTime } from "@/lib/datetime";

// After the call (#256, plan T7). Pure and client-safe: the doctor's close
// screen, the server and the portal share the words.

export type Outcome = "completed" | "converted" | "technical" | "patient_absent" | "doctor_absent";
/** What the doctor chooses when closing; «doctor_absent» is set by the cron. */
export type DoctorOutcome = Exclude<Outcome, "doctor_absent">;
/** A journal entry also records a move («Mută»), which is not an outcome. */
export type JournalOutcome = DoctorOutcome | "moved";

export const DOCTOR_OUTCOMES: readonly DoctorOutcome[] = ["completed", "converted", "technical", "patient_absent"];

/** For the Fișa and the cabinet. */
export const OUTCOME_LABEL: Record<Outcome | "moved", string> = {
  completed: "Încheiată normal",
  converted: "Transformată în consultație la cabinet",
  moved: "Mutată",
  technical: "Neefectuată (motive tehnice)",
  patient_absent: "Pacientul nu a venit",
  doctor_absent: "Medicul nu a intrat",
};

/** For the patient, on the Programare's page (Q-B9). */
export const PATIENT_OUTCOME_TEXT: Record<Outcome, string> = {
  completed: "Teleconsultația s-a încheiat. Documentele emise de medic sunt în fișa dumneavoastră.",
  converted: "Medicul vă recomandă o consultație la cabinet. Cabinetul vă contactează pentru programare.",
  technical: "Teleconsultația nu s-a putut ține din motive tehnice. Cabinetul vă contactează pentru o nouă oră.",
  patient_absent: "Teleconsultația a fost marcată ca ratată: nu ați intrat în apel.",
  doctor_absent: "Medicul nu a putut intra în teleconsultație. Ne cerem scuze; cabinetul vă contactează pentru o nouă oră.",
};

/** The doctor may mark «Pacientul nu a venit» this long after the start (Q-B10). */
export const PATIENT_ABSENT_AFTER_MINUTES = 10;
/** A doctor not in the call this long after the start: marked automatically. */
export const DOCTOR_ABSENT_AFTER_MINUTES = 15;

export function canMarkPatientAbsent(s: { startsAt: Date; admittedAt: Date | null }, now: Date = new Date()): boolean {
  return s.admittedAt === null && now.getTime() >= s.startsAt.getTime() + PATIENT_ABSENT_AFTER_MINUTES * 60_000;
}

/** The appointment's status after the outcome: held; not held by the patient; not held by the cabinet. */
export function appointmentStatusFor(outcome: Outcome): "completed" | "no_show" | "cancelled" {
  if (outcome === "completed" || outcome === "converted") return "completed";
  if (outcome === "patient_absent") return "no_show";
  return "cancelled";
}

export type JournalIncident = { at: string; kind: string; side: string };

/** The journal of HG 1133 art. 10, as frozen in tier2.teleconsult_journals.journal. */
export type Journal = {
  provider: string;
  startedAt: string | null;
  endedAt: string;
  physicianName: string;
  patientName: string;
  identityVerifiedAt: string | null;
  documents: { id: string; title: string }[];
  incidents: JournalIncident[];
  reason: string | null;
};

export function buildJournal(input: {
  provider: string;
  admittedAt: Date | null;
  doctorJoinedAt: Date | null;
  endedAt: Date;
  physicianName: string;
  patientName: string;
  identityVerifiedAt: Date | null;
  documents: { id: string; title: string }[];
  incidents: JournalIncident[];
  reason: string | null;
}): Journal {
  const started = input.admittedAt ?? input.doctorJoinedAt;
  return {
    provider: input.provider,
    startedAt: started?.toISOString() ?? null,
    endedAt: input.endedAt.toISOString(),
    physicianName: input.physicianName,
    patientName: input.patientName,
    identityVerifiedAt: input.identityVerifiedAt?.toISOString() ?? null,
    documents: input.documents,
    incidents: input.incidents,
    reason: input.reason?.trim() || null,
  };
}

const INCIDENT_LABEL: Record<string, string> = {
  reconnecting: "Reconectare",
  reconnected: "legătură refăcută",
  connection_lost: "legătură pierdută",
};
const SIDE_LABEL: Record<string, string> = { patient: "pacient", doctor: "medic" };

const hm = (iso: string) => formatAppTime(iso, "HH:mm");

/** The journal, line by line, as the Fișa shows it. */
export function journalLines(j: Journal): { label: string; value: string }[] {
  const start = j.startedAt ?? j.endedAt;
  const lines = [
    { label: "Canal", value: j.provider === "whereby" ? "Video (Whereby), din portal" : "Video (simulat, demo), din portal" },
    { label: "Interval", value: `${formatAppTime(start, "d MMMM yyyy")}, ${hm(start)} – ${hm(j.endedAt)}` },
    {
      label: "Participanți",
      value: `${j.physicianName}; ${j.patientName} (${j.identityVerifiedAt ? `identitate verificată ${hm(j.identityVerifiedAt)}` : "identitate neverificată"})`,
    },
    { label: "Documente", value: j.documents.length ? j.documents.map((d) => d.title).join("; ") : "niciunul" },
    {
      label: "Incidente",
      value: j.incidents.length
        ? j.incidents
            .map((i) => `${INCIDENT_LABEL[i.kind] ?? i.kind} ${hm(i.at)} (${SIDE_LABEL[i.side] ?? i.side})`)
            .join("; ")
        : "niciunul",
    },
  ];
  if (j.reason) lines.push({ label: "Motiv", value: j.reason });
  return lines;
}
