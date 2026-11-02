import { notFound } from "next/navigation";

import { AnswerReportForm } from "@/components/features/telemedicine/reports/AnswerReportForm";
import { ReportFacts } from "@/components/features/telemedicine/reports/ReportFacts";
import { telemedicineEnabled } from "@/features/telemedicine/eligibility";
import { DECISION_LABEL, REPORT_REASONS } from "@/features/telemedicine/reports";
import { cabinetReport } from "@/features/telemedicine/server/reports";
import { getPracticeContext } from "@/lib/auth/context";
import { formatAppTime } from "@/lib/datetime";

export const metadata = { title: "Semnalare «Nu s-a ținut»" };

// A patient's «Nu s-a ținut» (#256, Q-E2), for the cabinet: its Admin or the
// appointment's doctor reads the reason and the call's facts and gives the
// cabinet's version; then the NeuralMed team decides. The bell links here.
export default async function TeleconsultReportPage({ params }: { params: Promise<{ id: string }> }) {
  if (!telemedicineEnabled()) notFound();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const report = await cabinetReport(await getPracticeContext(), id);
  if (!report) notFound();
  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid max-w-3xl gap-6 p-8">
        <header className="grid gap-1">
          <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">Teleconsultație · semnalare</p>
          <h1 className="font-sans text-2xl font-bold tracking-tight">Pacientul spune că nu s-a ținut</h1>
          <p className="text-sm text-muted-foreground">
            Teleconsultația din {formatAppTime(report.startsAt)}, cu {report.physicianName}. Semnalată pe {formatAppTime(report.reportedAt)}.
          </p>
        </header>
        <section className="grid gap-2 border border-border-muted p-4">
          <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">Ce spune pacientul</p>
          <p className="text-sm font-medium">{REPORT_REASONS[report.reason]}</p>
          {report.patientNote && <p className="text-sm">{report.patientNote}</p>}
        </section>
        <section className="grid gap-2 border border-border-muted p-4">
          <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">Ce arată apelul</p>
          <ReportFacts facts={report.facts} />
        </section>
        {report.decision ? (
          <section role="status" className="grid gap-1 border border-border-muted bg-surface-card p-4 text-sm">
            <p>
              <b>Decizia echipei NeuralMed: {DECISION_LABEL[report.decision]}.</b> {report.decisionNote}
            </p>
            {report.cabinetVersion && <p className="text-muted-foreground">Versiunea cabinetului: {report.cabinetVersion}</p>}
          </section>
        ) : (
          <AnswerReportForm appointmentId={report.appointmentId} initial={report.cabinetVersion} />
        )}
      </div>
    </main>
  );
}
