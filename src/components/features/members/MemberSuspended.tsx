"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useClerk, useOrganization, useOrganizationList } from "@clerk/nextjs";

import { NMButton } from "@/components/nm/button";
import { switchDemoPersona } from "@/features/demo/server/actions";
import { notify } from "@/lib/toast";

// Full-screen state for a suspended member (#178). The cabinet is closed to
// them until an administrator reactivates them in Organizație › Membri; their
// other cabinets stay open. In the demo, the visitor goes back to the titular
// persona, who can never be suspended.
export function MemberSuspended({ demo }: { demo: boolean }) {
  const router = useRouter();
  const { signOut } = useClerk();
  const { organization } = useOrganization();
  const { isLoaded, setActive, userMemberships } = useOrganizationList({ userMemberships: { infinite: true } });
  const [busy, startTransition] = React.useTransition();

  const others = demo
    ? []
    : (userMemberships.data ?? []).filter((m) => m.organization.id !== organization?.id);

  function open(orgId: string) {
    startTransition(async () => {
      if (!setActive) return;
      await setActive({ organization: orgId });
      router.refresh();
    });
  }

  function backToOwner() {
    startTransition(async () => {
      const r = await switchDemoPersona("owner");
      if (!r.ok) notify.error(r.error);
      else router.refresh();
    });
  }

  return (
    <main className="grid min-h-svh place-items-center bg-background p-6">
      <div className="grid max-w-md gap-4 text-center">
        <p className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">
          {demo ? "Mod demo" : (organization?.name ?? "Cabinet")}
        </p>
        <h1 className="text-xl font-medium">Accesul la acest cabinet este suspendat</h1>
        <p className="text-sm text-muted-foreground">
          {demo
            ? "Ați suspendat acest rol din Organizație › Membri. Reveniți la titularul cabinetului ca să îl reactivați."
            : "Un administrator al cabinetului v-a suspendat accesul. Programările și fișele rămân neschimbate. Pentru reactivare, contactați administratorul cabinetului."}
        </p>
        <div className="flex flex-wrap justify-center gap-2 pt-2">
          {demo ? (
            <NMButton disabled={busy} onClick={backToOwner}>
              Reveniți la titular
            </NMButton>
          ) : (
            <>
              {isLoaded &&
                others.map((m) => (
                  <NMButton key={m.organization.id} variant="ghost" disabled={busy} onClick={() => open(m.organization.id)}>
                    Deschideți {m.organization.name}
                  </NMButton>
                ))}
              <NMButton variant="ghost" disabled={busy} onClick={() => void signOut({ redirectUrl: "/" })}>
                Ieșiți din cont
              </NMButton>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
