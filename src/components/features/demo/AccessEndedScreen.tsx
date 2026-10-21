import { BrandLock } from "@/components/brand/brand-lock";
import { nmButtonVariants } from "@/components/nm/button";
import { cn } from "@/lib/utils";

// The page a prospect sees when their demo access no longer works: they
// re-opened an expired or revoked link (/demo/acces → /demo/oprit), or they
// refreshed the demo after it ended (the practice layout sends them to
// /demo/oprit?motiv=ended). Shown on the demo deployment. The wording never
// says whether the e-mail was ever known (acces-demo-prospecti.md rule 2);
// the way forward is always the same: ask us for a new link.

export const ACCESS_ENDED_REASONS = ["expired", "revoked", "ended", "invalid", "unavailable"] as const;
export type AccessEndedReason = (typeof ACCESS_ENDED_REASONS)[number];

const COPY: Record<AccessEndedReason, { title: string; body: string }> = {
  expired: {
    title: "Linkul dumneavoastră a expirat",
    body: "Accesul la cabinetul demo NeuralMed a fost valabil 14 zile, iar perioada s-a încheiat. Dacă doriți să explorați în continuare aplicația, scrieți-ne și vă trimitem un link nou.",
  },
  revoked: {
    title: "Linkul dumneavoastră a fost dezactivat",
    body: "Acest link de acces nu mai este activ. Dacă doriți să reveniți în cabinetul demo, scrieți-ne și vă trimitem un link nou.",
  },
  ended: {
    title: "Accesul la cabinetul demo s-a încheiat",
    body: "Linkul dumneavoastră de acces a expirat sau a fost dezactivat. Pentru a reveni în cabinetul demo, scrieți-ne și vă trimitem un link nou.",
  },
  invalid: {
    title: "Linkul nu este valid",
    body: "Verificați că ați deschis linkul complet, direct din e-mail. Dacă tot nu funcționează, scrieți-ne și vă trimitem un link nou.",
  },
  unavailable: {
    title: "Cabinetul demo nu este disponibil acum",
    body: "Încercați din nou peste câteva minute. Dacă problema continuă, scrieți-ne și vă ajutăm.",
  },
};

export function accessEndedReason(value: string | undefined): AccessEndedReason {
  return (ACCESS_ENDED_REASONS as readonly string[]).includes(value ?? "") ? (value as AccessEndedReason) : "ended";
}

/** contactUrl: the real app's Contact page (another origin on the demo). */
export function AccessEndedScreen({ reason, contactUrl }: { reason: AccessEndedReason; contactUrl: string }) {
  const copy = COPY[reason];
  return (
    <main className="grid min-h-svh place-items-center bg-background p-6">
      <div className="grid w-full max-w-lg gap-8 border border-border-muted bg-card p-8 sm:p-10">
        <BrandLock />
        <div className="grid gap-3">
          <p className="font-mono text-xs uppercase tracking-[0.04em] text-primary">Cabinet demo</p>
          <h1 className="text-2xl font-medium text-balance">{copy.title}</h1>
          <p className="text-sm leading-relaxed text-muted-foreground text-pretty">{copy.body}</p>
        </div>
        <div className="grid gap-3 sm:flex sm:items-center">
          <a href={contactUrl} className={nmButtonVariants({ variant: "primary", size: "md" })}>
            Contactați-ne
          </a>
          <a
            href="mailto:contact@neuralmed.ro?subject=Acces%20cabinet%20demo"
            className={cn(nmButtonVariants({ variant: "link", size: "md" }), "justify-start sm:justify-center")}
          >
            contact@neuralmed.ro
          </a>
        </div>
        <p className="border-t border-border-muted pt-4 text-xs text-muted-foreground">
          Pacienții și datele din cabinetul demo erau fictive; nimic din ce ați încercat nu se păstrează.
        </p>
      </div>
    </main>
  );
}
