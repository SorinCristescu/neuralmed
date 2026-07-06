import Link from "next/link";

import { OrgSwitcher } from "@/components/features/org/org-switcher";
import { UserCard } from "@/components/features/user/user-card";
import { cn } from "@/lib/utils";

export type NavRole = "physician" | "assistant" | "admin";

type NavItem = { href: string; label: string };

// Role-scoped navigation (TASK-014). Physicians (and the owner-physician)
// get the full clinical nav; assistants never see clinical patients or
// forms; pure admins get the business set. This mirrors — but never
// replaces — the DB-level scoping: hiding a link is UX, RLS is security.
const NAV: Record<NavRole, NavItem[]> = {
  physician: [
    { href: "/account", label: "Organizație" },
    { href: "/dashboard", label: "Azi" },
    { href: "/schedule", label: "Program" },
    { href: "/patients", label: "Pacienți" },
    { href: "/forms", label: "Formulare" },
    { href: "/reports", label: "Rapoarte" },
    { href: "/settings", label: "Setări" },
  ],
  assistant: [
    { href: "/dashboard", label: "Azi" },
    { href: "/schedule", label: "Program" },
    { href: "/reports", label: "Rapoarte" },
    { href: "/settings", label: "Setări" },
  ],
  admin: [
    { href: "/account", label: "Organizație" },
    { href: "/dashboard", label: "Azi" },
    { href: "/reports", label: "Rapoarte" },
    { href: "/settings", label: "Setări" },
  ],
};

export function Sidebar({ role }: { role: NavRole }) {
  return (
    <aside
      data-role={role}
      className="flex h-screen w-52 shrink-0 flex-col border-r border-border bg-surface-card"
    >
      <div className="border-b border-border p-4">
        <span className="font-sans text-lg font-bold tracking-tight text-primary">
          NeuralMed
        </span>
      </div>
      <OrgSwitcher />
      <nav
        aria-label="Navigare principală"
        className="flex flex-1 flex-col overflow-y-auto p-2"
      >
        {NAV[role].map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              "px-3 py-2.5 font-mono text-xs font-medium uppercase tracking-[0.04em] text-foreground",
              "transition-colors duration-150 ease-out hover:bg-surface-deep",
            )}
          >
            {item.label}
          </Link>
        ))}
      </nav>
      <UserCard />
    </aside>
  );
}
