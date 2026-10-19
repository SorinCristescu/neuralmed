"use client";

import * as React from "react";

import { NMButton } from "@/components/nm/button";
import {
  NMDialog,
  NMDialogContent,
  NMDialogDescription,
  NMDialogFooter,
  NMDialogHeader,
  NMDialogTitle,
  NMDialogTrigger,
} from "@/components/nm/dialog";

// Publish confirmation (TASK-019 / FR-004): spells out version immutability
// before sealing — every note/intake created on this version references it
// forever, so v{n} can never change afterwards; edits become v{n+1}.
export function PublishDialog({
  nextVersion,
  pending,
  onConfirm,
  children,
}: {
  nextVersion: number;
  pending: boolean;
  onConfirm: () => Promise<boolean>;
  /** Extra inputs shown above the buttons (e.g. the platform change note). */
  children?: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(false);

  return (
    <NMDialog open={open} onOpenChange={setOpen}>
      <NMDialogTrigger asChild>
        <NMButton type="button" size="sm" disabled={pending}>
          Publică
        </NMButton>
      </NMDialogTrigger>
      <NMDialogContent>
        <NMDialogHeader>
          <NMDialogTitle>Publicați versiunea {nextVersion}?</NMDialogTitle>
          <NMDialogDescription>
            Versiunea publicată devine permanentă: documentele completate pe
            ea o vor referenția pentru totdeauna, iar conținutul ei nu mai
            poate fi modificat. Modificările ulterioare vor crea versiunea{" "}
            {nextVersion + 1}.
          </NMDialogDescription>
        </NMDialogHeader>
        {children}
        <NMDialogFooter>
          <NMButton
            type="button"
            variant="ghost"
            size="sm"
            disabled={pending}
            onClick={() => setOpen(false)}
          >
            Anulează
          </NMButton>
          <NMButton
            type="button"
            size="sm"
            disabled={pending}
            onClick={async () => {
              const ok = await onConfirm();
              if (ok) setOpen(false);
            }}
          >
            {pending ? "Se publică…" : `Publică v${nextVersion}`}
          </NMButton>
        </NMDialogFooter>
      </NMDialogContent>
    </NMDialog>
  );
}
