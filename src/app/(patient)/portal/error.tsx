"use client";

import { NMButton } from "@/components/nm/button";

// Portal error (TASK-078, PRD § UI/UX Patient Portal: "friendly retry") —
// plain patient-facing language, recovery path named.
export default function PortalError({ reset }: { reset: () => void }) {
  return (
    <main className="mx-auto grid w-full max-w-xl gap-4 p-6 text-center">
      <p className="text-sm text-muted-foreground">
        Pagina nu s-a putut încărca. Datele dumneavoastră medicale sunt în
        siguranță. Reîncercați — dacă problema persistă, contactați cabinetul.
      </p>
      <div>
        <NMButton variant="ghost" size="sm" onClick={() => reset()}>
          Încearcă din nou
        </NMButton>
      </div>
    </main>
  );
}
