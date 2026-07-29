"use client";

import * as React from "react";

import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

// The design system's on/off switch. Square, like every other NM control —
// what makes a column of these scannable is contrast and motion, not shape: a
// soft grey rail when off rather than a filled block, indigo when on, and a
// thumb that slides rather than jumps.
//
// Wraps the shadcn primitive purely to fix the styling in one place; anything
// not listed here (checked, onCheckedChange, disabled, id, aria-label) passes
// straight through.
//
// Two sizes, because the switch has two jobs. `sm` is for dense grids — the
// notification matrix stacks 21 of them, where a tall control would double the
// table's height for no gain. `md` matches the 34px segmented controls (Temă,
// Limbă), so a switch sitting in a column beside them lines up instead of
// looking like an afterthought.
//
// Thumb travel is geometry-dependent — the primitive's default assumes a w-8
// track — so each size restates its own distances rather than inheriting a
// number that no longer fits.
const SIZES = {
  sm: [
    "h-5 w-9",
    "[&>span]:size-4",
    "[&>span]:data-[state=checked]:translate-x-4",
    "[&>span]:data-[state=unchecked]:translate-x-0.5",
  ],
  // 34px = the segmented controls' height (py-2 + text-xs leading + 1px
  // borders). Everything else is scaled from `sm` by the same 1.7 ratio, which
  // keeps the 3px gap around the thumb even at both ends of its travel.
  md: [
    "h-[34px] w-[60px]",
    "[&>span]:size-7",
    "[&>span]:data-[state=checked]:translate-x-[27px]",
    "[&>span]:data-[state=unchecked]:translate-x-[3px]",
  ],
} as const;

export function NMSwitch({
  className,
  size = "sm",
  ...props
}: React.ComponentProps<typeof Switch> & { size?: keyof typeof SIZES }) {
  return (
    <Switch
      className={cn(
        "rounded-none border-transparent transition-colors",
        "data-[state=unchecked]:bg-border-muted",
        "data-[state=checked]:bg-primary",
        "[&>span]:rounded-none [&>span]:shadow-sm",
        SIZES[size],
        className,
      )}
      {...props}
    />
  );
}
