"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useOrganizationList } from "@clerk/nextjs";

import { NMButton } from "@/components/nm/button";
import {
  NMCard,
  NMCardContent,
  NMCardDescription,
  NMCardFooter,
  NMCardHeader,
  NMCardTitle,
} from "@/components/nm/card";
import { NMDivider } from "@/components/nm/google-button";
import { NMField, NMInput } from "@/components/nm/input";

// Custom NeuralMed-styled organization onboarding (replaces Clerk's prebuilt
// <OrganizationList>). Invited doctors pick an existing clinic; a new owner
// creates one — the creator becomes the owner-physician.
export function OrgOnboarding() {
  const { isLoaded, createOrganization, setActive, userMemberships } =
    useOrganizationList({ userMemberships: { infinite: true } });
  const router = useRouter();

  const [name, setName] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  const memberships = userMemberships?.data ?? [];

  function readError(err: unknown) {
    const clerkErr = err as { errors?: { longMessage?: string; message?: string }[] };
    return (
      clerkErr?.errors?.[0]?.longMessage ??
      clerkErr?.errors?.[0]?.message ??
      "A apărut o eroare. Încercați din nou."
    );
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!isLoaded || pending) return;
    setPending(true);
    setError(null);
    try {
      const organization = await createOrganization({ name });
      await setActive({ organization });
      // The (practice) dashboard is a server component gated on orgId —
      // refresh so it re-renders now that a practice is active.
      router.refresh();
    } catch (err) {
      setError(readError(err));
      setPending(false);
    }
  }

  async function handleSelect(organizationId: string) {
    if (!isLoaded || pending) return;
    setPending(true);
    setError(null);
    try {
      await setActive({ organization: organizationId });
      router.refresh();
    } catch (err) {
      setError(readError(err));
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
        <form onSubmit={handleCreate}>
          <NMCardContent>
            {memberships.length > 0 && (
              <>
                <div className="grid gap-2">
                  {memberships.map((m) => (
                    <NMButton
                      key={m.organization.id}
                      type="button"
                      variant="ghost"
                      className="justify-between"
                      disabled={pending}
                      onClick={() => handleSelect(m.organization.id)}
                    >
                      <span className="truncate">{m.organization.name}</span>
                      <span aria-hidden>→</span>
                    </NMButton>
                  ))}
                </div>
                <NMDivider label="sau creați" />
              </>
            )}
            <NMField label="Numele cabinetului" htmlFor="org-name" error={error}>
              <NMInput
                id="org-name"
                type="text"
                placeholder="ex. Cabinet Dr. Popescu"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </NMField>
          </NMCardContent>
          <NMCardFooter>
            <NMButton
              type="submit"
              size="bar"
              disabled={!isLoaded || pending || name.trim().length === 0}
            >
              {pending ? "Se creează…" : "Creează cabinetul"}
            </NMButton>
          </NMCardFooter>
        </form>
      </NMCard>
    </main>
  );
}
