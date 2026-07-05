"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useOrganizationList } from "@clerk/nextjs";

import {
  CreateCabinetForm,
  readClerkError,
} from "@/components/features/org/create-cabinet-form";
import { NMButton } from "@/components/nm/button";
import {
  NMCard,
  NMCardContent,
  NMCardDescription,
  NMCardHeader,
  NMCardTitle,
} from "@/components/nm/card";
import { NMDivider } from "@/components/nm/google-button";

// First-run organization onboarding (no active practice yet). Invited
// doctors pick an existing clinic; a new owner creates one.
export function OrgOnboarding() {
  const { isLoaded, setActive, userMemberships } = useOrganizationList({
    userMemberships: { infinite: true },
  });
  const router = useRouter();

  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  const memberships = userMemberships?.data ?? [];

  async function handleSelect(organizationId: string) {
    if (!isLoaded || pending) return;
    setPending(true);
    setError(null);
    try {
      await setActive({ organization: organizationId });
      router.refresh();
    } catch (err) {
      setError(readClerkError(err));
      setPending(false);
    }
  }

  return (
    <main className="flex flex-1 flex-col items-center justify-center bg-background p-8">
      <NMCard className="w-full max-w-sm">
        <NMCardHeader className="text-center">
          <NMCardTitle className="text-3xl">Cabinetul dumneavoastră</NMCardTitle>
          <NMCardDescription>
            {memberships.length > 0
              ? "Alegeți un cabinet sau creați unul nou."
              : "Creați cabinetul pentru a începe."}
          </NMCardDescription>
        </NMCardHeader>
        <NMCardContent>
          {memberships.length > 0 && (
            <>
              <div className="grid gap-2">
                {memberships.map((m) => (
                  <NMButton
                    key={m.organization.id}
                    type="button"
                    variant="primary"
                    className="justify-between"
                    disabled={pending}
                    onClick={() => handleSelect(m.organization.id)}
                  >
                    <span className="truncate">{m.organization.name}</span>
                    <span aria-hidden>→</span>
                  </NMButton>
                ))}
              </div>
              {error && (
                <p className="font-mono text-xs uppercase tracking-[0.04em] text-destructive">
                  {error}
                </p>
              )}
              <NMDivider label="sau creați" />
            </>
          )}
          <CreateCabinetForm />
        </NMCardContent>
      </NMCard>
    </main>
  );
}
