"use client";

import * as React from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { X } from "lucide-react";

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
          "fixed top-1/2 left-1/2 z-50 grid w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-5 border border-border bg-card p-6 text-foreground shadow-lg outline-none sm:max-w-md",
          "data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95",
          className,
        )}
        {...props}
      >
        {children}
        <DialogPrimitive.Close
          aria-label="Închide"
          className="absolute top-4 right-4 text-muted-foreground outline-none transition-colors duration-150 ease-out hover:text-foreground focus-visible:text-foreground"
        >
          <X className="size-4" />
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

function NMDialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="nm-dialog-header"
      className={cn("grid gap-1.5", className)}
      {...props}
    />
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
  NMDialogTitle,
  NMDialogDescription,
};
