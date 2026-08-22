"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";

import { MorphingLogo } from "@/components/brand/morphing-logo";
import { cn } from "@/lib/utils";

// The NeuralMed lockup: animated square mark + wordmark, linking home. The
// mark writes itself on hover/focus. Shared by the app sidebar header, the
// landing nav/footer and the auth pages so the four never drift.
// `onDark` inverts the black wordmark to white for ink backgrounds.
export function BrandLock({
  href = "/",
  onDark = false,
  className,
}: {
  href?: string;
  onDark?: boolean;
  className?: string;
}) {
  const [hovered, setHovered] = React.useState(false);
  return (
    <Link
      href={href}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setHovered(true)}
      onBlur={() => setHovered(false)}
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
        className={onDark ? "invert" : undefined}
      />
    </Link>
  );
}
