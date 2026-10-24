import { PatientEmailLogFilters } from "@/components/features/platform/PatientEmailLogFilters";
import { PatientEmailLogTable } from "@/components/features/platform/PatientEmailLogTable";
import { PATIENT_EMAIL_OUTCOMES } from "@/features/notifications/patient-email-kinds";
import {
  listPatientEmailLog,
  listPatientEmailPractices,
  PATIENT_EMAIL_LOG_LIMIT,
} from "@/features/notifications/server/patient-email-log";
import { requirePlatformCap } from "@/lib/auth/platform-context";

export const metadata = { title: "Emailuri către pacienți" };
export const dynamic = "force-dynamic";

// Platformă › Emailuri (ticket #68): the jurnalul emailurilor, one row per
// e-mail to a Pacient, newest first, so the team can answer "n-am primit
// nimic". The URL is the filter state (Cabinet, Rezultat). Tier1 only: no
// message content, the recipient masked.
export default async function PlatformEmailsPage({
  searchParams,
}: {
  searchParams: Promise<{ cabinet?: string; result?: string }>;
}) {
  await requirePlatformCap("clients");
  const { cabinet, result } = await searchParams;
  const cabinets = await listPatientEmailPractices();
  const practiceId = cabinets.find((c) => c.id === cabinet)?.id;
  const outcome = PATIENT_EMAIL_OUTCOMES.find((o) => o === result);
  const rows = await listPatientEmailLog({ practiceId, outcome });

  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex min-h-0 flex-1 flex-col gap-4 p-8">
        <header className="grid shrink-0 gap-1">
          <h1 className="font-mono text-sm font-medium uppercase tracking-[0.04em]">
            Emailuri către pacienți ({rows.length})
          </h1>
          <p className="text-sm text-muted-foreground">
            Fiecare email trimis unui pacient, cu rezultatul lui. Destinatarul e mascat; conținutul nu se
            păstrează.
            {rows.length === PATIENT_EMAIL_LOG_LIMIT && ` Se văd ultimele ${PATIENT_EMAIL_LOG_LIMIT}.`}
          </p>
        </header>

        <PatientEmailLogFilters cabinets={cabinets} cabinet={practiceId ?? "all"} result={outcome ?? "all"} />

        <PatientEmailLogTable rows={rows} />
      </div>
    </main>
  );
}
