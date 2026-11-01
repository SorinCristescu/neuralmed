"use client"

import * as React from "react"
import { Tooltip as TooltipPrimitive } from "radix-ui"

import { useFinePointer } from "@/hooks/use-fine-pointer"
import { useTooltipsEnabled } from "@/lib/tooltip-preference"
import { cn } from "@/lib/utils"

// Set by TooltipProvider. Radix throws when a tooltip renders without a
// provider, and shared components (NMButton, NMDialog) also render on
// surfaces that deliberately have none, such as the patient portal. Hint reads
// this flag and renders its bare trigger there instead of crashing.
const TooltipShellContext = React.createContext(false)

function useInTooltipShell() {
  return React.useContext(TooltipShellContext)
}

function TooltipProvider({
  delayDuration = 0,
  // A hint is text, with nothing in it to click, so it closes as soon as the
  // pointer leaves its trigger. Left hoverable, a hint lying over a neighbour
  // (the clock's over the bell) blocked that neighbour, and Radix ignored
  // every other trigger while the pointer was "on its way" to the open panel.
  disableHoverableContent = true,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipShellContext.Provider value={true}>
      <TooltipPrimitive.Provider
        data-slot="tooltip-provider"
        delayDuration={delayDuration}
        disableHoverableContent={disableHoverableContent}
        {...props}
      />
    </TooltipShellContext.Provider>
  )
}

function Tooltip({
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  return <TooltipPrimitive.Root data-slot="tooltip" {...props} />
}

function TooltipTrigger({
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />
}

function TooltipContent({
  className,
  // 8px between the trigger and the arrow's point, as on the bell and the
  // assistant launcher: the reference look for every hint in the app.
  sideOffset = 8,
  // Radix flips to the opposite side when the chosen one has no room; keep
  // the panel at least this far from the window edge when it does.
  collisionPadding = 8,
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  // The app-wide opt-out (Profil → Preferințe), and touch screens, which
  // cannot hover. Both are enforced HERE, in the one component every tooltip
  // renders through, so a tooltip added anywhere obeys them without its author
  // having to know they exist. Triggers keep working; only the hint is
  // suppressed.
  const tooltipsEnabled = useTooltipsEnabled()
  const finePointer = useFinePointer()
  if (!tooltipsEnabled || !finePointer) return null

  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        className={cn(
          "z-50 inline-flex w-fit max-w-xs origin-(--radix-tooltip-content-transform-origin) items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs text-foreground shadow-md has-data-[slot=kbd]:pr-1.5 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 **:data-[slot=kbd]:relative **:data-[slot=kbd]:isolate **:data-[slot=kbd]:z-50 **:data-[slot=kbd]:rounded-sm data-[state=delayed-open]:animate-in data-[state=delayed-open]:fade-in-0 data-[state=delayed-open]:zoom-in-95 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
          className
        )}
        {...props}
      >
        {children}
        {/* No per-side handling needed: Radix rotates the arrow's WRAPPER span
            (`rotate(-90deg)` for side=left, and so on), so in the arrow's own
            frame the panel is always "up" and the point always "down" — for
            every side. Everything below is therefore written once, in local
            coordinates.
              • rotate-45 turns the square into a diamond, whose downward point
                is formed by its right and bottom edges — hence border-r/b.
              • translate-y pulls it back UP into the panel so its opaque fill
                masks the panel's border where they meet, leaving one
                continuous outline around the point.
            The distance is a plain -50%, not the primitive's -50%-2px: that
            extra 2px suffices for an UNBORDERED arrow, where only a background
            seam has to vanish, but a bordered panel needs its border line to
            cross the diamond at its widest — i.e. exactly through the centre —
            or the border stays visible either side of the point. At -50% the
            diamond straddles the edge: half inside masking the border, half
            outside forming the point. */}
        <TooltipPrimitive.Arrow
          data-slot="tooltip-arrow"
          className="z-50 size-2.5 -translate-y-1/2 rotate-45 rounded-[2px] border-r border-b border-border bg-background fill-background"
        />
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  )
}

export {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
  useInTooltipShell,
}
