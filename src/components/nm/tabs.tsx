"use client";

import * as React from "react";
import { Tabs as TabsPrimitive } from "radix-ui";

import { Hint, type HintSide } from "@/components/ui/hint";
import { cn } from "@/lib/utils";

// NeuralMed tabs on the Radix Tabs primitive. Underline style, flat (radius
// 0), mono uppercase labels, indigo active indicator — matches the DS
// controls. No shadcn defaults.
function NMTabs({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root
      data-slot="nm-tabs"
      className={cn("flex flex-col", className)}
      {...props}
    />
  );
}

function NMTabsList({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      data-slot="nm-tabs-list"
      className={cn(
        "flex items-center gap-6 border-b border-border-muted",
        className,
      )}
      {...props}
    />
  );
}

function NMTabsTrigger({
  className,
  hint,
  // Tabs sit under the top bar or at the head of a card: open downwards.
  hintSide = "bottom",
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger> & {
  // What the tab holds (components/ui/hint.tsx says what to write).
  hint?: string;
  hintSide?: HintSide;
}) {
  return (
    <Hint text={hint} side={hintSide}>
      <TabsPrimitive.Trigger
        data-slot="nm-tabs-trigger"
        className={cn(
          "-mb-px border-b-2 border-transparent px-1 py-3 font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground outline-none transition-colors duration-150 ease-out",
          "hover:text-foreground focus-visible:text-foreground",
          "data-[state=active]:border-primary data-[state=active]:text-foreground",
          "disabled:pointer-events-none disabled:opacity-50",
          className,
        )}
        {...props}
      />
    </Hint>
  );
}

function NMTabsContent({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="nm-tabs-content"
      className={cn("outline-none", className)}
      {...props}
    />
  );
}

export { NMTabs, NMTabsList, NMTabsTrigger, NMTabsContent };
