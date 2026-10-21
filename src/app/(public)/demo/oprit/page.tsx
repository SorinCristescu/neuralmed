import Link from "next/link";

import { BrandLock } from "@/components/brand/brand-lock";

export const metadata = { title: "Acces demo" };

// Real app: where a demo access link lands when it no longer works. The
// wording does not say whether the e-mail was ever known
// (acces-demo-prospecti.md rule 2).
const COPY: Record<string, { title: string; body: string }> = {
  expired: {
    title: "Accesul demo a expirat",
    body: "Linkul era valabil 14 zile. Dacă doriți să mai încercați aplicația, trimiteți o cerere nouă și revenim cu un link.",
  },
  revoked: {
    title: "Accesul demo a fost oprit",
    body: "Linkul nu mai este activ. Dacă credeți că e o greșeală, scrieți-ne și îl verificăm.",
  },
  unavailable: {
    title: "Cabinetul demo nu este disponibil acum",
    body: "Încercați din nou peste câteva minute. Dacă problema continuă, scrieți-ne.",
  },
  invalid: {
    title: "Linkul nu este valid",
    body: "Verificați că ați deschis linkul complet din e-mail. Dacă nu merge, cereți unul nou.",
  },
  ended: {
    title: "Sesiunea demo s-a încheiat",
    body: "Accesul la cabinetul demo nu mai este activ. Pentru un acces nou, trimiteți o cerere.",
  },
};

export default async function DemoAccessStopped({
  searchParams,
}: {
  searchParams: Promise<{ motiv?: string }>;
}) {
  const { motiv } = await searchParams;
  const copy = COPY[motiv ?? ""] ?? COPY.invalid;
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-xl flex-col justify-center gap-6 p-6">
      <BrandLock />
      <div className="grid gap-2">
        <h1 className="font-mono text-sm font-medium uppercase tracking-[0.04em]">{copy.title}</h1>
        <p className="text-sm text-muted-foreground">{copy.body}</p>
      </div>
      <p className="font-mono text-xs text-muted-foreground">
        <Link href="/contact#demo" className="text-foreground underline underline-offset-4">
          Cere acces demo
        </Link>{" "}
        · <a href="mailto:contact@neuralmed.ro" className="underline underline-offset-4">contact@neuralmed.ro</a>
      </p>
    </main>
  );
}
