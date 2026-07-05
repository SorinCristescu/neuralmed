"use client";

import * as React from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useClerk, useUser } from "@clerk/nextjs";

import { readClerkError } from "@/components/features/org/create-cabinet-form";
import { NMButton } from "@/components/nm/button";
import {
  NMCard,
  NMCardContent,
  NMCardDescription,
  NMCardHeader,
  NMCardTitle,
} from "@/components/nm/card";
import { NMField, NMInput, NMLabel } from "@/components/nm/input";

// Profil personal — custom NM UI, no Clerk prebuilt profile sheet.
export default function ProfilePage() {
  const { isLoaded, user } = useUser();
  const { signOut } = useClerk();
  const router = useRouter();

  const [firstName, setFirstName] = React.useState<string | null>(null);
  const [lastName, setLastName] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const avatarInputRef = React.useRef<HTMLInputElement>(null);

  if (!isLoaded || !user) {
    return (
      <main className="flex flex-1 items-center justify-center p-8">
        <p className="font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
          Se încarcă…
        </p>
      </main>
    );
  }

  const first = firstName ?? user.firstName ?? "";
  const last = lastName ?? user.lastName ?? "";

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!user || pending) return;
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      await user.update({ firstName: first, lastName: last });
      setNotice("Profilul a fost actualizat.");
      router.refresh();
    } catch (err) {
      setError(readClerkError(err));
    } finally {
      setPending(false);
    }
  }

  async function handleAvatar(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !user || pending) return;
    if (!file.type.startsWith("image/") || file.size > 5 * 1024 * 1024) {
      setError("Fotografia trebuie să fie o imagine de max 5 MB.");
      return;
    }
    setPending(true);
    setError(null);
    try {
      await user.setProfileImage({ file });
      setNotice("Fotografia a fost actualizată.");
      router.refresh();
    } catch (err) {
      setError(readClerkError(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="flex flex-1 flex-col gap-6 p-8">
      <header>
        <h1 className="font-sans text-3xl font-bold tracking-tight">Profil</h1>
        <p className="font-mono text-sm text-muted-foreground">
          Datele contului personal.
        </p>
      </header>

      {notice && (
        <p className="max-w-xl border border-border bg-success-soft px-4 py-2 font-mono text-xs uppercase tracking-[0.04em] text-foreground">
          ✓ {notice}
        </p>
      )}

      <NMCard className="max-w-xl">
        <NMCardHeader>
          <NMCardTitle>Date personale</NMCardTitle>
          <NMCardDescription>{user.primaryEmailAddress?.emailAddress}</NMCardDescription>
        </NMCardHeader>
        <NMCardContent>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => avatarInputRef.current?.click()}
              disabled={pending}
              className="flex size-16 shrink-0 items-center justify-center overflow-hidden border border-border bg-white transition-colors duration-150 ease-out hover:bg-surface-card disabled:cursor-default"
              aria-label="Schimbă fotografia"
            >
              <Image
                src={user.imageUrl}
                alt="Fotografie de profil"
                width={64}
                height={64}
                unoptimized
                className="size-full object-cover"
              />
            </button>
            <NMLabel>Apăsați fotografia pentru a o schimba</NMLabel>
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              onChange={handleAvatar}
            />
          </div>

          <form onSubmit={handleSave} className="grid gap-3">
            <NMField label="Prenume" htmlFor="first-name">
              <NMInput
                id="first-name"
                value={first}
                onChange={(e) => setFirstName(e.target.value)}
              />
            </NMField>
            <NMField label="Nume" htmlFor="last-name" error={error}>
              <NMInput
                id="last-name"
                value={last}
                onChange={(e) => setLastName(e.target.value)}
              />
            </NMField>
            <NMButton type="submit" disabled={pending}>
              Salvează
            </NMButton>
          </form>

          <div className="border-t border-border pt-4">
            <NMButton
              type="button"
              variant="ghost"
              disabled={pending}
              onClick={() => signOut({ redirectUrl: "/" })}
            >
              Deconectare
            </NMButton>
          </div>
        </NMCardContent>
      </NMCard>
    </main>
  );
}
