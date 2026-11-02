import Link from "next/link";

import { PATIENT_OUTCOME_TEXT } from "@/features/telemedicine/outcome";
import { DECISION_LABEL, REPORT_REASONS } from "@/features/telemedicine/reports";
import { formatAppTime } from "@/lib/datetime";

import { ReportNotHeld } from "./reports/ReportNotHeld";
import type { TeleconsultBlock } from "@/features/telemedicine/server/portal";

// The patient's screen after a Teleconsultație (#256, Q-B9): how it ended,
// where the documents and the doctor's note are (they reach the Fișa in the
// portal on their own, with an e-mail), and the way to book again.
export function TeleconsultAfter({ block }: { block: TeleconsultBlock }) {
  if (!block.outcome) return null;
  const held = block.outcome === "completed" || block.outcome === "converted";
  return (
    <section
      className="grid gap-3 rounded-[var(--r-card)] border border-border-muted bg-card p-4 lg:border-border lg:p-6"
      data-doc="dupa-teleconsultatie"
    >
      <h2 className="text-base font-medium">După teleconsultație</h2>
      <p className="text-sm">{PATIENT_OUTCOME_TEXT[block.outcome]}</p>
      <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        {held && (
          <Link href={`/portal/persoana/${block.patientId}?parte=fisa`} className="text-primary underline-offset-4 hover:underline">
            Documentele și nota medicului
          </Link>
        )}
        <Link href="/portal/programari/noua" className="text-primary underline-offset-4 hover:underline">
          {held ? "Programați controlul" : "Programați din nou"}
        </Link>
      </div>
      {!held && <p className="text-xs text-muted-foreground">Întrebări: {block.contact}.</p>}
      {block.report ? (
        <div role="status" className="grid gap-1 rounded-[var(--r-ctl)] bg-surface-card p-3 text-sm" data-doc="semnalare-trimisa">
          <p>
            Ați semnalat pe {formatAppTime(block.report.reportedAt, "d MMMM, 'ora' HH:mm")}: {REPORT_REASONS[block.report.reason]}.
          </p>
          <p className="text-muted-foreground">
            {block.report.decision
              ? `Decizia echipei NeuralMed: ${DECISION_LABEL[block.report.decision]}.${block.report.decisionNote ? ` ${block.report.decisionNote}` : ""}`
              : "Cabinetul își spune versiunea, apoi echipa NeuralMed decide. Vedeți decizia aici."}
          </p>
        </div>
      ) : (
        block.canReport && <ReportNotHeld appointmentId={block.appointmentId} />
      )}
    </section>
  );
}
