"use client"

import * as React from "react"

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
//   top bar, right half (clock, bell) ............................. left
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
}) {
  const inShell = useInTooltipShell()
  const enabled = useTooltipsEnabled()
  const finePointer = useFinePointer()
  // Static per surface: a shell either mounts a TooltipProvider or it doesn't.
  if (!inShell) return children

  const trigger = explainDisabled ? (
    <span
      tabIndex={children.props.disabled ? 0 : undefined}
      className={cn("inline-flex", wrapperClassName)}
    >
      {children}
    </span>
  ) : (
    children
  )
  const show = text != null && text !== "" && enabled && finePointer

  return (
    <Tooltip>
      {/* Nothing to show: the two events that open a tooltip are cancelled
          here, and Radix skips its own handler for a cancelled event. The
          tooltip stays shut, so the trigger never points aria-describedby at
          a panel that is not there. The tree stays the same either way. */}
      <TooltipTrigger
        asChild
        onPointerMove={show ? undefined : preventOpen}
        onFocus={show ? undefined : preventOpen}
      >
        {trigger}
      </TooltipTrigger>
      {show && (
        <TooltipContent side={side} align={align}>
          {text}
        </TooltipContent>
      )}
    </Tooltip>
  )
}

function preventOpen(event: React.SyntheticEvent) {
  event.preventDefault()
}

// Whether a React tree contains any text, visible or screen-reader-only. A
// button without any has no accessible name of its own, so its hint must
// supply one.
export function hasText(node: React.ReactNode): boolean {
  if (typeof node === "string") return node.trim() !== ""
  if (typeof node === "number") return true
  if (Array.isArray(node)) return node.some(hasText)
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return hasText(node.props.children)
  }
  return false
}

export type { Side as HintSide }
