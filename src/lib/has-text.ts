import * as React from "react";

// Whether a React tree contains any text, visible or screen-reader-only. A
// button without any has no accessible name of its own, so its hint must
// supply one (NMButton).
//
// Kept out of components/ui/hint.tsx on purpose: that file is "use client",
// and NMButton also renders inside Server Components, which cannot call a
// function exported from a client module.
export function hasText(node: React.ReactNode): boolean {
  if (typeof node === "string") return node.trim() !== "";
  if (typeof node === "number") return true;
  if (Array.isArray(node)) return node.some(hasText);
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return hasText(node.props.children);
  }
  return false;
}
