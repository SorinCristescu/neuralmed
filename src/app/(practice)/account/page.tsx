"use client";

import * as React from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useOrganization } from "@clerk/nextjs";
import { Plus, Trash2 } from "lucide-react";

import { useReportBreadcrumbTab } from "@/components/features/nav/breadcrumb-tabs";
import { readClerkError } from "@/components/features/org/create-cabinet-form";
import { DeclarePhysicianDialog } from "@/components/features/org/DeclarePhysicianDialog";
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
import {
  getOnboarding,
  inviteTeamMember,
  setMemberAdmin,
  setMemberClinicalRole,
} from "@/features/onboarding/server/actions";
import {
  SPECIALTIES,
  type SpecialtyValue,
} from "@/features/onboarding/specialties";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

// Non-`org:`-prefixed values — these go to inviteTeamMember (the server
// action), never to Clerk's client-side inviteMember. Clerk only knows
// built-in org:admin/org:member; org:physician/org:assistant don't exist
// there (that was the bug this redesign fixed).
const ROLE_OPTIONS = [
  { value: "physician", label: "Medic" },
  { value: "assistant", label: "Asistent" },
  { value: "admin", label: "Administrator" },
] as const;

const ROLE_LABELS: Record<string, string> = {
  "org:owner": "Proprietar",
  "org:physician": "Medic",
  "org:assistant": "Asistent",
  "org:admin": "Administrator",
  "org:member": "Membru",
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

type TeamMember = {
  id: string;
  displayName: string;
  clinicalRole: string;
  isAdmin: boolean;
  specialty: string | null;
};

const CLINICAL_ROLE_OPTIONS = [
  { value: "physician", label: "Medic" },
  { value: "assistant", label: "Asistent" },
  { value: "none", label: "Fără" },
] as const;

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

// One row per DB team member — two independent dimensions (role-model
// redesign task 7): the clinical function (physician/assistant/none) and
// the is_admin flag, each mutated through its own Task 6 server action.
// Choosing "Medic" requires a specialty (the action rejects it otherwise),
// so that choice stages a specialty picker instead of saving immediately.
function MemberRow({
  member,
  isSelf,
  canManage,
  onChanged,
}: {
  member: TeamMember;
  isSelf: boolean;
  canManage: boolean;
  onChanged: () => Promise<void>;
}) {
  const [awaitingSpecialty, setAwaitingSpecialty] = React.useState(false);
  const [pendingSpecialty, setPendingSpecialty] = React.useState<
    SpecialtyValue | ""
  >((member.specialty as SpecialtyValue) ?? "");
  const [saving, setSaving] = React.useState(false);

  async function changeClinicalRole(
    clinicalRole: "physician" | "assistant" | "none",
    specialty?: SpecialtyValue,
  ) {
    setSaving(true);
    try {
      const result = await setMemberClinicalRole({
        memberId: member.id,
        clinicalRole,
        ...(specialty ? { specialty } : {}),
      });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      setAwaitingSpecialty(false);
      await onChanged();
    } finally {
      setSaving(false);
    }
  }

  async function toggleAdmin(isAdmin: boolean) {
    setSaving(true);
    try {
      const result = await setMemberAdmin({ memberId: member.id, isAdmin });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      await onChanged();
    } finally {
      setSaving(false);
    }
  }

  return (
    <tr className="border-b border-dashed border-border-muted">
      <td className="py-2.5 pr-3 font-mono text-sm">
        <span className="min-w-0 truncate">{member.displayName}</span>
        {isSelf && <span className="text-muted-foreground"> (eu)</span>}
      </td>
      <td className="py-2.5 pr-3">
        <div className="grid gap-1.5">
          <NMSelect
            value={member.clinicalRole}
            disabled={!canManage || saving}
            onValueChange={(v) => {
              if (v === "physician") {
                setPendingSpecialty((member.specialty as SpecialtyValue) ?? "");
                setAwaitingSpecialty(true);
              } else {
                setAwaitingSpecialty(false);
                void changeClinicalRole(v as "assistant" | "none");
              }
            }}
          >
            <NMSelectTrigger aria-label="Rol clinic" className="w-40 py-2 text-xs">
              <NMSelectValue />
            </NMSelectTrigger>
            <NMSelectContent>
              {CLINICAL_ROLE_OPTIONS.map((r) => (
                <NMSelectItem key={r.value} value={r.value}>
                  {r.label}
                </NMSelectItem>
              ))}
            </NMSelectContent>
          </NMSelect>
          {awaitingSpecialty && (
            <div className="flex items-center gap-2">
              <NMSelect
                value={pendingSpecialty}
                onValueChange={(v) => setPendingSpecialty(v as SpecialtyValue)}
              >
                <NMSelectTrigger aria-label="Specialitate" className="w-40 py-2 text-xs">
                  <NMSelectValue placeholder="Specialitate" />
                </NMSelectTrigger>
                <NMSelectContent>
                  {SPECIALTIES.map((s) => (
                    <NMSelectItem key={s.value} value={s.value}>
                      {s.label}
                    </NMSelectItem>
                  ))}
                </NMSelectContent>
              </NMSelect>
              <NMButton
                size="sm"
                disabled={saving || !pendingSpecialty}
                onClick={() => {
                  if (!pendingSpecialty) return;
                  void changeClinicalRole("physician", pendingSpecialty);
                }}
              >
                Salvează
              </NMButton>
            </div>
          )}
        </div>
      </td>
      <td className="py-2.5 pr-3">
        <label className="flex cursor-pointer items-center gap-2 font-mono text-xs uppercase tracking-[0.04em]">
          <input
            type="checkbox"
            checked={member.isAdmin}
            disabled={!canManage || saving}
            onChange={(e) => void toggleAdmin(e.target.checked)}
            className="size-3.5 accent-primary"
          />
          Admin
        </label>
      </td>
      <td className="py-2.5 pr-3">
        <StatusBadge status="active" />
      </td>
      {canManage && <td className="py-2.5 text-right" />}
    </tr>
  );
}

// Organizație: cabinet data + team administration as flat content blocks.
// Two-dimension membership (role-model redesign): is_admin gates management
// (DB is the source of truth — no Clerk has()/orgRole checks here) and the
// clinical function (physician/assistant/none) drives calendar/patients
// access elsewhere in the app.
export default function OrganizationPage() {
  const { isLoaded, organization, invitations } = useOrganization({
    invitations: { infinite: true },
  });
  const router = useRouter();

  // DB is the source of truth for authz: no Clerk has()/orgRole gate here —
  // `self.isAdmin` comes from tier1.members via getOnboarding().
  const [team, setTeam] = React.useState<TeamMember[]>([]);
  const [self, setSelf] = React.useState<{
    memberId: string;
    isAdmin: boolean;
    clinicalRole: string;
  } | null>(null);
  const canManage = self?.isAdmin ?? false;

  // .then() (not async/await) so the setState calls live inside a callback
  // closure — keeps this clear of the "no setState synchronously in an
  // effect" lint rule, same pattern as the debounced-search effects
  // elsewhere (e.g. MedicineCombobox).
  const refreshTeam = React.useCallback(() => {
    return getOnboarding().then((result) => {
      if (result.ok) {
        setTeam(result.data.team);
        setSelf(result.data.self);
      }
    });
  }, []);

  React.useEffect(() => {
    void refreshTeam();
  }, [refreshTeam]);

  const [tab, setTab] = React.useState("date-organizatie");
  const [name, setName] = React.useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = React.useState("");
  const [inviteRole, setInviteRole] = React.useState<string>("physician");
  const [inviteSpecialty, setInviteSpecialty] = React.useState<
    SpecialtyValue | ""
  >("");
  const [pending, setPending] = React.useState(false);
  const [removeTarget, setRemoveTarget] = React.useState<{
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
    if (pending) return;
    if (inviteRole === "physician" && !inviteSpecialty) return;
    setPending(true);
    try {
      const result = await inviteTeamMember({
        email: inviteEmail,
        role: inviteRole as "physician" | "assistant" | "admin",
        ...(inviteRole === "physician"
          ? { specialty: inviteSpecialty as SpecialtyValue }
          : {}),
      });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      notify.success(`Invitație trimisă la ${inviteEmail}.`);
      setInviteEmail("");
      setInviteSpecialty("");
      setInviteOpen(false);
      await invitations?.revalidate?.();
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
    await handleRevoke(removeTarget.id);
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
              <div className="flex items-center gap-2">
                {self?.isAdmin && self.clinicalRole === "none" && (
                  <DeclarePhysicianDialog onDeclared={refreshTeam} />
                )}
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
                      {inviteRole === "physician" && (
                        <div className="grid gap-2">
                          <NMLabel htmlFor="invite-specialty">
                            Specialitatea medicului
                          </NMLabel>
                          <NMSelect
                            value={inviteSpecialty}
                            onValueChange={(v) =>
                              setInviteSpecialty(v as SpecialtyValue)
                            }
                          >
                            <NMSelectTrigger
                              id="invite-specialty"
                              aria-label="Specialitate"
                            >
                              <NMSelectValue placeholder="Alegeți specialitatea" />
                            </NMSelectTrigger>
                            <NMSelectContent>
                              {SPECIALTIES.map((s) => (
                                <NMSelectItem key={s.value} value={s.value}>
                                  {s.label}
                                </NMSelectItem>
                              ))}
                            </NMSelectContent>
                          </NMSelect>
                        </div>
                      )}
                      <NMButton
                        type="submit"
                        size="bar"
                        disabled={
                          pending ||
                          !inviteEmail ||
                          (inviteRole === "physician" && !inviteSpecialty)
                        }
                      >
                        Trimite invitația
                      </NMButton>
                    </form>
                  </NMDialogContent>
                </NMDialog>
                )}
              </div>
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
                    Rol clinic
                  </th>
                  <th className="pb-2 font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
                    Admin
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
                {team.map((m) => (
                  <MemberRow
                    key={m.id}
                    member={m}
                    isSelf={m.id === self?.memberId}
                    canManage={canManage}
                    onChanged={refreshTeam}
                  />
                ))}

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
                    <td className="py-2.5 pr-3" />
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

          {/* Confirm revoking a pending invitation. */}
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
                  {`Invitația pentru ${removeTarget?.name} va fi anulată.`}{" "}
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
