import Link from "next/link";
import { Hint } from "@/components/ui/hint";

// Organizație › Recepție: online booking and the prices the Recepția AI may
// say used to be set here. Since 7.7 they live on each visit type, in
// Organizație › Prețuri; this card says where.

export function VisitTypesPointerCard() {
  return (
    <section className="grid gap-2 border border-border-muted bg-card p-6" data-doc="sectiune-programare-online">
      <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
        Programare online și prețuri
      </h2>
      <p className="text-sm text-muted-foreground">
        Ce tipuri de vizită se pot programa online din portal și dacă Recepția AI poate comunica prețurile se aleg în{" "}
        <Hint text="Deschide tab-ul Prețuri">
          <Link href="/account?tab=preturi" className="text-foreground underline underline-offset-4 hover:text-primary">
            Organizație › Prețuri
          </Link>
        </Hint>
        .
      </p>
    </section>
  );
}
