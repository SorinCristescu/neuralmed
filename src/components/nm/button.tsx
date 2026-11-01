import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { Hint, type HintSide } from "@/components/ui/hint";
import { hasText } from "@/lib/has-text";
import { cn } from "@/lib/utils";

// NeuralMed DS button (docs/design.md § Components): Geist Mono uppercase
// label, weight 500, radius 0, 150ms ease-out. Filled variants darken
// through primary-strong (hover) to primary-pressed; ghost carries a 1px ink
// border and tints to the warm-gray surface. Disabled = surface-deep bg +
// faint text — never opacity.
const nmButtonVariants = cva(
  // Disabled keeps each variant's own colors (indigo primary stays indigo)
  // at reduced opacity — CTAs never fall back to a gray fill.
  "inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-none border font-mono font-medium uppercase tracking-[0.04em] whitespace-nowrap transition-colors duration-150 ease-out outline-none select-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring disabled:pointer-events-none disabled:cursor-default disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        primary:
          "border-primary bg-primary text-primary-foreground hover:border-primary-strong hover:bg-primary-strong active:border-primary-pressed active:bg-primary-pressed",
        dark: "border-ink bg-ink text-white hover:bg-black active:bg-black",
        ghost:
          "border-border bg-background text-foreground hover:border-primary hover:bg-primary hover:text-white active:bg-surface-deep",
        danger:
          "border-destructive bg-destructive text-white hover:border-danger-strong hover:bg-danger-strong",
        link: "border-transparent text-foreground underline-offset-4 hover:underline disabled:border-transparent disabled:bg-transparent",
      },
      size: {
        sm: "px-4 py-2 text-xs",
        md: "px-5 py-3 text-sm",
        bar: "w-full px-6 py-5 text-sm",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  },
);

function NMButton({
  className,
  variant,
  size,
  hint,
  disabledHint,
  hintSide,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof nmButtonVariants> & {
    // Contextual hint shown on hover and focus (components/ui/hint.tsx says
    // what to write and which side to pick).
    hint?: string;
    // Shown instead while the button is disabled: why it cannot be used yet.
    disabledHint?: string;
    hintSide?: HintSide;
  }) {
  // An icon-only button has no name of its own; its hint becomes one, so a
  // pointer user and a screen-reader user are told the same thing.
  const ariaLabel =
    props["aria-label"] ??
    (hint && !hasText(props.children) ? hint : undefined);
  return (
    <Hint
      text={props.disabled && disabledHint ? disabledHint : hint}
      side={hintSide}
      explainDisabled={disabledHint != null}
      wrapperClassName={size === "bar" ? "flex w-full" : undefined}
    >
      <button
        data-slot="nm-button"
        className={cn(nmButtonVariants({ variant, size }), className)}
        {...props}
        aria-label={ariaLabel}
      />
    </Hint>
  );
}

export { NMButton, nmButtonVariants };
