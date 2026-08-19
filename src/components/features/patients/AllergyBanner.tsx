import { AlertTriangle } from "lucide-react";

import type { AllergyForPrescribing } from "@/features/patients/server/allergies";

// The prescribing safety banner (W3). Spec §4.5 / §7 rule 7.
//
// ⚠️ THE POINT OF THIS COMPONENT is the rows it shows that other clinical
// surfaces would hide: an allergy the patient declared and no physician has
// confirmed yet. Everywhere else `confirmed_at IS NULL` means "not record, so
// not shown". Here it means "shown, and visibly marked".
//
//   "Hiding a declared penicillin allergy because a physician has not yet
//    clicked would be a patient-safety defect. The confirmation gate governs
//    what becomes *record*; it must never suppress a *safety signal*."
//    — docs/patient-record-implementation-en.md §4.5
//
// It renders NOTHING when there are no active allergies. That is deliberate:
// an always-present "no known allergies" strip becomes wallpaper within a day,
// and the banner's value is entirely in being unusual.

const SEVERITY_LABEL: Record<string, string> = {
  anaphylaxis: "anafilaxie",
  severe: "severă",
  moderate: "moderată",
  mild: "ușoară",
};

export function AllergyBanner({ allergies }: { allergies: AllergyForPrescribing[] }) {
  if (allergies.length === 0) return null;

  return (
    <section
      // `alert` rather than `region`: a screen-reader user must not have to go
      // looking for this.
      role="alert"
      aria-label="Alergii cunoscute"
      className="grid gap-2 border border-border bg-card p-4"
    >
      <h2 className="flex items-center gap-2 font-mono text-xs font-medium uppercase tracking-[0.04em]">
        <AlertTriangle aria-hidden className="size-4 shrink-0" />
        Alergii cunoscute ({allergies.length})
      </h2>
      <ul className="grid gap-1.5">
        {allergies.map((a) => (
          <li key={a.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm">
            <span className="font-medium">{a.allergenText}</span>
            {a.severity && (
              <span className="font-mono text-[11px] text-muted-foreground">
                {SEVERITY_LABEL[a.severity] ?? a.severity}
              </span>
            )}
            {a.reactionText && (
              <span className="font-mono text-[11px] text-muted-foreground">
                · {a.reactionText}
              </span>
            )}
            {/* The marker the specification asks for, verbatim in intent: the
                physician must be able to tell record from declaration at a
                glance, without it being hidden from them. */}
            {!a.confirmed && (
              <span className="border border-dashed border-border px-1.5 font-mono text-[10px] uppercase tracking-[0.04em] text-muted-foreground">
                declarat de pacient, neconfirmat
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
