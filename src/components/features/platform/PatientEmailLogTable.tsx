import { Badge } from "@/components/ui/badge";
import {
  PATIENT_EMAIL_KIND_LABEL,
  PATIENT_EMAIL_OUTCOME_LABEL,
  patientEmailErrorLabel,
  type PatientEmailKind,
  type PatientEmailOutcome,
} from "@/features/notifications/patient-email-kinds";
import type { PatientEmailLogRow } from "@/features/notifications/server/patient-email-log";
import { formatAppTime } from "@/lib/datetime";

const HEADERS = ["Ora", "Cabinet", "Tip", "Destinatar", "Rezultat", "ID Resend"];

const OUTCOME_VARIANT: Record<PatientEmailOutcome, "default" | "destructive" | "secondary"> = {
  sent: "default",
  failed: "destructive",
  skipped: "secondary",
};

// Platformă › Emailuri. Same shape as Platformă › Pacienți: only the rows
// scroll, under a sticky header.
export function PatientEmailLogTable({ rows }: { rows: PatientEmailLogRow[] }) {
  if (rows.length === 0) {
    return (
      <p className="font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
        Niciun email găsit.
      </p>
    );
  }

  return (
    <div
      data-doc="emails-log"
      className="min-h-0 flex-1 overflow-auto overscroll-contain border border-border-muted"
    >
      <table className="w-full border-collapse">
        <thead className="sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_var(--color-border-muted)]">
          <tr className="text-left">
            {HEADERS.map((h) => (
              <th
                key={h}
                scope="col"
                className="whitespace-nowrap p-3 font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground"
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const why = patientEmailErrorLabel(r.error);
            return (
              <tr key={r.id} className="border-b border-dashed border-border-muted">
                <td className="whitespace-nowrap p-3 text-sm tabular-nums text-muted-foreground">
                  {formatAppTime(r.createdAt, "d MMM yyyy, HH:mm")}
                </td>
                <td className="p-3 text-sm font-medium">{r.practiceName}</td>
                <td className="p-3 text-sm">{PATIENT_EMAIL_KIND_LABEL[r.kind as PatientEmailKind] ?? r.kind}</td>
                <td className="p-3 font-mono text-xs text-muted-foreground">{r.recipientMasked}</td>
                <td className="p-3">
                  <div className="grid justify-items-start gap-1">
                    <Badge variant={OUTCOME_VARIANT[r.outcome as PatientEmailOutcome] ?? "secondary"}>
                      {PATIENT_EMAIL_OUTCOME_LABEL[r.outcome as PatientEmailOutcome] ?? r.outcome}
                    </Badge>
                    {why && <span className="text-xs text-muted-foreground">{why}</span>}
                  </div>
                </td>
                <td className="p-3 font-mono text-xs text-muted-foreground">{r.resendId ?? "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
