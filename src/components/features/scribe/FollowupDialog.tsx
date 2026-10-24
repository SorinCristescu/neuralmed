"use client";

import { NMButton } from "@/components/nm/button";
import {
  NMDialog,
  NMDialogContent,
  NMDialogDescription,
  NMDialogFooter,
  NMDialogHeader,
  NMDialogTitle,
} from "@/components/nm/dialog";
import {
  FOLLOWUP_IN_PORTAL_RO,
  SUMMARY_IN_PORTAL_RO,
} from "@/features/portal/comesInPortal";

// Shown once a note is confirmed (TASK-060). The follow-up and the visit
// summary used to reach the patient on WhatsApp; with no WhatsApp (ADR-0002)
// they come back with the patient portal. Until then this says so, and
// closing it drops into the read-only visit view.

export function FollowupDialog({
  open,
  onDone,
}: {
  open: boolean;
  onDone: () => void;
}) {
  return (
    <NMDialog open={open} onOpenChange={(o) => !o && onDone()}>
      <NMDialogContent>
        <NMDialogHeader>
          <NMDialogTitle>Nota a fost confirmată</NMDialogTitle>
          <NMDialogDescription>
            Nota rămâne în fișa pacientului.
          </NMDialogDescription>
        </NMDialogHeader>
        <ul className="grid gap-1 text-sm text-muted-foreground" data-doc="vine-in-portal">
          <li>{FOLLOWUP_IN_PORTAL_RO}</li>
          <li>{SUMMARY_IN_PORTAL_RO}</li>
        </ul>
        <NMDialogFooter>
          <NMButton size="sm" onClick={onDone}>
            Am înțeles
          </NMButton>
        </NMDialogFooter>
      </NMDialogContent>
    </NMDialog>
  );
}
