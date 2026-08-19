import type { MergeLogEntry } from "@/features/forms/server/upstream-actions";
import { formatAppTime } from "@/lib/datetime";

// What was changed in this practice's templates WITHOUT asking (W8 UI, §5.5).
//
// 🔴 THIS PANEL IS THE REASON THE AUTO-MERGE IS DEFENSIBLE. Two categories —
// a legally mandated consent text and a safety-type correction — rewrite a
// practice's active template with no prompt. That is justified, and precisely
// because it is justified it must be visible afterwards: without this,
// "we changed your consent form without telling you" and "your consent form
// was never changed" are the same observable state.
//
// Server component: read-only history, no interaction, so no client bundle.

const REASON_LABEL: Record<string, string> = {
  mandated_consent: "Actualizare impusă de lege",
  safety_type_correction: "Corecție de siguranță",
};

export function MergeLog({ entries }: { entries: MergeLogEntry[] }) {
  if (entries.length === 0) {
    return (
      <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
        Nicio actualizare aplicată automat.
      </p>
    );
  }

  return (
    <ul className="grid gap-px border border-border-muted bg-border-muted">
      {entries.map((e) => (
        <li key={e.id} className="grid gap-1 bg-card p-4">
          <span className="font-mono text-xs uppercase tracking-[0.04em] text-warning">
            <span aria-hidden>▲</span> {REASON_LABEL[e.reason] ?? e.reason}
          </span>
          <span className="font-mono text-sm">
            {e.sourceStarterKey} · v{e.fromVersion ?? "?"} → v{e.toVersion}
          </span>
          {e.changeNote ? (
            <span className="text-sm text-muted-foreground">{e.changeNote}</span>
          ) : null}
          <span className="font-mono text-xs text-faint">
            {formatAppTime(e.mergedAt, "dd.MM.yyyy HH:mm")}
          </span>
        </li>
      ))}
    </ul>
  );
}
