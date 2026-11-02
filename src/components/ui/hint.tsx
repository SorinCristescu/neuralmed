"use client"

import * as React from "react"
import { Slot } from "radix-ui"

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useInTooltipShell,
} from "@/components/ui/tooltip"
import { useFinePointer } from "@/hooks/use-fine-pointer"
import { useTooltipsEnabled } from "@/lib/tooltip-preference"
import { cn } from "@/lib/utils"

type Side = "top" | "right" | "bottom" | "left"

// A contextual hint ("sfat contextual") on one element: the one-line way to put
// a tooltip on anything in the cabinet. Plan: docs/plans/tooltipuri.md.
//
// WHICH SIDE. Default `top`. Pick by where the element sits, so the panel
// opens into free space:
//   sidebar (items, brand, user card) ............................. right
//   top bar, left half (menu toggle, cabinet switcher, breadcrumb)  bottom
//   top bar, right half (bell) .................................... left
//   top bar, flush right (clock) ........................ bottom, align end
//   fixed bottom-right button (assistant) ......................... left
//   toolbars under the top bar, page tabs ......................... bottom
//   row actions in tables, buttons inside content ................. top
//   fixed bottom bars (save, sign), dialog footers ................ top
//   flush against the content's right edge ........................ left
//   flush against the content's left edge ......................... right
// Radix flips to the opposite side by itself when the chosen one has no room.
//
// WHAT TO WRITE. One sentence in Romanian, polite form, ~90 characters max.
// A labelled button gets what happens or what it costs, never its own label
// repeated. An icon-only button gets the action's name (which then also
// serves as its accessible name, see NMButton). A disabled one gets why it is
// disabled (NMButton's `disabledHint`).
//
// The element tree never depends on `text` or on the child's `disabled`, so a
// button that turns disabled mid-click (a submit) keeps its DOM node and its
// keyboard focus.
export function Hint({
  text,
  side = "top",
  align,
  explainDisabled = false,
  wrapperClassName,
  children,
  ...forwarded
}: {
  // Nothing to say: no hint opens. Call sites can pass a conditional hint.
  text: React.ReactNode | undefined
  side?: Side
  align?: "start" | "center" | "end"
  // A disabled control fires no pointer or focus events (NMButton even sets
  // pointer-events: none), so its hint could never open, and that hint is
  // what explains WHY it is disabled. With this set, a span always wraps the
  // child and is the trigger; it joins the tab order only while the child is
  // disabled. Keep it constant per call site: switching it remounts the child.
  explainDisabled?: boolean
  // Classes for that span. Default `inline-flex`; `flex w-full` for a
  // full-width button.
  wrapperClassName?: string
  children: React.ReactElement<{ disabled?: boolean }>
  // Anything else came from a parent Slot (DialogTrigger asChild, …) and is
  // meant for the control; see `control` below.
} & React.HTMLAttributes<HTMLElement> & { ref?: React.Ref<HTMLElement> }) {
  const inShell = useInTooltipShell()
  const enabled = useTooltipsEnabled()
  const finePointer = useFinePointer()
  // A parent `asChild` trigger hands its props (onClick, aria-expanded, ref…)
  // to its child, and that child can be this Hint: a Server Component sends
  // <DialogTrigger asChild><NMButton hint> with NMButton already rendered, so
  // the trigger's child is NMButton's <Hint>. Those props belong to the real
  // control, so a Slot passes them on. Always present, so the tree is fixed.
  const control = <Slot.Root {...forwarded}>{children}</Slot.Root>

  // Static per surface: a shell either mounts a TooltipProvider or it doesn't.
  if (!inShell) return control

  const trigger = explainDisabled ? (
    <span
      tabIndex={children.props.disabled ? 0 : undefined}
      // The child fills the span: where a layout stretches the span (a dialog
      // footer on a narrow screen), the button stretches with it.
      className={cn("inline-flex [&>*]:flex-1", wrapperClassName)}
    >
      {control}
    </span>
  ) : (
    control
  )
  const show = text != null && text !== "" && enabled && finePointer

  return (
    // Nothing to show: held shut, so the trigger never points aria-describedby
    // at a panel that is not there, and the event is left alone for any hint
    // around this one. The tree is the same either way.
    <Tooltip open={show ? undefined : false}>
      <TooltipTrigger
        asChild
        onPointerMove={show ? claimOrYield : undefined}
        onFocus={show ? claimOrYield : undefined}
      >
        <KeepControlState>{trigger}</KeepControlState>
      </TooltipTrigger>
      {show && (
        <TooltipContent side={side} align={align}>
          {text}
        </TooltipContent>
      )}
    </Tooltip>
  )
}

// Radix's TooltipTrigger stamps the tooltip's own data-state ("closed",
// "delayed-open") on its child, and a child's own data-state loses to it. On a
// tab ("active") or a switch ("checked") that wiped the state their styles read:
// the active tab lost its blue bar. Nothing styles the tooltip's state on the
// trigger, so it stops here and the control keeps its own.
function KeepControlState(props: React.ComponentProps<typeof Slot.Root> & { "data-state"?: string }) {
  const { "data-state": tooltipState, ...rest } = props
  void tooltipState
  return <Slot.Root {...rest} />
}

// Hints can nest: a channel icon inside an appointment card, a badge inside a
// row. The event that opens one bubbles from the innermost trigger outwards,
// and every trigger it reaches would open, the outermost last, closing the
// rest. So the first hint to see an event claims it, and each one around it
// yields: cancelling the event makes Radix skip its own handler. The innermost
// hint, the most specific one, is the one that opens.
const claimed = new WeakSet<Event>()

function claimOrYield(event: React.SyntheticEvent) {
  if (claimed.has(event.nativeEvent)) event.preventDefault()
  else claimed.add(event.nativeEvent)
}

export type { Side as HintSide }
