import Link from "next/link";

// Portal chrome (W10 UI, plan phase C).
//
// The portal had no layout at all while it was one page — `page.tsx` carried
// its own `max-w-3xl` wrapper. A second route makes that a copy, so the
// wrapper moves here.
//
// ⚠️ DELIBERATELY NOT THE PRACTICE SHELL. No sidebar, no breadcrumbs, no
// notification bell, no assistant launcher. A patient is not a user of the
// clinical application; they are a person reading their own file. The practice
// layout's three-provider contract (SidebarContext, BreadcrumbTrailContext,
// TooltipProvider) is exactly what must NOT be inherited here — importing a
// cabinet component into this tree would fail at runtime, and that failure is
// a useful fence.
//
// Navigation is two links because there are two pages. When there is a third,
// this is the place to reconsider — not before.

const LINKS = [
  { href: "/portal", label: "Dosarul meu" },
  { href: "/portal/declaratii", label: "Declarațiile mele" },
];

export default function PortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="mx-auto grid w-full max-w-3xl gap-6 p-8">
        <nav
          aria-label="Navigare portal"
          className="flex flex-wrap gap-px border border-border-muted bg-border-muted"
        >
          {LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="flex-1 bg-card px-4 py-3 text-center font-mono text-xs uppercase tracking-[0.04em] transition-colors duration-150 ease-out hover:bg-primary hover:text-white"
            >
              {l.label}
            </Link>
          ))}
        </nav>
        {children}
      </div>
    </main>
  );
}
