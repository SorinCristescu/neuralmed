"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import {
  CONSENT_KINDS,
  type ConsentKind,
} from "@/features/patients/consent";
import {
  grantConsent,
  revokeConsent,
  type ConsentRow,
  type ConsentTemplateOption,
} from "@/features/patients/server/actions";
import { NMButton } from "@/components/nm/button";
import {
  NMDialog,
  NMDialogContent,
  NMDialogDescription,
  NMDialogFooter,
  NMDialogHeader,
  NMDialogTitle,
} from "@/components/nm/dialog";
import { NMLabel } from "@/components/nm/input";
import { Hint } from "@/components/ui/hint";
import {
  NMSelect,
  NMSelectContent,
  NMSelectItem,
  NMSelectTrigger,
  NMSelectValue,
} from "@/components/nm/select";
import { formatAppTime } from "@/lib/datetime";
import { cn } from "@/lib/utils";
import { notify } from "@/lib/toast";

// In-office consent flow (TASK-032, FR-007): three kinds per patient ×
// practice; granting records WHICH published consent text the patient
// agreed to (form_template_version_id); revocation stamps revoked_at —
// history is never deleted.

export const CONSENT_LABELS: Record<ConsentKind, string> = {
  gdpr_contact: "Contact (programări și comunicări)",
  gdpr_health_data: "Prelucrare date de sănătate (GDPR)",
  audio_recording: "Înregistrare audio a consultației",
};

// Preselect the published consent text whose name matches the kind.
const TEMPLATE_HINTS: Record<ConsentKind, RegExp> = {
  gdpr_contact: /contact/i,
  gdpr_health_data: /s[ăa]n[ăa]tate/i,
  audio_recording: /audio/i,
};

const METHOD_LABELS: Record<string, string> = {
  in_office: "în cabinet",
  paper: "semnat pe hârtie",
  verbal: "verbal",
  link: "prin link",
  portal: "portal",
  whatsapp: "WhatsApp",
};

const HOW: { value: "paper" | "verbal"; label: string }[] = [
  { value: "paper", label: "Semnat pe hârtie" },
  { value: "verbal", label: "Verbal" },
];

const NONE = "none";

function GrantDialog({
  patientId,
  kind,
  templates,
  open,
  onOpenChange,
}: {
  patientId: string;
  kind: ConsentKind;
  templates: ConsentTemplateOption[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const suggested =
    templates.find((t) => TEMPLATE_HINTS[kind].test(t.name))?.versionId ?? NONE;
  // Mounted fresh per grant attempt (keyed by kind in ConsentsCard), so the
  // initial state is the suggestion — no sync effect needed.
  const [versionId, setVersionId] = React.useState(suggested);
  const [method, setMethod] = React.useState<"paper" | "verbal">("paper");
  const [pending, setPending] = React.useState(false);

  async function handleGrant(e: React.FormEvent) {
    e.preventDefault();
    if (pending) return;
    setPending(true);
    try {
      const result = await grantConsent({
        patientId,
        kind,
        formTemplateVersionId: versionId === NONE ? null : versionId,
        method,
      });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      notify.success("Consimțământul a fost înregistrat.");
      onOpenChange(false);
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <NMDialog open={open} onOpenChange={onOpenChange}>
      <NMDialogContent>
        <NMDialogHeader>
          <NMDialogTitle>Colectare consimțământ</NMDialogTitle>
          <NMDialogDescription>
            {CONSENT_LABELS[kind]} — colectat în cabinet, o singură dată,
            păstrat conform Legii 46/2003.
          </NMDialogDescription>
        </NMDialogHeader>
        <form onSubmit={handleGrant} className="grid gap-3">
          <div className="grid gap-2">
            <NMLabel htmlFor="consent-text">Textul prezentat pacientului</NMLabel>
            <NMSelect value={versionId} onValueChange={setVersionId}>
              <NMSelectTrigger id="consent-text" aria-label="Text consimțământ">
                <NMSelectValue />
              </NMSelectTrigger>
              <NMSelectContent>
                {templates.map((t) => (
                  <NMSelectItem key={t.versionId} value={t.versionId}>
                    {t.name} (v{t.version})
                  </NMSelectItem>
                ))}
                <NMSelectItem value={NONE}>
                  Fără text asociat (verbal / pe hârtie)
                </NMSelectItem>
              </NMSelectContent>
            </NMSelect>
            {templates.length === 0 ? (
              <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                Niciun formular de consimțământ publicat — puteți publica unul
                din Formulare.
              </p>
            ) : versionId === NONE ? (
              <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-warning">
                Recomandat: selectați textul prezentat pacientului — dovada
                consimțământului trimite la versiunea exactă.
              </p>
            ) : null}
          </div>
          <fieldset className="grid gap-2">
            <legend className="mb-1 font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">
              Cum a fost obținut
            </legend>
            <div role="radiogroup" aria-label="Cum a fost obținut" className="inline-flex w-fit border border-border">
              {HOW.map((h) => (
                <button
                  key={h.value}
                  type="button"
                  role="radio"
                  aria-checked={method === h.value}
                  onClick={() => setMethod(h.value)}
                  className={`px-3 py-2 font-mono text-xs uppercase tracking-[0.04em] ${
                    method === h.value ? "bg-primary text-primary-foreground" : "bg-background"
                  }`}
                >
                  {h.label}
                </button>
              ))}
            </div>
            <p className="font-mono text-[11px] text-faint">
              Formularul de consimțământ pe care pacientul trebuia să-l completeze se închide; se păstrează cine a
              înregistrat acordul și cum.
            </p>
          </fieldset>
          <NMDialogFooter>
            <NMButton
              type="submit"
              disabled={pending}
              hint="Se înregistrează acordul, cine l-a luat și cum; formularul de consimțământ se închide"
            >
              {pending ? "Se salvează…" : "Confirm — pacientul a fost de acord"}
            </NMButton>
          </NMDialogFooter>
        </form>
      </NMDialogContent>
    </NMDialog>
  );
}

function RevokeDialog({
  consentId,
  patientId,
  kind,
  open,
  onOpenChange,
}: {
  consentId: string;
  patientId: string;
  kind: ConsentKind;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [pending, setPending] = React.useState(false);

  async function handleRevoke() {
    if (pending) return;
    setPending(true);
    try {
      const result = await revokeConsent({ consentId, patientId });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      notify.warning("Consimțământul a fost revocat.");
      onOpenChange(false);
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <NMDialog open={open} onOpenChange={onOpenChange}>
      <NMDialogContent>
        <NMDialogHeader>
          <NMDialogTitle>Revocare consimțământ</NMDialogTitle>
          <NMDialogDescription>
            {CONSENT_LABELS[kind]} — revocarea se aplică imediat; pentru
            înregistrarea audio, capturile viitoare vor fi blocate. Istoricul
            rămâne păstrat.
          </NMDialogDescription>
        </NMDialogHeader>
        <NMDialogFooter>
          <NMButton
            variant="danger"
            disabled={pending}
            onClick={handleRevoke}
            hint="Se aplică imediat; istoricul acordului rămâne păstrat"
          >
            {pending ? "Se revocă…" : "Revocă"}
          </NMButton>
        </NMDialogFooter>
      </NMDialogContent>
    </NMDialog>
  );
}

export function ConsentsCard({
  patientId,
  consents,
  templates,
}: {
  patientId: string;
  consents: ConsentRow[];
  templates: ConsentTemplateOption[];
}) {
  const [grantKind, setGrantKind] = React.useState<ConsentKind | null>(null);
  const [revoking, setRevoking] = React.useState<ConsentRow | null>(null);

  // Latest consent per kind decides the displayed state.
  const byKind = new Map<ConsentKind, ConsentRow>();
  for (const c of consents) {
    if (!byKind.has(c.kind)) byKind.set(c.kind, c);
  }

  return (
    // No heading — this renders inside the "Consimțăminte" tab, which names it.
    <section className="grid gap-2">
      <ul className="grid gap-px border border-border-muted bg-border-muted">
        {CONSENT_KINDS.map((kind) => {
          const current = byKind.get(kind);
          const active = current != null && current.revokedAt == null;
          return (
            <li
              key={kind}
              className="flex items-center justify-between gap-4 bg-card p-4"
            >
              <span className="min-w-0">
                <span className="block truncate font-mono text-sm text-foreground">
                  {CONSENT_LABELS[kind]}
                </span>
                <span className="block font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                  {active
                    ? `acordat ${formatAppTime(current.grantedAt, "d MMM yyyy")} · ${METHOD_LABELS[current.method] ?? current.method}`
                    : current
                      ? `revocat ${formatAppTime(current.revokedAt!, "d MMM yyyy")}`
                      : "necolectat"}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <Hint text={active ? "Acordul e dat și în vigoare" : "Acordul nu a fost dat încă"}>
                  <span
                    className={cn(
                      "inline-block px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.04em]",
                      active
                        ? "bg-success-soft text-foreground"
                        : "bg-warning-soft text-foreground",
                    )}
                  >
                    {active ? "Activ" : "Lipsă"}
                  </span>
                </Hint>
                {active ? (
                  <NMButton
                    variant="ghost"
                    size="sm"
                    onClick={() => setRevoking(current)}
                    hint="Pacientul își retrage acordul; vi se cere confirmarea"
                  >
                    Revocă
                  </NMButton>
                ) : (
                  <NMButton
                    size="sm"
                    onClick={() => setGrantKind(kind)}
                    hint="Înregistrați acordul dat de pacient la cabinet"
                  >
                    Colectează
                  </NMButton>
                )}
              </span>
            </li>
          );
        })}
      </ul>

      {grantKind && (
        <GrantDialog
          key={grantKind}
          patientId={patientId}
          kind={grantKind}
          templates={templates}
          open
          onOpenChange={(open) => {
            if (!open) setGrantKind(null);
          }}
        />
      )}
      {revoking && (
        <RevokeDialog
          consentId={revoking.id}
          patientId={patientId}
          kind={revoking.kind}
          open
          onOpenChange={(open) => {
            if (!open) setRevoking(null);
          }}
        />
      )}
    </section>
  );
}
