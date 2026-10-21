"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth, useClerk } from "@clerk/nextjs";
import { LogOut, Menu, Moon, Sun, X } from "lucide-react";

import { BrandLock } from "@/components/brand/brand-lock";
import { useTheme, type Theme } from "@/components/theme-provider";
import { setLandingLang, useLandingLang } from "@/components/features/landing/lang-store";
import { ArrowLink, Bi } from "@/components/features/landing/primitives";
import { LEGAL_LINKS } from "./legal-content";

// Marketing chrome shared by every public page: fixed nav (desktop links +
// mobile sheet), footer with the theme/language toggles. Active route gets
// the indigo underline.

export const NAV_LINKS = [
  { href: "/", ro: "Acasă", en: "Home" },
  { href: "/scrib-ai", ro: "Scrib AI", en: "Scrib AI" },
  { href: "/asistent-virtual", ro: "Asistent virtual", en: "Virtual assistant" },
  { href: "/receptie", ro: "Recepție", en: "Reception" },
  { href: "/raportare", ro: "Raportare", en: "Reporting" },
  { href: "/pricing", ro: "Prețuri", en: "Pricing" },
  { href: "/contact", ro: "Contact", en: "Contact" },
] as const;

// Appended last to the nav only for signed-in visitors.
const DASHBOARD_LINK = { href: "/dashboard", ro: "Dashboard", en: "Dashboard" } as const;

// RO/EN switch — lives in the footer (moved out of the nav per founder
// request). `onDark` restyles it for the dark footer while keeping the same
// square, ink-bordered language.
export function LanguageToggle({ onDark = false }: { onDark?: boolean }) {
  const lang = useLandingLang();
  const border = onDark ? "border-[#3d3b3b]" : "border-(--lp-line)";
  return (
    <div className={`flex border ${border}`}>
      {(["ro", "en"] as const).map((l) => (
        <button
          key={l}
          type="button"
          onClick={() => setLandingLang(l)}
          aria-pressed={lang === l}
          aria-label={l === "ro" ? "Română" : "English"}
          className={`cursor-pointer px-3 py-1.75 font-mono text-[11px] tracking-[0.04em] uppercase transition-colors duration-150 ${
            l === "en" ? `border-l ${border}` : ""
          } ${
            lang === l
              ? onDark
                ? "bg-(--lp-surface) text-(--lp-ink)"
                : "bg-ink text-white"
              : onDark
                ? "bg-transparent text-(--lp-faint) hover:bg-[#2c2c2c]"
                : "bg-transparent text-(--lp-ink) hover:bg-(--lp-panel)"
          }`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

// Theme unknown until hydration — render nothing server-side so the active
// state never mismatches (repo convention, see user/preferences.tsx).
function useMounted() {
  return React.useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}

// Light/dark switch — sits beside the language toggle in the footer. It
// writes the app-wide preference (theme-provider toggles `.dark` on <html>),
// which now restyles the landing itself via its --lp-* palette AND carries
// into the practice UI after sign-in. Mirrors LanguageToggle's square,
// ink-bordered layout with Sun/Moon icons.
export function ThemeToggle({ onDark = false }: { onDark?: boolean }) {
  const { theme, setTheme } = useTheme();
  const mounted = useMounted();
  const border = onDark ? "border-[#3d3b3b]" : "border-(--lp-line)";
  const options = [
    { value: "light" as Theme, label: "Luminos", icon: Sun },
    { value: "dark" as Theme, label: "Întunecat", icon: Moon },
  ];
  return (
    <div className={`flex border ${border}`}>
      {options.map(({ value, label, icon: Icon }, i) => {
        const active = mounted && theme === value;
        return (
          <button
            key={value}
            type="button"
            onClick={() => setTheme(value)}
            aria-pressed={active}
            aria-label={label}
            className={`flex cursor-pointer items-center px-3 py-2 transition-colors duration-150 ${
              i === 1 ? `border-l ${border}` : ""
            } ${
              active
                ? onDark
                  ? "bg-(--lp-surface) text-(--lp-ink)"
                  : "bg-ink text-white"
                : onDark
                  ? "bg-transparent text-(--lp-faint) hover:bg-[#2c2c2c]"
                  : "bg-transparent text-(--lp-ink) hover:bg-(--lp-panel)"
            }`}
          >
            <Icon className="size-3.5" />
          </button>
        );
      })}
    </div>
  );
}

function NavLink({
  href,
  ro,
  en,
  onClick,
  className = "",
}: {
  href: string;
  ro: string;
  en: string;
  onClick?: () => void;
  className?: string;
}) {
  const path = usePathname();
  const active = href === "/" ? path === "/" : path.startsWith(href);
  return (
    <Link
      href={href}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={`relative px-0.5 py-1 text-(--lp-ink) transition-colors duration-150 hover:bg-(--lp-panel) after:absolute after:inset-x-0 after:-bottom-0.5 after:h-0.5 after:origin-left after:scale-x-0 after:bg-(--lp-primary) after:transition-transform after:duration-200 hover:after:scale-x-100 ${
        active ? "after:scale-x-100" : ""
      } ${className}`}
    >
      <Bi ro={ro} en={en} />
    </Link>
  );
}

export function LandingNav() {
  const [open, setOpen] = React.useState(false);
  const close = () => setOpen(false);
  // A pending session (org not chosen yet) is still a signed-in visitor:
  // /dashboard is where they finish choosing the cabinet.
  const { isSignedIn } = useAuth({ treatPendingAsSignedOut: false });
  const { signOut } = useClerk();
  const links = isSignedIn ? [...NAV_LINKS, DASHBOARD_LINK] : NAV_LINKS;
  return (
    <nav className="fixed top-0 right-0 left-0 z-100 box-border flex h-16 items-center justify-between gap-4 border-b border-(--lp-hairline) bg-(--lp-nav) px-5 backdrop-blur-xl md:px-8">
      <BrandLock href="/" />
      <div className="max-lg:hidden items-center gap-6 font-mono text-xs tracking-[0.04em] uppercase lg:flex">
        {links.filter((l) => l.href !== "/").map((l) => (
          <NavLink key={l.href} {...l} />
        ))}
      </div>
      <div className="flex items-center gap-2">
        <ArrowLink href="/contact#demo" variant="ghost" className="max-sm:hidden px-4 py-2">
          <Bi ro="Programează demo" en="Book a demo" />
        </ArrowLink>
        {isSignedIn ? (
          // Same action as the Profile page's Deconectare, in the nav's
          // primary-button styling.
          <button
            type="button"
            onClick={() => signOut({ redirectUrl: "/" })}
            className="inline-flex cursor-pointer items-center justify-center gap-2 bg-(--lp-primary) px-4 py-2 font-mono text-xs font-medium tracking-[0.04em] text-white uppercase transition-colors duration-150 ease-out outline-none hover:bg-(--lp-primary-hover) focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#005fcc] active:bg-(--lp-primary-active)"
          >
            <LogOut aria-hidden className="size-3.5" />
            <Bi ro="Deconectare" en="Sign out" />
          </button>
        ) : (
          <ArrowLink href="/sign-in" className="px-4 py-2">
            <Bi ro="Autentificare" en="Sign in" />
          </ArrowLink>
        )}
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls="nm-mobile-nav"
          aria-label={open ? "Închide meniul" : "Deschide meniul"}
          className="flex h-9 w-9 cursor-pointer items-center justify-center border border-(--lp-line) text-(--lp-ink) lg:hidden"
        >
          {open ? <X className="size-4" /> : <Menu className="size-4" />}
        </button>
      </div>
      {open && (
        <div
          id="nm-mobile-nav"
          className="absolute inset-x-0 top-16 flex flex-col gap-1 border-b border-(--lp-hairline) bg-(--lp-bg) px-5 py-4 font-mono text-sm tracking-[0.04em] uppercase lg:hidden"
        >
          {links.map((l) => (
            <NavLink key={l.href} {...l} onClick={close} className="py-2.5" />
          ))}
          <ArrowLink href="/contact#demo" variant="ghost" className="mt-2 sm:hidden">
            <Bi ro="Programează demo" en="Book a demo" />
          </ArrowLink>
        </div>
      )}
    </nav>
  );
}

export function LandingFooter() {
  return (
    <footer className="bg-ink px-8 pt-16 pb-10">
      <div className="mx-auto max-w-300">
        <div className="flex flex-wrap items-start justify-between gap-8 border-b border-[#3d3b3b] pb-10">
          <div>
            <BrandLock href="/" onDark className="mb-4" />
            <p className="max-w-85 font-mono text-xs leading-relaxed text-(--lp-faint)">
              <Bi
                ro="Mai mult timp cu pacientul."
                en="More time with the patient."
              />
            </p>
          </div>
          <div className="flex flex-wrap gap-16 font-mono text-[11px] tracking-wider uppercase">
            <div className="flex flex-col gap-2.5">
              <span className="text-(--lp-muted)">
                <Bi ro="Produs" en="Product" />
              </span>
              {NAV_LINKS.slice(1, 5).map((l) => (
                <Link key={l.href} href={l.href} className="text-white hover:underline">
                  <Bi ro={l.ro} en={l.en} />
                </Link>
              ))}
            </div>
            <div className="flex flex-col gap-2.5">
              <span className="text-(--lp-muted)">
                <Bi ro="Companie" en="Company" />
              </span>
              <Link href="/pricing" className="text-white hover:underline">
                <Bi ro="Prețuri" en="Pricing" />
              </Link>
              <Link href="/contact" className="text-white hover:underline">
                Contact
              </Link>
              <Link href="/contact#demo" className="text-white hover:underline">
                <Bi ro="Programează demo" en="Book a demo" />
              </Link>
              <Link href="/sign-in" className="text-white hover:underline">
                <Bi ro="Autentificare" en="Sign in" />
              </Link>
            </div>
            <div className="flex flex-col gap-2.5">
              <span className="text-(--lp-muted)">Legal</span>
              {LEGAL_LINKS.map((l) => (
                <Link key={l.href} href={l.href} className="text-white hover:underline">
                  <Bi ro={l.ro} en={l.en} />
                </Link>
              ))}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-4 pt-6 font-mono text-[10px] tracking-wider uppercase text-(--lp-muted)">
          <span className="max-w-125">
            <Bi
              ro="NeuralMed este un asistent automat. Decizia clinică aparține, întotdeauna, medicului."
              en="NeuralMed is an automated assistant. The clinical decision always belongs to the physician."
            />
          </span>
          <div className="flex items-center gap-4">
            <ThemeToggle onDark />
            <LanguageToggle onDark />
            <span>© 2026 NEURALMED</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
