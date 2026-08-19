import type { OutstandingForm, ReadinessRow } from "@/features/onboarding/server/assign";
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

type ReadinessKind = "ready" | "chaseable" | "in_office" | "none";

/**
 * ⚠️ The ORDER of these checks is the rule, not an implementation detail.
 *
 * `inOfficeOnly` is tested BEFORE the general pending count, because it is the
 * one state chasing the patient cannot fix — a recording consent (Law
 * 46/2003) has to be taken in person. A front desk that phones a patient about
 * it wastes the call and still has the problem when they arrive. Collapsing
 * the two into "3 pending" is exactly the information loss this badge exists
 * to prevent.
 */
function classify(row: ReadinessRow | undefined): ReadinessKind {
  if (!row || row.total === 0) return "none";
  if (row.inOfficeOnly > 0) return "in_office";
  if (row.pending > 0) return "chaseable";
  return "ready";
}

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
  className,
}: {
  row: ReadinessRow | undefined;
  className?: string;
}) {
  const kind = classify(row);
  const p = PRESENTATION[kind];
  const count = kind === "chaseable" || kind === "in_office" ? row?.pending : null;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 font-mono text-xs uppercase tracking-[0.04em]",
        p.tone,
        className,
      )}
      title={p.title}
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
