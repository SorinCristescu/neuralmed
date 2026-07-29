import type { PreVisitBrief } from "@/features/scribe/server/brief";
import { formatAppTime } from "@/lib/datetime";

// Fișa medicală + Tratamente panels for the patient record. Both read the
// SAME source as the pre-visit brief — the physician's own CONFIRMED notes —
// so nothing here is a draft, an AI suggestion, or another physician's
// content. Server components; no client JS.

function EmptyState({ children }: { children: React.ReactNode }) {
  return (
    <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
      {children}
    </p>
  );
}

// Diagnoses and the reason-for-visit line, newest first — the clinical
// picture as it was actually signed off, visit by visit.
export function MedicalRecordPanel({ brief }: { brief: PreVisitBrief }) {
  const entries = brief.visits.filter(
    (v) => v.headline || v.diagnoses.length > 0,
  );
  if (entries.length === 0) {
    return (
      <EmptyState>
        Nimic confirmat încă — apare după prima notă confirmată.
      </EmptyState>
    );
  }
  return (
    <ul className="grid gap-px border border-border-muted bg-border-muted">
      {entries.map((v) => (
        <li key={v.confirmedAt} className="grid gap-1 bg-card p-4">
          <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
            {formatAppTime(v.confirmedAt, "d MMMM yyyy")}
          </p>
          {v.headline && <p className="text-sm text-foreground">{v.headline}</p>}
          {v.diagnoses.length > 0 && (
            <ul className="grid gap-0.5">
              {v.diagnoses.map((d) => (
                <li key={d.code} className="font-mono text-xs text-muted-foreground">
                  <span className="text-foreground">{d.code}</span> — {d.label}
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}

// Prescription lines, grouped by the visit that issued them. Kept per-visit
// rather than merged into one "current medication" list: nothing in a
// confirmed note says a line is still being taken, and a flat list would
// imply exactly that.
export function TreatmentsPanel({ brief }: { brief: PreVisitBrief }) {
  const entries = brief.visits.filter((v) => v.prescriptions.length > 0);
  if (entries.length === 0) {
    return <EmptyState>Niciun tratament prescris încă.</EmptyState>;
  }
  return (
    <ul className="grid gap-px border border-border-muted bg-border-muted">
      {entries.map((v) => (
        <li key={v.confirmedAt} className="grid gap-1 bg-card p-4">
          <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
            {formatAppTime(v.confirmedAt, "d MMMM yyyy")}
          </p>
          <ul className="grid gap-0.5">
            {v.prescriptions.map((p, i) => (
              <li key={i} className="font-mono text-sm text-foreground">
                {p.drug}
                {p.dose && (
                  <span className="text-muted-foreground"> · {p.dose}</span>
                )}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}
