import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

// NeuralMed DS card (docs/design.md § Components): flat panel — separation
// from a 1px border, never a shadow. Variants: surface (warm gray), outline
// (white), dark (ink, for pricing/stat blocks).
const nmCardVariants = cva("rounded-none border", {
  variants: {
    variant: {
      surface: "border-border bg-surface-card text-foreground",
      outline: "border-border bg-white text-foreground",
      dark: "border-ink bg-ink text-white",
    },
  },
  defaultVariants: {
    variant: "outline",
  },
});

function NMCard({
  className,
  variant,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof nmCardVariants>) {
  return (
    <div
      data-slot="nm-card"
      className={cn(nmCardVariants({ variant }), className)}
      {...props}
    />
  );
}

function NMCardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="nm-card-header"
      className={cn("grid gap-2 p-6 pb-0", className)}
      {...props}
    />
  );
}

function NMCardTitle({ className, ...props }: React.ComponentProps<"h2">) {
  return (
    <h2
      data-slot="nm-card-title"
      className={cn(
        "font-sans text-xl font-semibold tracking-tight",
        className,
      )}
      {...props}
    />
  );
}

function NMCardDescription({
  className,
  ...props
}: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="nm-card-description"
      className={cn("font-mono text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

function NMCardContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="nm-card-content"
      className={cn("grid gap-4 p-6", className)}
      {...props}
    />
  );
}

function NMCardFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="nm-card-footer"
      className={cn("grid gap-3 p-6 pt-0", className)}
      {...props}
    />
  );
}

export {
  NMCard,
  NMCardContent,
  NMCardDescription,
  NMCardFooter,
  NMCardHeader,
  NMCardTitle,
};
