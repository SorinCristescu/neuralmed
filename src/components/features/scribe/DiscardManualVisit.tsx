"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { abortVisit } from "@/features/scribe/server/actions";
import { indexedDbDraftStore } from "@/lib/capture/offlineDrafts";
import { NMButton } from "@/components/nm/button";
import {
  NMDialog,
  NMDialogContent,
  NMDialogDescription,
  NMDialogFooter,
  NMDialogHeader,
  NMDialogTitle,
} from "@/components/nm/dialog";
import { notify } from "@/lib/toast";

// Leaving a manual consultation without saving a note: the visit closes as
// aborted (the same terminal state as a discarded capture — it never counts as
// documented and frees the appointment for a fresh start).

export function DiscardManualVisit({
  visitId,
  backHref,
}: {
  visitId: string;
  backHref: string;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [pending, setPending] = React.useState(false);

  const discard = async () => {
    setPending(true);
    try {
      const result = await abortVisit({ visitId });
      if (!result.ok && result.error.code !== "GONE") {
        notify.error(result.error.message);
        return;
      }
      await indexedDbDraftStore.delete(visitId).catch(() => undefined);
      setOpen(false);
      notify.success("Consultația a fost anulată.");
      router.replace(backHref);
    } catch {
      notify.error("Consultația nu a putut fi anulată — reîncercați.");
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <NMButton
        type="button"
        variant="ghost"
        size="sm"
        className="justify-self-start text-destructive"
        onClick={() => setOpen(true)}
        hint="Consultația se închide fără notă; vi se cere confirmarea"
      >
        Renunță la consultație
      </NMButton>
      <NMDialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
        <NMDialogContent>
          <NMDialogHeader>
            <NMDialogTitle>Renunțați la consultație?</NMDialogTitle>
            <NMDialogDescription>
              Ce ați completat în formular nu se salvează, iar consultația se
              închide fără notă. O puteți porni din nou din fișa pacientului.
            </NMDialogDescription>
          </NMDialogHeader>
          <NMDialogFooter close={false}>
            <NMButton
              variant="ghost"
              disabled={pending}
              onClick={() => setOpen(false)}
              hint="Continuați nota; nimic nu se pierde"
            >
              Înapoi la formular
            </NMButton>
            <NMButton
              variant="danger"
              disabled={pending}
              onClick={discard}
              hint="Ce ați completat se pierde; consultația o puteți porni din nou din fișă"
            >
              {pending ? "Se anulează…" : "Da, renunță"}
            </NMButton>
          </NMDialogFooter>
        </NMDialogContent>
      </NMDialog>
    </>
  );
}
