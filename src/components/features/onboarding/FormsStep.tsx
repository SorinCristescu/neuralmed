"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ExternalLink, RefreshCw } from "lucide-react";

import { UploadDropzone } from "@/components/features/form-builder/UploadDropzone";
import { NMButton } from "@/components/nm/button";
import { NMLabel } from "@/components/nm/input";
import { createFromStarter } from "@/features/forms/server/actions";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

// Onboarding forms step (TASK-026, FR-001 / US-002). The fastest path to
// the extraction contract: upload the practice's existing form → AI draft
// (~1 min) → review & publish in the builder (the wizard resumes here) —
// with the cardiology starter and a blank builder as fallbacks. Advancing
// requires ≥1 PUBLISHED clinical note (enforced server-side too).

export type OnboardingTemplate = {
  id: string;
  name: string;
  status: string;
  currentVersion: number;
  draftError: string | null;
};

export function FormsStep({
  templates,
  onDone,
}: {
  templates: OnboardingTemplate[];
  onDone: () => void;
}) {
  const router = useRouter();
  const [pending, setPending] = React.useState(false);
  const hasPublished = templates.some((t) => t.currentVersion > 0);
  const hasDraftInFlight = templates.some(
    (t) => t.currentVersion === 0 && !t.draftError,
  );

  async function handleStarter() {
    if (pending) return;
    setPending(true);
    try {
      const result = await createFromStarter({
        starterKey: "cardiology_clinical_note",
      });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      notify.success("Șablonul a fost creat — revizuiți-l și publicați-l.");
      window.open(`/forms/${result.data.templateId}`, "_blank");
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid max-w-md gap-6">
      <div className="grid gap-2">
        <NMLabel>Nota clinică — formatul dumneavoastră</NMLabel>
        <p className="font-mono text-xs leading-relaxed text-muted-foreground">
          Încărcați formularul pe care îl folosiți deja (PDF/Word): AI îl
          transformă într-o schiță în ~1 minut, pe care o revizuiți și o
          publicați în editor. Reveniți apoi aici — configurarea se reia de la
          acest pas.
        </p>
        <UploadDropzone
          kind="clinical_note"
          onQueued={(templateId) => {
            window.open(`/forms/${templateId}`, "_blank");
            router.refresh();
          }}
        />
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <NMButton
            type="button"
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={handleStarter}
          >
            Pornește din șablonul de cardiologie
          </NMButton>
          <Link
            href="/forms"
            target="_blank"
            className="font-mono text-xs uppercase tracking-[0.04em] text-primary underline-offset-4 hover:underline"
          >
            Sau construiți manual <ExternalLink aria-hidden className="inline size-3" />
          </Link>
        </div>
      </div>

      {templates.length > 0 && (
        <div className="grid gap-2 border-t border-border-muted pt-4">
          <div className="flex items-center justify-between">
            <NMLabel>Notele clinice ale cabinetului</NMLabel>
            <button
              type="button"
              onClick={() => router.refresh()}
              className="flex items-center gap-1 font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground hover:text-foreground"
            >
              <RefreshCw className="size-3" /> Reîmprospătează
            </button>
          </div>
          <ul className="grid gap-1">
            {templates.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3">
                <Link
                  href={`/forms/${t.id}`}
                  target="_blank"
                  className="min-w-0 truncate font-mono text-sm text-foreground underline-offset-4 hover:underline"
                >
                  {t.name}
                </Link>
                <span
                  className={cn(
                    "shrink-0 px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.04em]",
                    t.currentVersion > 0
                      ? "bg-success-soft text-foreground"
                      : t.draftError
                        ? "bg-danger-soft text-foreground"
                        : "bg-warning-soft text-foreground",
                  )}
                >
                  {t.currentVersion > 0
                    ? `Publicat v${t.currentVersion}`
                    : t.draftError
                      ? "Eroare AI"
                      : "Schiță"}
                </span>
              </li>
            ))}
          </ul>
          {hasDraftInFlight && (
            <p className="font-mono text-[11px] text-faint">
              Schița AI durează ~1 minut — reîmprospătați lista.
            </p>
          )}
        </div>
      )}

      <div className="border-t border-border-muted pt-4">
        <NMButton type="button" disabled={pending || !hasPublished} onClick={onDone}>
          Continuă
        </NMButton>
        {!hasPublished && (
          <p className="mt-2 font-mono text-xs text-faint">
            Publicați cel puțin o notă clinică pentru a continua — ea este
            contractul de extragere al asistentului AI.
          </p>
        )}
      </div>
    </div>
  );
}
