"use client";

import * as React from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { X } from "lucide-react";

import { NMButton } from "@/components/nm/button";
import { Hint } from "@/components/ui/hint";
import { cn } from "@/lib/utils";

// NeuralMed dialog on the Radix Dialog primitive. Flat (radius 0), ink border,
// card surface, mono/Inter type — no shadcn rounding or rings. The dim overlay
// plus a light shadow separate it from the page.
function NMDialog(props: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="nm-dialog" {...props} />;
}

function NMDialogTrigger(
  props: React.ComponentProps<typeof DialogPrimitive.Trigger>,
) {
  return <DialogPrimitive.Trigger data-slot="nm-dialog-trigger" {...props} />;
}

function NMDialogClose(
  props: React.ComponentProps<typeof DialogPrimitive.Close>,
) {
  return <DialogPrimitive.Close data-slot="nm-dialog-close" {...props} />;
}

function NMDialogContent({
  className,
  children,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content>) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay
        data-slot="nm-dialog-overlay"
        className="fixed inset-0 z-50 bg-ink/40 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0"
      />
      <DialogPrimitive.Content
        data-slot="nm-dialog-content"
        className={cn(
          // Desktop: the dialog is as wide as its action row needs (≥32rem,
          // ≤56rem) so footer buttons always sit on ONE line — body content
          // is excluded from that sizing in globals.css, so long text wraps
          // instead of stretching the dialog. Phones: full width, the footer
          // wraps. Height is capped at the viewport and the body scrolls, so
          // a tall form never pushes its own buttons off-screen. Dialogs that
          // should be wide regardless pass `sm:w-full sm:max-w-*`.
          "fixed top-1/2 left-1/2 z-50 grid max-h-[calc(100dvh-2rem)] w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-5 overflow-y-auto border border-border bg-card p-6 text-foreground shadow-lg outline-none sm:w-fit sm:min-w-[min(32rem,calc(100%-2rem))] sm:max-w-[min(56rem,calc(100%-2rem))]",
          "data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95",
          className,
        )}
        {...props}
      >
        {children}
        {/* Left: the button sits in the dialog's top-right corner. */}
        <Hint text="Închide" side="left">
          <DialogPrimitive.Close
            aria-label="Închide"
            // size-4: the dialog's sizing rule (globals.css) gives every
            // non-footer child inline-size containment, which collapsed this
            // shrink-to-fit button to 0px wide and anchored its hint off-centre.
            className="absolute top-4 right-4 size-4 text-muted-foreground outline-none transition-colors duration-150 ease-out hover:text-foreground focus-visible:text-foreground"
          >
            <X className="size-4" />
          </DialogPrimitive.Close>
        </Hint>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

function NMDialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="nm-dialog-header"
      // Right padding keeps a long title clear of the X (#169).
      className={cn("grid gap-1.5 pr-6", className)}
      {...props}
    />
  );
}

// The action row. Desktop: always one line — the dialog widens to fit it
// (see NMDialogContent). Phones: one full-width button per row, the main
// action on top and „Închide” at the bottom (the row is reversed), and a
// label longer than the screen wraps inside its button.
//
// „Închide” sits first, on the left, and closes like the X (#169), so a
// dialog never needs its own „Anulează”/„Renunță” that only closes. Turn it
// off (`close={false}`) where the dialog's own buttons already say how to
// leave it; disable it while an action that must finish is running.
function NMDialogFooter({
  className,
  children,
  close = true,
  closeDisabled = false,
  closeSize = "md",
  closeHint = "Închide fereastra; modificările nesalvate se pierd",
  ...props
}: React.ComponentProps<"div"> & {
  close?: boolean;
  closeDisabled?: boolean;
  closeSize?: "sm" | "md";
  closeHint?: string;
}) {
  return (
    <div
      data-slot="nm-dialog-footer"
      className={cn(
        "flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end max-sm:[&>*]:w-full max-sm:[&>*]:whitespace-normal max-sm:[&>*]:text-center",
        className,
      )}
      {...props}
    >
      {close && (
        <DialogPrimitive.Close asChild>
          <NMButton
            type="button"
            variant="ghost"
            size={closeSize}
            disabled={closeDisabled}
            className="sm:mr-auto"
            hint={closeHint}
          >
            Închide
          </NMButton>
        </DialogPrimitive.Close>
      )}
      {children}
    </div>
  );
}

function NMDialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="nm-dialog-title"
      className={cn(
        "font-sans text-xl font-semibold tracking-tight",
        className,
      )}
      {...props}
    />
  );
}

function NMDialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="nm-dialog-description"
      className={cn("font-mono text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

export {
  NMDialog,
  NMDialogTrigger,
  NMDialogClose,
  NMDialogContent,
  NMDialogHeader,
  NMDialogFooter,
  NMDialogTitle,
  NMDialogDescription,
};
