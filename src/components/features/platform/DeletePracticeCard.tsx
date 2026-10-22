"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { Card } from "@/components/ui/card";
import { NMButton } from "@/components/nm/button";
import {
  NMDialog,
  NMDialogContent,
  NMDialogDescription,
  NMDialogFooter,
  NMDialogHeader,
  NMDialogTitle,
} from "@/components/nm/dialog";
import { NMInput, NMLabel } from "@/components/nm/input";
import { deletePractice, previewPracticeDeletion } from "@/features/platform/server/practiceDeletionActions";
import { confirmationMatches, type DeletionPreview } from "@/features/platform/practiceDeletionShape";
import { notify } from "@/lib/toast";

// Platformă → Clienți → cabinet: «Zonă periculoasă» (0104). The dialog counts
// what goes, warns again when signed clinical records are among it, and only
// lets the delete through once the cabinet's exact name is typed.

type View =
  | { kind: "loading" }
  | { kind: "ready"; preview: DeletionPreview }
  | { kind: "error"; message: string };

export function DeletePracticeCard({ practiceId, name }: { practiceId: string; name: string }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [view, setView] = React.useState<View>({ kind: "loading" });
  const [typed, setTyped] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  async function openDialog() {
    setOpen(true);
    setTyped("");
    setView({ kind: "loading" });
    const result = await previewPracticeDeletion({ practiceId }).catch(() => null);
    if (!result) setView({ kind: "error", message: "Nu s-a putut încărca. Verificați conexiunea." });
    else setView(result.ok ? { kind: "ready", preview: result.preview } : { kind: "error", message: result.message });
  }

  async function confirm() {
    setBusy(true);
    try {
      const result = await deletePractice({ practiceId, confirmName: typed });
      if (!result.ok) return void notify.error(result.message);
      const failed = result.steps.filter((s) => !s.ok);
      if (failed.length === 0) notify.success(`Cabinetul „${result.name}” a fost șters.`);
      else
        notify.error(
          `Cabinetul „${result.name}” a fost șters din baza de date. De făcut manual: ` +
            failed.map((s) => `${s.step} — ${s.detail ?? "eșuat"}`).join("; "),
        );
      setOpen(false);
      router.push("/platform/clients");
    } catch {
      notify.error("Ștergerea nu a putut fi trimisă. Verificați conexiunea.");
    } finally {
      setBusy(false);
    }
  }

  const ready = view.kind === "ready" ? view.preview : null;
  const canDelete = ready !== null && confirmationMatches(typed, ready.name) && !busy;

  return (
    <Card className="flex flex-wrap items-center justify-between gap-3 border-destructive p-4">
      <div className="grid gap-0.5">
        <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-destructive">
          Zonă periculoasă
        </h2>
        <p className="text-sm text-muted-foreground">
          Șterge cabinetul și toate datele lui, definitiv.
        </p>
      </div>
      <NMButton type="button" variant="danger" size="sm" onClick={() => void openDialog()}>
        Șterge cabinetul
      </NMButton>

      <NMDialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
        <NMDialogContent className="sm:max-w-lg">
          <NMDialogHeader>
            <NMDialogTitle>Ștergeți cabinetul „{name}”?</NMDialogTitle>
            <NMDialogDescription>
              Ștergerea este definitivă și nu poate fi anulată. Se șterg toate datele cabinetului din
              baza de date, fișierele lui, abonamentul și numărul de telefon.
            </NMDialogDescription>
          </NMDialogHeader>

          {view.kind === "loading" && <p className="text-sm text-muted-foreground">Se numără datele…</p>}
          {view.kind === "error" && (
            <p role="alert" className="text-sm text-destructive">
              {view.message}
            </p>
          )}
          {ready && (
            <div className="grid gap-4">
              {ready.lines.length > 0 ? (
                <ul aria-label="Ce se șterge" className="grid gap-1 border border-border-muted p-3 text-sm">
                  {ready.lines.map((l) => (
                    <li key={l.label} className="flex justify-between gap-4">
                      <span>{l.label}</span>
                      <span className="font-mono tabular-nums">{l.count}</span>
                    </li>
                  ))}
                  {ready.files > 0 && (
                    <li className="flex justify-between gap-4">
                      <span>Fișiere (înregistrări audio, documente)</span>
                      <span className="font-mono tabular-nums">{ready.files}</span>
                    </li>
                  )}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Cabinetul nu are date în afara setărilor.</p>
              )}

              {ready.clinicalRecords > 0 && (
                <p role="alert" className="border-l-2 border-destructive bg-destructive/5 p-3 text-sm">
                  Cabinetul are <strong>{ready.clinicalRecords}</strong> înregistrări din dosarul medical
                  semnat (note, rețete, semnături). Legea cere păstrarea lor: ștergeți doar dacă cabinetul
                  și-a exportat datele sau dacă este un cabinet de test.
                </p>
              )}

              <ul className="grid gap-0.5 text-xs text-muted-foreground">
                {ready.external.stripe && <li>Abonamentul Stripe se anulează.</li>}
                {ready.external.twilio && <li>Numărul Twilio se eliberează.</li>}
                {ready.external.clerk && <li>Organizația din Clerk se șterge; membrii își păstrează conturile.</li>}
                <li>Jurnalul de acces (cine a văzut ce) rămâne, ca dovadă legală.</li>
              </ul>

              <div className="grid gap-1.5">
                <NMLabel htmlFor="confirm-practice-name">
                  Tastați numele cabinetului pentru confirmare: <strong>{ready.name}</strong>
                </NMLabel>
                <NMInput
                  id="confirm-practice-name"
                  autoComplete="off"
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                />
              </div>
            </div>
          )}

          <NMDialogFooter>
            <NMButton type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setOpen(false)}>
              Renunță
            </NMButton>
            <NMButton type="button" variant="danger" size="sm" disabled={!canDelete} onClick={() => void confirm()}>
              {busy ? "Se șterge…" : "Șterge definitiv"}
            </NMButton>
          </NMDialogFooter>
        </NMDialogContent>
      </NMDialog>
    </Card>
  );
}
