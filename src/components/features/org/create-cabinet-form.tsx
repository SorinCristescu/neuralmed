"use client";

import * as React from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useOrganizationList } from "@clerk/nextjs";

import { NMButton } from "@/components/nm/button";
import { NMField, NMInput, NMLabel } from "@/components/nm/input";
import { notify } from "@/lib/toast";

const MAX_LOGO_BYTES = 5 * 1024 * 1024; // 5 MB

export function readClerkError(err: unknown) {
  const clerkErr = err as {
    errors?: { longMessage?: string; message?: string }[];
  };
  return (
    clerkErr?.errors?.[0]?.longMessage ??
    clerkErr?.errors?.[0]?.message ??
    "A apărut o eroare. Încercați din nou."
  );
}

// Create-cabinet form (name + optional logo). Used by the first-run
// onboarding and by /organizations/new. The creator becomes the
// owner-physician (Clerk creator role org:owner).
export function CreateCabinetForm({ afterCreateUrl = "/onboarding" }: { afterCreateUrl?: string }) {
  const { isLoaded, createOrganization, setActive } = useOrganizationList();
  const router = useRouter();

  const [name, setName] = React.useState("");
  const [logoFile, setLogoFile] = React.useState<File | null>(null);
  const [logoPreview, setLogoPreview] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    return () => {
      if (logoPreview) URL.revokeObjectURL(logoPreview);
    };
  }, [logoPreview]);

  function handleLogoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      notify.error("Sigla trebuie să fie o imagine.");
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      notify.error("Sigla depășește 5 MB.");
      return;
    }
    if (logoPreview) URL.revokeObjectURL(logoPreview);
    setLogoFile(file);
    setLogoPreview(URL.createObjectURL(file));
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!isLoaded || pending) return;
    setPending(true);
    try {
      const organization = await createOrganization({ name });
      if (logoFile) {
        await organization.setLogo({ file: logoFile });
      }
      await setActive({ organization });
      notify.success("Cabinetul a fost creat.");
      router.push(afterCreateUrl);
      router.refresh();
    } catch (err) {
      notify.error(readClerkError(err));
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleCreate} className="grid gap-4">
      <div className="grid gap-2">
        <NMLabel>Sigla cabinetului (opțional)</NMLabel>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={pending}
            className="flex size-16 shrink-0 items-center justify-center overflow-hidden border border-border bg-card text-2xl text-faint transition-colors duration-150 ease-out hover:bg-surface-card disabled:cursor-default"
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
          <span className="font-mono text-xs uppercase tracking-[0.04em] text-faint">
            Apăsați pentru a încărca
            <br />
            PNG / JPG · max 5MB
          </span>
          <input
            ref={fileInputRef}
            type="file"
            aria-label="Încarcă sigla cabinetului"
            accept="image/png,image/jpeg,image/svg+xml,image/webp"
            className="sr-only"
            onChange={handleLogoChange}
          />
        </div>
      </div>

      <NMField label="Numele cabinetului" htmlFor="org-name">
        <NMInput
          id="org-name"
          type="text"
          placeholder="ex. Cabinet Dr. Popescu"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </NMField>

      <NMButton
        type="submit"
        size="bar"
        disabled={!isLoaded || pending || name.trim().length === 0}
        hint="Cabinetul se creează și treceți în el; sunteți titularul lui"
        disabledHint={pending || !isLoaded ? "Se creează…" : "Scrieți întâi numele cabinetului"}
      >
        {pending ? "Se creează…" : "Creează cabinetul"}
      </NMButton>
    </form>
  );
}
