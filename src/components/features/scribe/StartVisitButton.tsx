"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { startCapture, startManualVisit } from "@/features/scribe/server/actions";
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
import {
  NMSelect,
  NMSelectContent,
  NMSelectItem,
  NMSelectTrigger,
  NMSelectValue,
} from "@/components/nm/select";
import { notify } from "@/lib/toast";

// Capture entry point (TASK-034) — or, with "Consultație fără înregistrare",
// a manual visit documented by hand: pick the visit type — its note template
// version is snapshotted by startCapture — then land in the patient record's
// history tab in capture mode. The audio-consent gate is enforced
// server-side inside the startCapture transaction (TASK-033); the inline
// warning here just saves the physician a round-trip when consent is
// visibly missing.

export type VisitTypeOption = {
  id: string;
  name: string;
  durationMin: number;
};

export function StartVisitButton({
  patientId,
  visitTypes,
  hasAudioConsent,
}: {
  patientId: string;
  visitTypes: VisitTypeOption[];
  hasAudioConsent: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [visitTypeId, setVisitTypeId] = React.useState(
    visitTypes[0]?.id ?? "",
  );
  const [pending, setPending] = React.useState<"capture" | "manual" | null>(null);

  // "Consultație fără înregistrare": no audio, so no audio consent needed — the
  // visit opens straight on the manual note form.
  async function handleManual() {
    if (pending || !visitTypeId) return;
    setPending("manual");
    try {
      const result = await startManualVisit({ patientId, visitTypeId });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      setOpen(false);
      router.push(`/patients/${patientId}?visit=${result.data.visitId}`);
    } catch {
      notify.error(
        "Consultația nu a putut fi pornită — verificați conexiunea și reîncercați.",
      );
    } finally {
      setPending(null);
    }
  }

  async function handleStart(e: React.FormEvent) {
    e.preventDefault();
    if (pending || !visitTypeId) return;
    setPending("capture");
    try {
      const result = await startCapture({ patientId, visitTypeId });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      // Straight into the patient record's history tab — /visits/[id] only
      // redirects here anyway, and skipping it keeps the patient's identity
      // header on screen for the whole consultation.
      // Close BEFORE navigating: this button stays mounted on the record page,
      // so an open dialog would otherwise sit on top of the capture screen.
      setOpen(false);
      router.push(`/patients/${patientId}?visit=${result.data.visitId}`);
    } catch {
      notify.error(
        "Consultația nu a putut fi pornită — verificați conexiunea și reîncercați.",
      );
    } finally {
      setPending(null);
    }
  }

  return (
    <>
      <NMButton
        size="sm"
        onClick={() => setOpen(true)}
        hint="Alegeți tipul vizitei, apoi porniți înregistrarea sau scrieți nota manual"
      >
        Începe consultația
      </NMButton>
      <NMDialog open={open} onOpenChange={setOpen}>
        <NMDialogContent>
          <NMDialogHeader>
            <NMDialogTitle>Începe consultația</NMDialogTitle>
            <NMDialogDescription>
              Consultația se înregistrează audio, iar nota clinică se
              redactează automat pe formularul tipului de vizită ales.
            </NMDialogDescription>
          </NMDialogHeader>
          {!hasAudioConsent && (
            <p className="border border-warning bg-warning/10 p-3 font-mono text-[11px] uppercase tracking-[0.04em] text-warning">
              Pacientul nu are consimțământ activ de înregistrare audio —
              colectați-l din secțiunea Consimțăminte sau continuați fără
              înregistrare.
            </p>
          )}
          {visitTypes.length === 0 ? (
            <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
              Niciun tip de vizită configurat — adăugați unul din setările
              operaționale.
            </p>
          ) : (
            <form onSubmit={handleStart} className="grid gap-3">
              <div className="grid gap-2">
                <NMLabel htmlFor="visit-type">Tip de vizită</NMLabel>
                <NMSelect value={visitTypeId} onValueChange={setVisitTypeId}>
                  <NMSelectTrigger id="visit-type" aria-label="Tip de vizită">
                    <NMSelectValue />
                  </NMSelectTrigger>
                  <NMSelectContent>
                    {visitTypes.map((vt) => (
                      <NMSelectItem key={vt.id} value={vt.id}>
                        {vt.name} ({vt.durationMin} min)
                      </NMSelectItem>
                    ))}
                  </NMSelectContent>
                </NMSelect>
              </div>
              <NMDialogFooter>
                <NMButton
                  type="button"
                  variant="ghost"
                  disabled={pending !== null}
                  onClick={handleManual}
                  hint="Nimic nu se înregistrează; completați nota în formularul cabinetului"
                >
                  {pending === "manual" ? "Se pornește…" : "Consultație fără înregistrare"}
                </NMButton>
                <NMButton
                  type="submit"
                  disabled={pending !== null || !hasAudioConsent}
                  hint="Microfonul pornește; scribul scrie schița notei pe formularul vizitei"
                  disabledHint={
                    !hasAudioConsent
                      ? "Pacientul nu are consimțământ de înregistrare audio"
                      : "Se pornește…"
                  }
                >
                  {pending === "capture" ? "Se pornește…" : "Pornește captura"}
                </NMButton>
              </NMDialogFooter>
            </form>
          )}
        </NMDialogContent>
      </NMDialog>
    </>
  );
}
