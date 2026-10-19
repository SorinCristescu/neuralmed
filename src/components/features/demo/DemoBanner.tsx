"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { switchDemoPersona } from "@/features/demo/server/actions";
import { DEMO_PERSONAS, type DemoPersonaKey } from "@/lib/demo/personas";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

// The permanent MOD DEMO strip (docs/plans/cabinet-demo.md §Step 1, §Step 4).
// It also carries the role switcher, because some roles (Recepție) have no
// access to Organizație and still need a way back.
//
// Rendered inside the practice-keyed page column (AGENTS.md).

export function DemoBanner({ active }: { active: DemoPersonaKey }) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();

  function choose(key: DemoPersonaKey) {
    if (key === active) return;
    startTransition(async () => {
      const r = await switchDemoPersona(key);
      if (!r.ok) {
        notify.error(r.error);
        return;
      }
      // The new role may not see the current page; start from its home.
      router.push("/dashboard");
      router.refresh();
    });
  }

  return (
    <div
      role="region"
      aria-label="Mod demo"
      className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-primary bg-primary/10 px-4 py-2 text-sm sm:px-6"
    >
      <span className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-primary">
        Mod demo
      </span>
      <span className="min-w-0 flex-1 text-muted-foreground">
        Date fictive · se resetează în fiecare noapte · nimic nu ajunge la pacienți reali
      </span>
      <span className="flex flex-wrap items-center gap-1" aria-label="Vedeți aplicația ca">
        <span className="mr-1 text-xs text-muted-foreground">Vedeți ca:</span>
        {DEMO_PERSONAS.map((p) => (
          <button
            key={p.key}
            type="button"
            disabled={pending}
            aria-pressed={p.key === active}
            onClick={() => choose(p.key)}
            className={cn(
              "border px-2 py-1 font-mono text-[11px] uppercase tracking-[0.04em] transition-colors",
              p.key === active
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-background hover:border-primary",
            )}
          >
            {p.label}
          </button>
        ))}
      </span>
    </div>
  );
}
