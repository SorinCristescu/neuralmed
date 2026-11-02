import { journalLines, OUTCOME_LABEL } from "@/features/telemedicine/outcome";
import type { JournalEntry } from "@/features/telemedicine/server/close";
import { formatAppTime } from "@/lib/datetime";

// The Teleconsultații journals in the Fișa's Istoric vizite (#256; HG 1133
// art. 10): one per close or move, newest first, opened on demand.
export function TeleconsultJournals({ entries }: { entries: JournalEntry[] }) {
  if (entries.length === 0) return null;
  return (
    <div className="grid gap-2" data-doc="jurnale-teleconsultatie">
      <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">Teleconsultații</p>
      <ul className="grid gap-px border border-border-muted bg-border-muted">
        {entries.map((e) => (
          <li key={e.id} className="bg-card">
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-4 hover:bg-surface-card">
                <span className="min-w-0">
                  <span className="block truncate font-mono text-sm text-foreground">{formatAppTime(e.journal.startedAt ?? e.createdAt)}</span>
                  <span className="block font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                    Teleconsultație · {e.journal.physicianName}
                  </span>
                </span>
                <span className="shrink-0 bg-surface-card px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">
                  {OUTCOME_LABEL[e.outcome]}
                </span>
              </summary>
              <dl className="grid gap-1.5 border-t border-border-muted p-4 text-sm">
                {journalLines(e.journal).map((l) => (
                  <div key={l.label} className="grid gap-1 sm:grid-cols-[8rem_1fr] sm:gap-3">
                    <dt className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">{l.label}</dt>
                    <dd>{l.value}</dd>
                  </div>
                ))}
              </dl>
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}
