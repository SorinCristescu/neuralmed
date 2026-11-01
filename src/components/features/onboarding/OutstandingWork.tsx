import { readinessKind, type FormsCounts, type ReadinessKind } from "@/features/onboarding/formsReadiness";
import type { OutstandingForm } from "@/features/onboarding/server/assign";
import { Hint } from "@/components/ui/hint";
import { cn } from "@/lib/utils";

// Shared readiness display (W9 UI, plan phase A′). Server-safe — no "use
// client", no state — so it can be rendered on the server and handed down as a
// ReactNode prop, the house pattern that keeps clinical data off the client
// bundle (patients/[id]/page.tsx → PatientTabs).
//
// ⚠️ EXTRACTED HERE ON PURPOSE. Three later surfaces want this exact block:
// the kiosk hand-over picker (which patient still owes what), the patient
// record's declaration review, and the issue-from-visit panel. Building it
// once now is nearly free; retrofitting it after three copies exist is not.
//
// 🔴 THE GLYPH IS NOT DECORATION. docs/design.md: "pair every HITL state color
// with its glyph (■ ▲ ▶ ○ ◇)… never use color as the sole carrier of state
// meaning (grayscale-safe is a hard requirement)". A front desk reading this
// on a washed-out waiting-room monitor, or a colour-blind receptionist, must
// get the same answer as anyone else.

const PRESENTATION: Record<
  ReadinessKind,
  { glyph: string; tone: string; label: string; title: string }
> = {
  // Existing tokens only — no new colours were added for this (the design
  // system's hitl-* names live in docs/design.md but are not CSS variables).
  ready: {
    glyph: "■",
    tone: "text-success",
    label: "Gata",
    title: "Toate formularele sunt completate.",
  },
  chaseable: {
    glyph: "▶",
    tone: "text-warning",
    label: "În așteptare",
    title: "Formulare necompletate — pacientul le poate trimite de acasă.",
  },
  in_office: {
    glyph: "▲",
    tone: "text-danger-strong",
    label: "La cabinet",
    title:
      "Necesită prezența pacientului — consimțământul de înregistrare se ia la cabinet (Legea 46/2003).",
  },
  none: {
    glyph: "○",
    tone: "text-faint",
    label: "Fără formulare",
    title: "Nu au fost repartizate formulare pentru această programare.",
  },
};

export function ReadinessBadge({
  row,
  compact = false,
  className,
}: {
  row: FormsCounts | undefined | null;
  /** The calendar card (#106): the glyph only, the meaning in its title and
   *  for screen readers; nothing at all when no forms were assigned. */
  compact?: boolean;
  className?: string;
}) {
  const kind = readinessKind(row);
  const p = PRESENTATION[kind];
  const count = kind === "chaseable" || kind === "in_office" ? row?.pending : null;

  if (compact) {
    if (kind === "none") return null;
    return (
      <Hint text={p.title}>
        <span className={cn("shrink-0 font-mono text-xs", p.tone, className)}>
          <span aria-hidden>{p.glyph}</span>
          <span className="sr-only">
            Formulare: {p.label}
            {count ? ` · ${count}` : ""}
          </span>
        </span>
      </Hint>
    );
  }

  return (
    <Hint text={p.title}>
      <span
        className={cn(
          "inline-flex items-center gap-1.5 font-mono text-xs uppercase tracking-[0.04em]",
          p.tone,
          className,
        )}
      >
        <span aria-hidden>{p.glyph}</span>
        {/* The glyph is aria-hidden and the meaning is in the text, so a screen
            reader gets one clear reading rather than "black square, in
            așteptare". */}
        <span>
          {p.label}
          {count ? ` · ${count}` : ""}
        </span>
      </span>
    </Hint>
  );
}

const REASON_LABEL: Record<string, string> = {
  new_patient: "Pacient nou",
  consent_missing: "Consimțământ lipsă",
  consent_expired: "Consimțământ actualizat",
  first_visit: "Prima vizită",
  visit_type: "Tipul consultației",
  specialty_intake: "Specialitate",
  periodic_update: "Actualizare periodică",
  guardian_declaration: "Declarație aparținător",
};

/**
 * The drill-in behind the badge: which forms, and why each was assigned.
 *
 * Showing the REASON is what makes the engine auditable to the practice — §6.4
 * assigns for eight distinct reasons, and "why is this patient being asked for
 * a consent form again" should have an answer rather than a shrug.
 */
export function OutstandingFormList({ forms }: { forms: OutstandingForm[] }) {
  if (forms.length === 0) {
    return (
      <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
        Niciun formular de completat.
      </p>
    );
  }

  return (
    <ul className="grid gap-px border border-border-muted bg-border-muted">
      {forms.map((f) => {
        const done = f.status === "completed" || f.status === "waived";
        return (
          <li
            key={f.id}
            className="flex items-start justify-between gap-4 bg-card p-4"
          >
            <div className="grid gap-1">
              <span className="font-mono text-sm">{f.formName}</span>
              <span className="font-mono text-xs uppercase tracking-[0.04em] text-faint">
                {REASON_LABEL[f.reason] ?? f.reason}
                {f.required ? "" : " · opțional"}
              </span>
            </div>
            {done ? (
              <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-xs uppercase tracking-[0.04em] text-success">
                <span aria-hidden>■</span>
                {f.status === "waived" ? "Renunțat" : "Completat"}
              </span>
            ) : f.inOfficeOnly ? (
              // 🔴 Said in words, not only in colour: a receptionist must know
              // that phoning this patient will not clear it.
              <span
                className="inline-flex shrink-0 items-center gap-1.5 font-mono text-xs uppercase tracking-[0.04em] text-danger-strong"
                title="Se completează doar la cabinet (Legea 46/2003)."
              >
                <span aria-hidden>▲</span>
                Doar la cabinet
              </span>
            ) : (
              <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-xs uppercase tracking-[0.04em] text-warning">
                <span aria-hidden>▶</span>
                În așteptare
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
