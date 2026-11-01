"use client"

import * as React from "react"

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useInTooltipShell,
} from "@/components/ui/tooltip"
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
// disabled.
export function Hint({
  text,
  side = "top",
  align,
  wrapperClassName,
  children,
}: {
  // Nothing to say: the child renders untouched, so call sites can pass a
  // conditional hint without branching.
  text: React.ReactNode | undefined
  side?: Side
  align?: "start" | "center" | "end"
  // Classes for the span that stands in for a disabled trigger (see below).
  // Default `inline-flex`; pass `flex w-full` for a full-width button.
  wrapperClassName?: string
  children: React.ReactElement<{ disabled?: boolean }>
}) {
  const inShell = useInTooltipShell()
  if (text == null || text === "" || !inShell) return children

  // A disabled control fires no pointer or focus events (NMButton even sets
  // pointer-events: none), so Radix would never open its hint, and the hint
  // is what explains WHY it is disabled. A focusable span takes its place as
  // the trigger.
  const trigger = children.props.disabled ? (
    <span tabIndex={0} className={cn("inline-flex", wrapperClassName)}>
      {children}
    </span>
  ) : (
    children
  )

  return (
    <Tooltip>
      <TooltipTrigger asChild>{trigger}</TooltipTrigger>
      <TooltipContent side={side} align={align}>
        {text}
      </TooltipContent>
    </Tooltip>
  )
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
