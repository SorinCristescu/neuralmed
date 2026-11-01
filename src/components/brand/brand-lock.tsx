"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";

import { MorphingLogo } from "@/components/brand/morphing-logo";
import { cn } from "@/lib/utils";

// The NeuralMed lockup: animated square mark + wordmark, linking home. The
// mark writes itself on hover/focus. Shared by the app sidebar header, the
// landing nav/footer and the auth pages so the four never drift.
// The wordmark asset is black: `onDark` inverts it for an ink background in
// any theme (the landing footer), and the dark theme inverts it everywhere
// else — without that it rendered black on the dark sidebar.
//
// Other link props are passed through to the <Link>, so a tooltip trigger
// (Hint) can wrap the lockup; its focus and hover handlers run alongside the
// mark's own.
export function BrandLock({
  href = "/",
  onDark = false,
  className,
  onMouseEnter,
  onMouseLeave,
  onFocus,
  onBlur,
  ...rest
}: Omit<React.ComponentProps<typeof Link>, "href"> & {
  href?: string;
  onDark?: boolean;
}) {
  const [hovered, setHovered] = React.useState(false);
  return (
    <Link
      {...rest}
      href={href}
      onMouseEnter={(e) => {
        setHovered(true);
        onMouseEnter?.(e);
      }}
      onMouseLeave={(e) => {
        setHovered(false);
        onMouseLeave?.(e);
      }}
      onFocus={(e) => {
        setHovered(true);
        onFocus?.(e);
      }}
      onBlur={(e) => {
        setHovered(false);
        onBlur?.(e);
      }}
      className={cn("flex items-center gap-2", className)}
    >
      <div className="flex h-9 w-9 items-center justify-center bg-primary">
        <MorphingLogo
          size={24}
          color="#ffffff"
          startAnimation={hovered}
          className="block"
        />
      </div>

      <Image
        src="/assets/logo-wordmark-black.svg"
        alt="NeuralMed"
        width={125}
        height={30}
        preload
        className={onDark ? "invert" : "dark:invert"}
      />
    </Link>
  );
}
