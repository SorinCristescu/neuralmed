"use client";

import * as React from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useAuth, useOrganization } from "@clerk/nextjs";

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

const ROLE_OPTIONS = [
  { value: "org:physician", label: "Medic" },
  { value: "org:assistant", label: "Asistent" },
  { value: "org:admin", label: "Administrator" },
] as const;

const ROLE_LABELS: Record<string, string> = {
  "org:owner": "Proprietar",
  "org:physician": "Medic",
  "org:assistant": "Asistent",
  "org:admin": "Administrator",
};

// Cont cabinet: organization data + team administration, custom NM UI
// (no Clerk prebuilt pages). Mutations are permission-gated in the UI and
// enforced server-side by Clerk regardless.
export default function AccountPage() {
  const { has } = useAuth();
  const { isLoaded, organization, memberships, invitations } = useOrganization({
    memberships: { infinite: true },
    invitations: { infinite: true },
  });
  const router = useRouter();

  const canManage = has?.({ permission: "org:sys_memberships:manage" }) ?? false;

  const [name, setName] = React.useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = React.useState("");
  const [inviteRole, setInviteRole] = React.useState<string>("org:physician");
  const [error, setError] = React.useState<string | null>(null);
  const [inviteError, setInviteError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const logoInputRef = React.useRef<HTMLInputElement>(null);

  if (!isLoaded || !organization) {
    return (
      <main className="flex flex-1 items-center justify-center p-8">
        <p className="font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
          Se încarcă…
        </p>
      </main>
    );
  }

  const displayName = name ?? organization.name;

  async function handleRename(e: React.FormEvent) {
    e.preventDefault();
    if (!organization || pending) return;
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      await organization.update({ name: displayName });
      setNotice("Numele cabinetului a fost actualizat.");
      router.refresh();
    } catch (err) {
      setError(readClerkError(err));
    } finally {
      setPending(false);
    }
  }

  async function handleLogo(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !organization || pending) return;
    if (!file.type.startsWith("image/") || file.size > 5 * 1024 * 1024) {
      setError("Sigla trebuie să fie o imagine de max 5 MB.");
      return;
    }
    setPending(true);
    setError(null);
    try {
      await organization.setLogo({ file });
      setNotice("Sigla a fost actualizată.");
      router.refresh();
    } catch (err) {
      setError(readClerkError(err));
    } finally {
      setPending(false);
    }
  }

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!organization || pending) return;
    setPending(true);
    setInviteError(null);
    setNotice(null);
    try {
      await organization.inviteMember({
        emailAddress: inviteEmail,
        role: inviteRole,
      });
      setNotice(`Invitație trimisă la ${inviteEmail}.`);
      setInviteEmail("");
      await invitations?.revalidate?.();
    } catch (err) {
      setInviteError(readClerkError(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="flex flex-1 flex-col gap-6 p-8">
      <header>
        <h1 className="font-sans text-3xl font-bold tracking-tight">
          Cont cabinet
        </h1>
        <p className="font-mono text-sm text-muted-foreground">
          Datele organizației și administrarea echipei.
        </p>
      </header>

      {notice && (
        <p className="border border-border bg-success-soft px-4 py-2 font-mono text-xs uppercase tracking-[0.04em] text-foreground">
          ✓ {notice}
        </p>
      )}

      <div className="grid max-w-4xl gap-6 lg:grid-cols-2">
        <NMCard>
          <NMCardHeader>
            <NMCardTitle>Date cabinet</NMCardTitle>
            <NMCardDescription>Nume și siglă.</NMCardDescription>
          </NMCardHeader>
          <NMCardContent>
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => canManage && logoInputRef.current?.click()}
                disabled={!canManage || pending}
                className="flex size-16 shrink-0 items-center justify-center overflow-hidden border border-border bg-white transition-colors duration-150 ease-out hover:bg-surface-card disabled:cursor-default"
                aria-label="Schimbă sigla"
              >
                {organization.imageUrl ? (
                  <Image
                    src={organization.imageUrl}
                    alt="Sigla cabinetului"
                    width={64}
                    height={64}
                    unoptimized
                    className="size-full object-cover"
                  />
                ) : (
                  <span aria-hidden className="text-2xl text-faint">
                    +
                  </span>
                )}
              </button>
              <NMLabel>
                {canManage ? "Apăsați sigla pentru a o schimba" : "Sigla cabinetului"}
              </NMLabel>
              <input
                ref={logoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/svg+xml,image/webp"
                className="sr-only"
                onChange={handleLogo}
              />
            </div>

            <form onSubmit={handleRename} className="grid gap-3">
              <NMField label="Numele cabinetului" htmlFor="acc-name" error={error}>
                <NMInput
                  id="acc-name"
                  value={displayName}
                  disabled={!canManage}
                  onChange={(e) => setName(e.target.value)}
                />
              </NMField>
              {canManage && (
                <NMButton
                  type="submit"
                  disabled={pending || displayName.trim().length === 0}
                >
                  Salvează
                </NMButton>
              )}
            </form>
          </NMCardContent>
        </NMCard>

        <NMCard>
          <NMCardHeader>
            <NMCardTitle>Echipa</NMCardTitle>
            <NMCardDescription>
              Membrii cabinetului și invitații.
            </NMCardDescription>
          </NMCardHeader>
          <NMCardContent>
            <ul className="grid gap-2">
              {(memberships?.data ?? []).map((m) => (
                <li
                  key={m.id}
                  className="flex items-center justify-between gap-2 border-b border-dashed border-border-muted pb-2"
                >
                  <span className="truncate font-mono text-sm">
                    {m.publicUserData?.firstName || m.publicUserData?.lastName
                      ? `${m.publicUserData?.firstName ?? ""} ${m.publicUserData?.lastName ?? ""}`.trim()
                      : m.publicUserData?.identifier}
                  </span>
                  <span className="shrink-0 bg-surface-card px-2 py-0.5 font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">
                    {ROLE_LABELS[m.role] ?? m.role}
                  </span>
                </li>
              ))}
            </ul>

            {(invitations?.data?.length ?? 0) > 0 && (
              <div className="grid gap-2">
                <NMLabel>Invitații în așteptare</NMLabel>
                {invitations?.data?.map((inv) => (
                  <p
                    key={inv.id}
                    className="font-mono text-xs text-muted-foreground"
                  >
                    {inv.emailAddress} · {ROLE_LABELS[inv.role] ?? inv.role}
                  </p>
                ))}
              </div>
            )}

            {canManage && (
              <form onSubmit={handleInvite} className="grid gap-3 border-t border-border pt-4">
                <NMField
                  label="Invită un coleg"
                  htmlFor="invite-email"
                  error={inviteError}
                >
                  <NMInput
                    id="invite-email"
                    type="email"
                    placeholder="coleg@cabinet.ro"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                  />
                </NMField>
                <div className="grid gap-2">
                  <NMLabel htmlFor="invite-role">Rol</NMLabel>
                  <select
                    id="invite-role"
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value)}
                    className="w-full rounded-none border border-border bg-white px-3 py-3 font-mono text-sm tracking-[0.04em] outline-none focus-visible:border-primary"
                  >
                    {ROLE_OPTIONS.map((r) => (
                      <option key={r.value} value={r.value}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>
                <NMButton type="submit" disabled={pending || !inviteEmail}>
                  Trimite invitația
                </NMButton>
              </form>
            )}
          </NMCardContent>
        </NMCard>
      </div>
    </main>
  );
}
