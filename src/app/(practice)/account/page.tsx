"use client";

import * as React from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useAuth, useOrganization, useUser } from "@clerk/nextjs";

import { readClerkError } from "@/components/features/org/create-cabinet-form";
import { NMButton } from "@/components/nm/button";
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

function Block({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="grid max-w-2xl gap-4 border-t border-border pt-6">
      <div>
        <h2 className="font-sans text-xl font-semibold tracking-tight">
          {title}
        </h2>
        {description && (
          <p className="font-mono text-sm text-muted-foreground">
            {description}
          </p>
        )}
      </div>
      {children}
    </section>
  );
}

// Organizație: cabinet data + team administration as flat content blocks.
// Mutations gated by org:sys_memberships:manage in the UI, enforced by
// Clerk server-side regardless.
export default function OrganizationPage() {
  const { has } = useAuth();
  const { user } = useUser();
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
  const [memberError, setMemberError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const [removingId, setRemovingId] = React.useState<string | null>(null);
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
      setNotice("Numele organizației a fost actualizat.");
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

  async function handleRemove(membershipId: string) {
    const membership = memberships?.data?.find((m) => m.id === membershipId);
    if (!membership || pending) return;
    setPending(true);
    setMemberError(null);
    setNotice(null);
    try {
      await membership.destroy();
      setNotice("Membrul a fost eliminat din organizație.");
      setRemovingId(null);
      await memberships?.revalidate?.();
    } catch (err) {
      setMemberError(readClerkError(err));
      setRemovingId(null);
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <header className="sticky top-0 z-10 border-b border-border bg-background px-8 py-6">
        <h1 className="max-w-2xl font-sans text-3xl font-bold tracking-tight">
          Datele organizației și administrarea echipei
        </h1>
      </header>

      <div className="flex flex-col gap-6 p-8 pt-6 [&>section:first-of-type]:border-t-0 [&>section:first-of-type]:pt-0">
      {notice && (
        <p className="max-w-2xl border border-border bg-success-soft px-4 py-2 font-mono text-xs uppercase tracking-[0.04em] text-foreground">
          ✓ {notice}
        </p>
      )}

      <Block title="Date organizație" description="Nume și siglă.">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => canManage && logoInputRef.current?.click()}
            disabled={!canManage || pending}
            className="flex size-16 shrink-0 items-center justify-center overflow-hidden border border-border bg-card transition-colors duration-150 ease-out hover:bg-surface-card disabled:cursor-default"
            aria-label="Schimbă sigla"
          >
            {organization.imageUrl ? (
              <Image
                src={organization.imageUrl}
                alt="Sigla organizației"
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
            {canManage ? "Apăsați sigla pentru a o schimba" : "Sigla organizației"}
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
          <NMField label="Numele organizației" htmlFor="acc-name" error={error}>
            <NMInput
              id="acc-name"
              value={displayName}
              disabled={!canManage}
              onChange={(e) => setName(e.target.value)}
            />
          </NMField>
          {canManage && (
            <div>
              <NMButton
                type="submit"
                disabled={pending || displayName.trim().length === 0}
              >
                Salvează
              </NMButton>
            </div>
          )}
        </form>
      </Block>

      <Block title="Membri" description="Echipa organizației.">
        {memberError && (
          <p className="font-mono text-xs uppercase tracking-[0.04em] text-destructive">
            {memberError}
          </p>
        )}
        <ul className="grid gap-2">
          {(memberships?.data ?? []).map((m) => {
            const isSelf = m.publicUserData?.userId === user?.id;
            const memberName =
              m.publicUserData?.firstName || m.publicUserData?.lastName
                ? `${m.publicUserData?.firstName ?? ""} ${m.publicUserData?.lastName ?? ""}`.trim()
                : m.publicUserData?.identifier;
            return (
              <li
                key={m.id}
                className="flex items-center justify-between gap-3 border-b border-dashed border-border-muted pb-2"
              >
                <span className="min-w-0 truncate font-mono text-sm">
                  {memberName}
                  {isSelf && (
                    <span className="text-muted-foreground"> (eu)</span>
                  )}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="bg-surface-card px-2 py-0.5 font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">
                    {ROLE_LABELS[m.role] ?? m.role}
                  </span>
                  {canManage && !isSelf && (
                    removingId === m.id ? (
                      <>
                        <NMButton
                          size="sm"
                          variant="danger"
                          disabled={pending}
                          onClick={() => handleRemove(m.id)}
                        >
                          Confirmă
                        </NMButton>
                        <NMButton
                          size="sm"
                          variant="ghost"
                          disabled={pending}
                          onClick={() => setRemovingId(null)}
                        >
                          Anulează
                        </NMButton>
                      </>
                    ) : (
                      <NMButton
                        size="sm"
                        variant="ghost"
                        disabled={pending}
                        onClick={() => setRemovingId(m.id)}
                      >
                        Elimină
                      </NMButton>
                    )
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      </Block>

      {(invitations?.data?.length ?? 0) > 0 && (
        <Block title="Invitații în așteptare">
          <ul className="grid gap-1">
            {invitations?.data?.map((inv) => (
              <li key={inv.id} className="font-mono text-xs text-muted-foreground">
                {inv.emailAddress} · {ROLE_LABELS[inv.role] ?? inv.role}
              </li>
            ))}
          </ul>
        </Block>
      )}

      {canManage && (
        <Block title="Invită un coleg" description="Primește un email cu invitația.">
          <form onSubmit={handleInvite} className="grid gap-3">
            <NMField label="Email" htmlFor="invite-email" error={inviteError}>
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
                className="w-full rounded-none border border-border bg-card px-3 py-3 font-mono text-sm tracking-[0.04em] outline-none focus-visible:border-primary"
              >
                {ROLE_OPTIONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <NMButton type="submit" disabled={pending || !inviteEmail}>
                Trimite invitația
              </NMButton>
            </div>
          </form>
        </Block>
      )}
      </div>
    </main>
  );
}
