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
} from "@/components/nm/dialog";

// "Are you sure?" on the NM dialog: a title, what will happen, Închide and
// the action. Stays open while `onConfirm` runs (the button says so), then
// closes. Usable inside another dialog (Radix stacks them).
export function NMConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  pendingLabel,
  tone = "primary",
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  pendingLabel: string;
  tone?: "primary" | "danger";
  onConfirm: () => Promise<void>;
}) {
  const [pending, setPending] = React.useState(false);

  async function confirm() {
    setPending(true);
    try {
      await onConfirm();
    } finally {
      setPending(false);
      onOpenChange(false);
    }
  }

  return (
    <NMDialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <NMDialogContent>
        <NMDialogHeader>
          <NMDialogTitle>{title}</NMDialogTitle>
          <NMDialogDescription asChild>
            <div className="grid gap-2">{description}</div>
          </NMDialogDescription>
        </NMDialogHeader>
        <NMDialogFooter closeSize="sm" closeDisabled={pending}>
          <NMButton type="button" variant={tone} size="sm" disabled={pending} onClick={() => void confirm()}>
            {pending ? pendingLabel : confirmLabel}
          </NMButton>
        </NMDialogFooter>
      </NMDialogContent>
    </NMDialog>
  );
}
