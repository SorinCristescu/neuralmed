// Full-screen states of the demo deployment (docs/plans/cabinet-demo.md).

export function DemoPreparing() {
  return (
    <main className="grid min-h-svh place-items-center bg-background p-6">
      {/* Re-check every 3 s while the blueprint is being seeded. */}
      <meta httpEquiv="refresh" content="3" />
      <div className="grid max-w-md gap-3 text-center">
        <p className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">Mod demo</p>
        <h1 className="text-xl font-medium">Pregătim cabinetul demo…</h1>
        <p className="text-sm text-muted-foreground">
          Adăugăm 20 de pacienți fictivi, istoricul lor și programările pentru următoarele 10 zile. Durează
          câteva secunde.
        </p>
      </div>
    </main>
  );
}

export function DemoNoAccess() {
  return (
    <main className="grid min-h-svh place-items-center bg-background p-6">
      <div className="grid max-w-md gap-3 text-center">
        <p className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">Mod demo</p>
        <h1 className="text-xl font-medium">Nu aveți încă un cabinet demo</h1>
        <p className="text-sm text-muted-foreground">
          Cabinetul demo se deschide din aplicația NeuralMed, cu butonul „Deschide cabinetul demo”, după ce
          alegeți cabinetul dumneavoastră. Dacă ați primit o invitație demo, folosiți linkul din e-mail.
        </p>
      </div>
    </main>
  );
}
