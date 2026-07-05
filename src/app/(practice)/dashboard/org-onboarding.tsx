"use client";

import * as React from "react";
import Image from "next/image";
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
import { NMField, NMInput, NMLabel } from "@/components/nm/input";

const MAX_LOGO_BYTES = 5 * 1024 * 1024; // 5 MB

// Custom NeuralMed-styled organization onboarding (replaces Clerk's prebuilt
// <OrganizationList>). Invited doctors pick an existing clinic; a new owner
// names the clinic, optionally uploads a logo, and becomes owner-physician.
export function OrgOnboarding() {
  const { isLoaded, createOrganization, setActive, userMemberships } =
    useOrganizationList({ userMemberships: { infinite: true } });
  const router = useRouter();

  const [name, setName] = React.useState("");
  const [logoFile, setLogoFile] = React.useState<File | null>(null);
  const [logoPreview, setLogoPreview] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const memberships = userMemberships?.data ?? [];

  // Revoke the object URL when the preview changes or the component unmounts.
  React.useEffect(() => {
    return () => {
      if (logoPreview) URL.revokeObjectURL(logoPreview);
    };
  }, [logoPreview]);

  function readError(err: unknown) {
    const clerkErr = err as {
      errors?: { longMessage?: string; message?: string }[];
    };
    return (
      clerkErr?.errors?.[0]?.longMessage ??
      clerkErr?.errors?.[0]?.message ??
      "A apărut o eroare. Încercați din nou."
    );
  }

  function handleLogoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Sigla trebuie să fie o imagine.");
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      setError("Sigla depășește 5 MB.");
      return;
    }
    setError(null);
    if (logoPreview) URL.revokeObjectURL(logoPreview);
    setLogoFile(file);
    setLogoPreview(URL.createObjectURL(file));
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!isLoaded || pending) return;
    setPending(true);
    setError(null);
    try {
      const organization = await createOrganization({ name });
      if (logoFile) {
        await organization.setLogo({ file: logoFile });
      }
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
                <NMDivider label="sau creați" />
              </>
            )}

            <div className="grid gap-2">
              <NMLabel>Sigla cabinetului (opțional)</NMLabel>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={pending}
                  className="flex size-16 shrink-0 items-center justify-center overflow-hidden border border-border bg-white text-2xl text-faint transition-colors duration-150 ease-out hover:bg-surface-card disabled:cursor-default"
                  aria-label="Încărcați sigla"
                >
                  {logoPreview ? (
                    <Image
                      src={logoPreview}
                      alt="Previzualizare siglă"
                      width={64}
                      height={64}
                      unoptimized
                      className="size-full object-cover"
                    />
                  ) : (
                    <span aria-hidden>+</span>
                  )}
                </button>
                <div className="grid gap-1">
                  <NMButton
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={pending}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {logoPreview ? "Schimbă sigla" : "Încarcă sigla"}
                  </NMButton>
                  <span className="font-mono text-xs uppercase tracking-[0.04em] text-faint">
                    PNG / JPG · max 5MB
                  </span>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/svg+xml,image/webp"
                  className="sr-only"
                  onChange={handleLogoChange}
                />
              </div>
            </div>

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
