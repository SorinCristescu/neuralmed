"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";

import { NMButton, nmButtonVariants } from "@/components/nm/button";
import type { KeyActionResult } from "@/features/schedule/server/action-link";

import { cancelFromLink, confirmFromLink } from "./actions";

type Props = {
  appointmentKey: string;
  canConfirm: boolean;
  canCancel: boolean;
  /** «Mut»: the page with the free hours; null past the deadline. */
  moveHref: string | null;
  /** Said when the press comes too late, e.g. "Sunați la cabinet, la …". */
  callLine: string;
};

const FAILED: Record<Exclude<KeyActionResult, { ok: true }>["reason"], string> = {
  invalid: "Linkul nu mai este valid.",
  closed: "Programarea nu mai poate fi modificată de aici.",
  too_late: "Termenul pentru anulare a trecut.",
  unavailable: "Ora aleasă nu mai este liberă.",
};

export function AppointmentButtons({ appointmentKey, canConfirm, canCancel, moveHref, callLine }: Props) {
  const router = useRouter();
  const [busy, setBusy] = React.useState<"confirm" | "cancel" | null>(null);
  const [asking, setAsking] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function run(which: "confirm" | "cancel") {
    setBusy(which);
    setError(null);
    try {
      const res = await (which === "confirm" ? confirmFromLink : cancelFromLink)(appointmentKey);
      if (res.ok) {
        setAsking(false);
        router.refresh();
      } else {
        setError(`${FAILED[res.reason]} ${callLine}`);
      }
    } catch {
      setError(`Nu am putut salva. Încercați din nou. ${callLine}`);
    } finally {
      setBusy(null);
    }
  }

  if (!canConfirm && !canCancel && !moveHref) return null;
  return (
    <div className="grid gap-3">
      {asking ? (
        <div className="grid gap-3 border border-border-muted p-4">
          <p className="text-sm">Sigur anulați programarea? Ora se eliberează pentru alți pacienți.</p>
          <div className="flex flex-wrap gap-2">
            <NMButton type="button" variant="danger" onClick={() => void run("cancel")} disabled={busy !== null}>
              {busy === "cancel" ? "Se anulează…" : "Da, anulez"}
            </NMButton>
            <NMButton type="button" variant="ghost" onClick={() => setAsking(false)} disabled={busy !== null}>
              Înapoi
            </NMButton>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {canConfirm && (
            <NMButton type="button" onClick={() => void run("confirm")} disabled={busy !== null}>
              {busy === "confirm" ? "Se confirmă…" : "Confirm prezența"}
            </NMButton>
          )}
          {moveHref && (
            <Link
              href={moveHref}
              aria-disabled={busy !== null}
              className={nmButtonVariants({ variant: "ghost" })}
            >
              Mut
            </Link>
          )}
          {canCancel && (
            <NMButton type="button" variant="ghost" onClick={() => setAsking(true)} disabled={busy !== null}>
              Anulez
            </NMButton>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
