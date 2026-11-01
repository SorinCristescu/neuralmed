import { formatAppTime } from "@/lib/datetime";
import { Hint } from "@/components/ui/hint";

// Small building blocks shared by the patient record's panels (clinical and
// identity alike), so every section of the Fișă reads the same.

export const day = (d: string | null) => (d ? formatAppTime(d, "d MMM yyyy") : null);

export function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
      {children}
    </h2>
  );
}

export function None({ children }: { children: React.ReactNode }) {
  return (
    <p className="border border-dashed border-border-muted p-4 font-mono text-xs uppercase tracking-[0.04em] text-faint">
      {children}
    </p>
  );
}

export function Datum({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="min-w-0">
      <dt className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">{label}</dt>
      <dd className="font-mono text-sm text-foreground">{value ?? "—"}</dd>
    </div>
  );
}

/** A whole panel with nothing in it (DESIGN.md § 7, empty state). */
export function EmptyState({ children }: { children: React.ReactNode }) {
  return (
    <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
      {children}
    </p>
  );
}

/** The status at the end of a visit or appointment row. */
export function StatusPill({ children, hint }: { children: React.ReactNode; hint?: string }) {
  return (
    <Hint text={hint}>
      <span className="inline-block shrink-0 bg-surface-card px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">
        {children}
      </span>
    </Hint>
  );
}
