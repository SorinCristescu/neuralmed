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

// Marketing chrome shared by every public page: fixed nav (desktop links +
// mobile sheet), footer with the theme/language toggles. Active route gets
// the indigo underline.

export const NAV_LINKS = [
  { href: "/", ro: "Acasă", en: "Home" },
  { href: "/scrib-ai", ro: "Scrib AI", en: "Scrib AI" },
  { href: "/asistent-virtual", ro: "Asistent", en: "Assistant" },
  { href: "/receptie", ro: "Recepție", en: "Reception" },
  { href: "/pacienti", ro: "Pacienți", en: "Patients" },
  { href: "/raportare", ro: "Rapoarte", en: "Reports" },
  { href: "/pricing", ro: "Prețuri", en: "Pricing" },
  { href: "/contact", ro: "Contact", en: "Contact" },
] as const;

// The product pages, for the footer's Produs column.
const PRODUCT_LINKS = NAV_LINKS.filter((l) =>
  ["/scrib-ai", "/asistent-virtual", "/receptie", "/pacienti", "/raportare"].includes(l.href),
);

// The demo deployment (DEMO_MODE=1) serves this landing too: the cabinet's
// logo leads here. A build-time constant, so each build renders one variant.
const IS_DEMO = process.env.NEXT_PUBLIC_DEMO_MODE === "1";

// Appended last to the nav only for signed-in visitors. On the demo it is
// the way back into the demo cabinet, so it says so.
const DASHBOARD_LINK = IS_DEMO
  ? ({ href: "/dashboard", ro: "Demo", en: "Demo" } as const)
  : ({ href: "/dashboard", ro: "Dashboard", en: "Dashboard" } as const);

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
          className={`flex h-11 min-w-11 cursor-pointer items-center justify-center px-3 font-mono text-xs tracking-[0.04em] uppercase transition-colors duration-150 ${
            l === "en" ? `border-l ${border}` : ""
          } ${
            lang === l
              ? onDark
                ? "bg-(--lp-surface) text-(--lp-ink)"
                : "bg-ink text-white"
              : onDark
                ? "bg-transparent text-(--lp-on-dark) hover:bg-[#2c2c2c]"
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
            className={`flex h-11 w-11 cursor-pointer items-center justify-center transition-colors duration-150 ${
              i === 1 ? `border-l ${border}` : ""
            } ${
              active
                ? onDark
                  ? "bg-(--lp-surface) text-(--lp-ink)"
                  : "bg-ink text-white"
                : onDark
                  ? "bg-transparent text-(--lp-on-dark) hover:bg-[#2c2c2c]"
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
      className={`relative px-0.5 py-1 text-(--lp-ink) after:absolute after:inset-x-0 after:-bottom-0.5 after:h-0.5 after:origin-left after:scale-x-0 after:bg-(--lp-primary) after:transition-transform after:duration-200 hover:after:scale-x-100 ${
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
  // Signed in on the demo: the visitor already has access, so "request demo
  // access" means nothing, and there is no sign-out — a prospect enters only
  // through their e-mail link and, signed out, would land on the "access
  // ended" page (src/proxy.ts). One action instead: back into the cabinet.
  const inDemo = IS_DEMO && isSignedIn;
  return (
    <nav className="fixed top-0 right-0 left-0 z-100 box-border flex h-16 items-center justify-between gap-4 border-b border-(--lp-hairline) bg-(--lp-nav) px-5 backdrop-blur-xl md:px-8">
      <BrandLock href="/" />
      <div className="max-xl:hidden items-center gap-5 font-mono text-xs tracking-[0.04em] uppercase xl:flex">
        {links.filter((l) => l.href !== "/").map((l) => (
          <NavLink key={l.href} {...l} />
        ))}
      </div>
      <div className="flex items-center gap-2">
        {inDemo ? (
          <ArrowLink href="/dashboard" className="h-11 px-4 sm:h-10">
            <Bi ro="Înapoi în demo" en="Back to the demo" />
          </ArrowLink>
        ) : (
          <>
            {/* The demo is the primary action, so on a phone it takes the
                sign-in button's place; sign-in moves into the menu sheet. */}
            <ArrowLink href="/contact#demo" className="h-11 px-4 sm:hidden">
              <Bi ro="Demo" en="Demo" />
            </ArrowLink>
            <ArrowLink href="/contact#demo" variant="ghost" className="max-sm:hidden h-10 px-4">
              <Bi ro="Solicitați acces la demo" en="Get demo access" />
            </ArrowLink>
          </>
        )}
        {inDemo ? null : isSignedIn ? (
          // Same action as the Profile page's Deconectare, in the nav's
          // primary-button styling.
          <button
            type="button"
            onClick={() => signOut({ redirectUrl: "/" })}
            className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 bg-(--lp-primary) px-4 font-mono max-sm:hidden text-xs font-medium tracking-[0.04em] text-white uppercase transition-colors duration-150 ease-out outline-none hover:bg-(--lp-primary-hover) focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#005fcc] active:bg-(--lp-primary-active)"
          >
            <LogOut aria-hidden className="size-3.5" />
            <Bi ro="Deconectare" en="Sign out" />
          </button>
        ) : (
          <ArrowLink href="/sign-in" className="max-sm:hidden h-10 px-4">
            <Bi ro="Autentificare" en="Sign in" />
          </ArrowLink>
        )}
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls="nm-mobile-nav"
          aria-label={open ? "Închideți meniul" : "Deschideți meniul"}
          className="flex h-11 w-11 cursor-pointer items-center justify-center border border-(--lp-line) text-(--lp-ink) xl:hidden"
        >
          {open ? <X className="size-4" /> : <Menu className="size-4" />}
        </button>
      </div>
      {open && (
        <div
          id="nm-mobile-nav"
          className="absolute inset-x-0 top-16 flex max-h-[calc(100dvh-4rem)] flex-col overflow-y-auto border-b border-(--lp-hairline) bg-(--lp-bg) px-5 py-3 font-mono text-sm tracking-[0.04em] uppercase xl:hidden"
        >
          {links.map((l) => (
            <NavLink key={l.href} {...l} onClick={close} className="flex min-h-11 items-center" />
          ))}
          {inDemo ? null : isSignedIn ? (
            <button
              type="button"
              onClick={() => signOut({ redirectUrl: "/" })}
              className="flex min-h-11 cursor-pointer items-center gap-2 text-left uppercase text-(--lp-ink) sm:hidden"
            >
              <LogOut aria-hidden className="size-3.5" />
              <Bi ro="Deconectare" en="Sign out" />
            </button>
          ) : (
            <NavLink href="/sign-in" ro="Autentificare" en="Sign in" onClick={close} className="flex min-h-11 items-center sm:hidden" />
          )}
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
            <p className="max-w-85 font-mono text-sm leading-relaxed text-(--lp-on-dark)">
              <Bi
                ro="Mai puțin timp pe documentație. Mai mult timp cu pacientul."
                en="Less time on documentation. More time with the patient."
              />
            </p>
          </div>
          <div className="flex flex-wrap gap-16 font-mono text-xs tracking-wider uppercase">
            <div className="flex flex-col">
              <span className="pb-2 text-(--lp-on-dark-muted)">
                <Bi ro="Produs" en="Product" />
              </span>
              {PRODUCT_LINKS.map((l) => (
                <Link key={l.href} href={l.href} className="py-1.5 text-white hover:underline">
                  <Bi ro={l.ro} en={l.en} />
                </Link>
              ))}
            </div>
            <div className="flex flex-col">
              <span className="pb-2 text-(--lp-on-dark-muted)">
                <Bi ro="Companie" en="Company" />
              </span>
              <Link href="/pricing" className="py-1.5 text-white hover:underline">
                <Bi ro="Prețuri" en="Pricing" />
              </Link>
              <Link href="/contact" className="py-1.5 text-white hover:underline">
                Contact
              </Link>
              <Link href="/contact#demo" className="py-1.5 text-white hover:underline">
                <Bi ro="Solicitați acces la demo" en="Get demo access" />
              </Link>
              <Link href="/sign-in" className="py-1.5 text-white hover:underline">
                <Bi ro="Autentificare" en="Sign in" />
              </Link>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-4 pt-6 font-mono text-xs leading-relaxed text-(--lp-on-dark-muted)">
          <span className="max-w-125">
            <Bi
              ro="NeuralMed este un asistent automat. Decizia clinică aparține, întotdeauna, medicului."
              en="NeuralMed is an automated assistant. The clinical decision always belongs to the physician."
            />
          </span>
          <div className="flex items-center gap-4">
            <ThemeToggle onDark />
            <LanguageToggle onDark />
            <span>© 2026 NeuralMed</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
