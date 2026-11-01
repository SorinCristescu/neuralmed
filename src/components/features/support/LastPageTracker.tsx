"use client";

import * as React from "react";
import { usePathname } from "next/navigation";

import { LAST_PAGE_KEY } from "@/components/features/support/last-page";

/** Remembers the screen before Suport (renders nothing). */
export function LastPageTracker() {
  const path = usePathname();
  React.useEffect(() => {
    if (path.startsWith("/support")) return;
    try {
      window.sessionStorage.setItem(LAST_PAGE_KEY, path);
    } catch {
      // Private mode or storage full: the field just starts empty.
    }
  }, [path]);
  return null;
}
