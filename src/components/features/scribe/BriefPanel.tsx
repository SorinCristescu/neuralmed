import { formatAppTime } from "@/lib/datetime";
import type { PreVisitBrief } from "@/features/scribe/server/brief";

// Pre-visit brief (TASK-089): read-only recap of the physician's own last
// confirmed visits with this patient — rendered above the intake panel in
// capture mode. Server component; confirmed content only (⚪ by design).

export function BriefPanel({ brief }: { brief: PreVisitBrief }) {
  if (brief.visits.length === 0) return null;
  return (
    <section className="grid gap-3 border border-border-muted bg-card p-6">
      <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
        Pe scurt — ultimele consultații confirmate
      </h2>
      <ol className="grid gap-3">
        {brief.visits.map((v) => (
          <li key={v.confirmedAt} className="grid gap-1 text-sm">
            <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
              {formatAppTime(v.confirmedAt, "d MMMM yyyy")}
            </p>
            {v.headline && <p className="text-foreground">{v.headline}</p>}
            {v.diagnoses.length > 0 && (
              <p className="text-muted-foreground">
                Diagnostic:{" "}
                {v.diagnoses.map((d) => `${d.code} — ${d.label}`).join("; ")}
              </p>
            )}
            {v.prescriptions.length > 0 && (
              <p className="text-muted-foreground">
                Tratament:{" "}
                {v.prescriptions
                  .map((p) => [p.drug, p.dose].filter(Boolean).join(" "))
                  .join("; ")}
              </p>
            )}
          </li>
        ))}
      </ol>
      <p className="text-[11px] text-faint">
        Rezumat generat exclusiv din note confirmate — fără conținut AI
        nerevizuit.
      </p>
    </section>
  );
}
