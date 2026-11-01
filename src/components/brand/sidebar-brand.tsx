"use client";

import * as React from "react";
import Link from "next/link";

import { BrandLock } from "@/components/brand/brand-lock";
import { MorphingLogo } from "@/components/brand/morphing-logo";
import { Hint } from "@/components/ui/hint";

// Where the logo leads (the landing page, by default).
const HINT = "Pagina de prezentare NeuralMed";

// Sidebar header content shared by the practice and platform shells: the
// full lockup when the sidebar is expanded, the square animated mark alone on
// the collapsed icon rail. `href` is where the logo leads.
export function SidebarBrand({ href = "/" }: { href?: string }) {
  const [hovered, setHovered] = React.useState(false);
  return (
    <>
      <Hint text={HINT} side="right">
        <BrandLock href={href} className="group-data-[collapsible=icon]:hidden" />
      </Hint>

      <Hint text={HINT} side="right">
        <Link
          href={href}
          aria-label="NeuralMed"
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          onFocus={() => setHovered(true)}
          onBlur={() => setHovered(false)}
          className="hidden h-9 w-9 items-center justify-center bg-primary group-data-[collapsible=icon]:flex"
        >
          <MorphingLogo size={24} color="#ffffff" startAnimation={hovered} className="block" />
        </Link>
      </Hint>
    </>
  );
}
