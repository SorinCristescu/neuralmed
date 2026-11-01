"use client";

import * as React from "react";

import { NMButton } from "@/components/nm/button";
import {
  NMDialog,
  NMDialogContent,
  NMDialogDescription,
  NMDialogHeader,
  NMDialogTitle,
} from "@/components/nm/dialog";
import { showFormsQr, type FormsQr } from "@/features/onboarding/server/form-qr-actions";

// «Arată codul QR» (plan Pas 6): a 10-minute, single-use code for one
// appointment's forms. The cabinet's tablet scans it («Scanează codul») and
// opens the patient's forms; a patient can also open it with the phone's
// camera and fill them there. Each opening makes a new code, so a code left
// on screen never outlives the moment.

type View =
  | { kind: "loading" }
  | { kind: "ready"; qr: FormsQr }
  | { kind: "error"; message: string }
  | { kind: "nothing"; message: string };

function left(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function ShowFormsQrButton({
  appointmentId,
  size = "sm",
}: {
  appointmentId: string;
  size?: "sm" | "md";
}) {
  const [open, setOpen] = React.useState(false);
  const [view, setView] = React.useState<View>({ kind: "loading" });
  const [now, setNow] = React.useState(() => Date.now());

  async function load() {
    setView({ kind: "loading" });
    try {
      const result = await showFormsQr({ appointmentId });
      setNow(Date.now());
      setView(
        result.ok
          ? { kind: "ready", qr: result.data }
          : { kind: result.nothingPending ? "nothing" : "error", message: result.message },
      );
    } catch {
      setView({ kind: "error", message: "Codul nu a putut fi generat. Verificați conexiunea." });
    }
  }

  // The countdown ticks only while a code is on screen.
  const showing = open && view.kind === "ready";
  React.useEffect(() => {
    if (!showing) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [showing]);

  const msLeft = view.kind === "ready" ? new Date(view.qr.expiresAt).getTime() - now : 0;
  const expired = view.kind === "ready" && msLeft <= 0;

  return (
    <>
      <NMButton
        type="button"
        variant="ghost"
        size={size}
        hint="Un cod pe care pacientul îl scanează ca să completeze formularele pe telefon"
        onClick={() => {
          setOpen(true);
          void load();
        }}
      >
        Arată codul QR
      </NMButton>
      <NMDialog open={open} onOpenChange={setOpen}>
        {/* No action row to size by (globals.css sizes NM dialogs to their footer
            and contains everything else): without w-full it collapses to zero. */}
        <NMDialogContent className="sm:w-full sm:min-w-0 sm:max-w-sm">
          <NMDialogHeader>
            <NMDialogTitle>Codul pentru formulare</NMDialogTitle>
            <NMDialogDescription>
              Tableta cabinetului îl citește cu „Scanează codul”. Pacientul îl
              poate deschide și cu camera telefonului.
            </NMDialogDescription>
          </NMDialogHeader>

          {view.kind === "loading" && (
            <p className="text-sm text-muted-foreground">Se generează codul…</p>
          )}
          {view.kind === "error" && (
            <p role="alert" className="text-sm text-warning">
              {view.message}
            </p>
          )}
          {view.kind === "nothing" && (
            <p className="font-mono text-xs uppercase tracking-[0.04em] text-success">
              <span aria-hidden>■ </span>
              {view.message}
            </p>
          )}
          {view.kind === "ready" &&
            (expired ? (
              <div className="grid gap-3">
                <p className="text-sm text-muted-foreground">Codul a expirat.</p>
                <NMButton
                  type="button"
                  hint="Creează un cod nou pentru același pacient"
                  onClick={() => void load()}
                >
                  Generează alt cod
                </NMButton>
              </div>
            ) : (
              <div className="grid justify-items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL made on the server, nothing to optimise */}
                <img
                  src={view.qr.qr}
                  alt="Cod QR pentru formularele pacientului"
                  width={256}
                  height={256}
                  className="size-64 border border-border-muted bg-white p-2"
                />
                <p className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">
                  Expiră în {left(msLeft)} · o singură folosire
                </p>
              </div>
            ))}
        </NMDialogContent>
      </NMDialog>
    </>
  );
}
