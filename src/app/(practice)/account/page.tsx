"use client";

import * as React from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useAuth, useOrganization, useUser } from "@clerk/nextjs";
import { Plus, Trash2 } from "lucide-react";

import { useReportBreadcrumbTab } from "@/components/features/nav/breadcrumb-tabs";
import { readClerkError } from "@/components/features/org/create-cabinet-form";
import { NMButton } from "@/components/nm/button";
import {
  NMDialog,
  NMDialogContent,
  NMDialogDescription,
  NMDialogHeader,
  NMDialogTitle,
  NMDialogTrigger,
} from "@/components/nm/dialog";
import { NMField, NMInput, NMLabel } from "@/components/nm/input";
import {
  NMSelect,
  NMSelectContent,
  NMSelectItem,
  NMSelectTrigger,
  NMSelectValue,
} from "@/components/nm/select";
import {
  NMTabs,
  NMTabsContent,
  NMTabsList,
  NMTabsTrigger,
} from "@/components/nm/tabs";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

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

const TAB_LABELS: Record<string, string> = {
  "date-organizatie": "Date organizație",
  membri: "Membri",
};

// A membership carries a single Clerk role, but the owner is a composite
// (physician + admin); expand it so every effective role shows as its own
// badge.
const ROLE_BADGES: Record<string, string[]> = {
  "org:owner": ["Medic", "Administrator"],
  "org:physician": ["Medic"],
  "org:assistant": ["Asistent"],
  "org:admin": ["Administrator"],
};

function RoleBadges({ role }: { role: string }) {
  const labels = ROLE_BADGES[role] ?? [ROLE_LABELS[role] ?? role];
  return (
    <span className="flex flex-wrap gap-1">
      {labels.map((label) => (
        <span
          key={label}
          className="inline-block border border-border-muted bg-surface-card px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground"
        >
          {label}
        </span>
      ))}
    </span>
  );
}

function StatusBadge({ status }: { status: "active" | "pending" }) {
  const pending = status === "pending";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.04em] text-foreground",
        pending ? "bg-warning-soft" : "bg-success-soft",
      )}
    >
      <span
        aria-hidden
        className={cn("size-1.5", pending ? "bg-warning" : "bg-success")}
      />
      {pending ? "În așteptare" : "Activ"}
    </span>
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

  const canManage =
    has?.({ permission: "org:sys_memberships:manage" }) ?? false;

  const [tab, setTab] = React.useState("date-organizatie");
  const [name, setName] = React.useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = React.useState("");
  const [inviteRole, setInviteRole] = React.useState<string>("org:physician");
  const [pending, setPending] = React.useState(false);
  const [removeTarget, setRemoveTarget] = React.useState<{
    kind: "member" | "invitation";
    id: string;
    name: string;
  } | null>(null);
  const [inviteOpen, setInviteOpen] = React.useState(false);
  const logoInputRef = React.useRef<HTMLInputElement>(null);

  useReportBreadcrumbTab(TAB_LABELS[tab] ?? null);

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
    try {
      await organization.update({ name: displayName });
      notify.success("Numele organizației a fost actualizat.");
      router.refresh();
    } catch (err) {
      notify.error(readClerkError(err));
    } finally {
      setPending(false);
    }
  }

  async function handleLogo(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !organization || pending) return;
    if (!file.type.startsWith("image/") || file.size > 5 * 1024 * 1024) {
      notify.error("Sigla trebuie să fie o imagine de max 5 MB.");
      return;
    }
    setPending(true);
    try {
      await organization.setLogo({ file });
      notify.success("Sigla a fost actualizată.");
      router.refresh();
    } catch (err) {
      notify.error(readClerkError(err));
    } finally {
      setPending(false);
    }
  }

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!organization || pending) return;
    setPending(true);
    try {
      await organization.inviteMember({
        emailAddress: inviteEmail,
        role: inviteRole,
      });
      notify.success(`Invitație trimisă la ${inviteEmail}.`);
      setInviteEmail("");
      setInviteOpen(false);
      await invitations?.revalidate?.();
    } catch (err) {
      notify.error(readClerkError(err));
    } finally {
      setPending(false);
    }
  }

  async function handleRemove(membershipId: string) {
    const membership = memberships?.data?.find((m) => m.id === membershipId);
    if (!membership || pending) return;
    setPending(true);
    try {
      await membership.destroy();
      notify.warning("Accesul a fost eliminat din organizație.");
      setRemoveTarget(null);
      await memberships?.revalidate?.();
    } catch (err) {
      notify.error(readClerkError(err));
    } finally {
      setPending(false);
    }
  }

  async function handleRevoke(invitationId: string) {
    const invitation = invitations?.data?.find((i) => i.id === invitationId);
    if (!invitation || pending) return;
    setPending(true);
    try {
      await invitation.revoke();
      notify.warning("Invitația a fost anulată.");
      setRemoveTarget(null);
      await invitations?.revalidate?.();
    } catch (err) {
      notify.error(readClerkError(err));
    } finally {
      setPending(false);
    }
  }

  async function handleConfirmRemove() {
    if (!removeTarget) return;
    if (removeTarget.kind === "member") {
      await handleRemove(removeTarget.id);
    } else {
      await handleRevoke(removeTarget.id);
    }
  }

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <NMTabs
        value={tab}
        onValueChange={setTab}
        className="flex flex-1 flex-col"
      >
        <div className="sticky top-0 z-10 bg-background px-8 pt-6">
          <NMTabsList>
            <NMTabsTrigger value="date-organizatie">
              Date organizație
            </NMTabsTrigger>
            <NMTabsTrigger value="membri">Membri</NMTabsTrigger>
          </NMTabsList>
        </div>

        <NMTabsContent
          value="date-organizatie"
          className="flex flex-col gap-6 p-8 pt-6 [&>section:first-of-type]:border-t-0 [&>section:first-of-type]:pt-0"
        >
          <section className="grid max-w-2xl gap-4 border-t border-border-muted pt-6">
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
                {canManage
                  ? "Click pe sigla pentru a o schimba"
                  : "Sigla organizației"}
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
              <NMField label="Numele organizației" htmlFor="acc-name">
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
          </section>
        </NMTabsContent>

        <NMTabsContent
          value="membri"
          className="flex flex-col gap-6 p-8 pt-6 [&>section:first-of-type]:border-t-0 [&>section:first-of-type]:pt-0"
        >
          <section className="grid max-w-2xl gap-4">
            <div className="flex items-center justify-between gap-4">
              <h2 className="font-sans text-xl font-semibold tracking-tight">
                Echipa organizației
              </h2>
              {canManage && (
                <NMDialog open={inviteOpen} onOpenChange={setInviteOpen}>
                  <NMDialogTrigger asChild>
                    <NMButton size="sm">
                      <Plus aria-hidden />
                      Adaugă membru
                    </NMButton>
                  </NMDialogTrigger>
                  <NMDialogContent>
                    <NMDialogHeader>
                      <NMDialogTitle>Invită un coleg</NMDialogTitle>
                      <NMDialogDescription>
                        Primește un email cu invitația.
                      </NMDialogDescription>
                    </NMDialogHeader>
                    <form onSubmit={handleInvite} className="grid gap-3">
                      <NMField label="Email" htmlFor="invite-email">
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
                        <NMSelect
                          value={inviteRole}
                          onValueChange={setInviteRole}
                        >
                          <NMSelectTrigger id="invite-role" aria-label="Rol">
                            <NMSelectValue />
                          </NMSelectTrigger>
                          <NMSelectContent>
                            {ROLE_OPTIONS.map((r) => (
                              <NMSelectItem key={r.value} value={r.value}>
                                {r.label}
                              </NMSelectItem>
                            ))}
                          </NMSelectContent>
                        </NMSelect>
                      </div>
                      <NMButton
                        type="submit"
                        size="bar"
                        disabled={pending || !inviteEmail}
                      >
                        Trimite invitația
                      </NMButton>
                    </form>
                  </NMDialogContent>
                </NMDialog>
              )}
            </div>

            {/* Wide content pans inside its own container — the page itself
                never scrolls horizontally. */}
            <div className="w-full min-w-0 overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr className="border-b border-border-muted text-left">
                  <th className="pb-2 font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
                    Membru
                  </th>
                  <th className="pb-2 font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
                    Roluri
                  </th>
                  <th className="pb-2 font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
                    Status
                  </th>
                  {canManage && (
                    <th className="pb-2">
                      <span className="sr-only">Acțiuni</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {(memberships?.data ?? []).map((m) => {
                  const isSelf = m.publicUserData?.userId === user?.id;
                  const memberName =
                    m.publicUserData?.firstName || m.publicUserData?.lastName
                      ? `${m.publicUserData?.firstName ?? ""} ${m.publicUserData?.lastName ?? ""}`.trim()
                      : (m.publicUserData?.identifier ?? "Membru");
                  return (
                    <tr
                      key={m.id}
                      className="border-b border-dashed border-border-muted"
                    >
                      <td className="py-2.5 pr-3 font-mono text-sm">
                        <span className="min-w-0 truncate">{memberName}</span>
                        {isSelf && (
                          <span className="text-muted-foreground"> (eu)</span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3">
                        <RoleBadges role={m.role} />
                      </td>
                      <td className="py-2.5 pr-3">
                        <StatusBadge status="active" />
                      </td>
                      {canManage && (
                        <td className="py-2.5 text-right">
                          {!isSelf && (
                            <button
                              type="button"
                              aria-label={`Elimină accesul lui ${memberName}`}
                              disabled={pending}
                              onClick={() =>
                                setRemoveTarget({
                                  kind: "member",
                                  id: m.id,
                                  name: memberName,
                                })
                              }
                              className="inline-flex text-muted-foreground outline-none transition-colors duration-150 ease-out hover:text-destructive focus-visible:text-destructive disabled:pointer-events-none disabled:opacity-50"
                            >
                              <Trash2 className="size-4" />
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}

                {(invitations?.data ?? []).map((inv) => (
                  <tr
                    key={inv.id}
                    className="border-b border-dashed border-border-muted"
                  >
                    <td className="py-2.5 pr-3 font-mono text-sm">
                      <span className="min-w-0 truncate">
                        {inv.emailAddress}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3">
                      <RoleBadges role={inv.role} />
                    </td>
                    <td className="py-2.5 pr-3">
                      <StatusBadge status="pending" />
                    </td>
                    {canManage && (
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          aria-label={`Anulează invitația pentru ${inv.emailAddress}`}
                          disabled={pending}
                          onClick={() =>
                            setRemoveTarget({
                              kind: "invitation",
                              id: inv.id,
                              name: inv.emailAddress,
                            })
                          }
                          className="inline-flex text-muted-foreground outline-none transition-colors duration-150 ease-out hover:text-destructive focus-visible:text-destructive disabled:pointer-events-none disabled:opacity-50"
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </section>

          {/* Confirm removing a member's access or revoking an invitation. */}
          <NMDialog
            open={removeTarget !== null}
            onOpenChange={(open) => {
              if (!open) setRemoveTarget(null);
            }}
          >
            <NMDialogContent>
              <NMDialogHeader>
                <NMDialogTitle>Eliminați accesul?</NMDialogTitle>
                <NMDialogDescription>
                  {removeTarget?.kind === "invitation"
                    ? `Invitația pentru ${removeTarget?.name} va fi anulată.`
                    : `${removeTarget?.name} va pierde accesul la organizație.`}{" "}
                  Acțiunea nu poate fi anulată.
                </NMDialogDescription>
              </NMDialogHeader>
              <div className="flex justify-end gap-2">
                <NMButton
                  variant="ghost"
                  size="sm"
                  disabled={pending}
                  onClick={() => setRemoveTarget(null)}
                >
                  Anulează
                </NMButton>
                <NMButton
                  variant="danger"
                  size="sm"
                  disabled={pending}
                  onClick={handleConfirmRemove}
                >
                  Elimină accesul
                </NMButton>
              </div>
            </NMDialogContent>
          </NMDialog>
        </NMTabsContent>
      </NMTabs>
    </main>
  );
}
