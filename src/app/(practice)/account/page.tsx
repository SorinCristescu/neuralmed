"use client";

import * as React from "react";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";

import { useReportBreadcrumbTrail } from "@/components/features/nav/breadcrumb-tabs";
import {
  ReceptionSettings,
} from "@/components/features/settings/panels";
import {
  getFormDispatchSettings,
  getTriageSettings,
} from "@/features/reception/server/actions";
import { readClerkError } from "@/components/features/org/create-cabinet-form";
import { CnasSigningSettings } from "@/components/features/settings/CnasSigningSettings";
import { PricesPanel } from "@/components/features/settings/PricesPanel";
import { DeclarePhysicianDialog } from "@/components/features/org/DeclarePhysicianDialog";
import { NMButton } from "@/components/nm/button";
import { NMCombobox } from "@/components/nm/combobox";
import {
  NMDialog,
  NMDialogContent,
  NMDialogDescription,
  NMDialogFooter,
  NMDialogHeader,
  NMDialogTitle,
  NMDialogTrigger,
} from "@/components/nm/dialog";
import { NMField, NMInput, NMLabel } from "@/components/nm/input";
import { NMPhoneInput } from "@/components/nm/phone-input";
import { Hint } from "@/components/ui/hint";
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
  getCabinetProfile,
  updateCabinetProfile,
  type CabinetProfile,
} from "@/features/accounts/server/cabinet-profile";
import {
  getOnboarding,
  inviteTeamMember,
  removeTeamMember,
  setMemberAdmin,
  setMemberClinicalRole,
} from "@/features/onboarding/server/actions";
import {
  SPECIALTIES,
  type SpecialtyValue,
} from "@/features/onboarding/specialties";
import { CITIES, isValidRoPhone } from "@/features/platform/demoSchema";
import { useOrganizationView } from "@/lib/identity-view";
import { notify } from "@/lib/toast";
import { ACCOUNT_TABS, RECEPTION_TABS } from "@/lib/nav/tabs";
import { useUrlTab } from "@/lib/url-tab";
import { cn } from "@/lib/utils";

// Non-`org:`-prefixed values — these go to inviteTeamMember (the server
// action), never to Clerk's client-side inviteMember. Clerk only knows
// built-in org:admin/org:member; org:physician/org:assistant don't exist
// there (that was the bug this redesign fixed).
const ROLE_OPTIONS = [
  { value: "physician", label: "Medic" },
  { value: "assistant", label: "Asistent" },
  { value: "receptionist", label: "Recepționer" },
  { value: "admin", label: "Administrator" },
] as const;

const ROLE_LABELS: Record<string, string> = {
  "org:owner": "Proprietar",
  "org:physician": "Medic",
  "org:assistant": "Asistent",
  "org:admin": "Administrator",
  "org:member": "Membru",
};

const TAB_LABELS: Record<string, string> = ACCOUNT_TABS;


type Triage = NonNullable<Awaited<ReturnType<typeof getTriageSettings>>>;
type Dispatch = NonNullable<Awaited<ReturnType<typeof getFormDispatchSettings>>>;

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
  clerkUserId: string;
  displayName: string;
  clinicalRole: string;
  isAdmin: boolean;
  specialty: string | null;
};

const CLINICAL_ROLE_OPTIONS = [
  { value: "physician", label: "Medic" },
  { value: "assistant", label: "Asistent" },
  { value: "receptionist", label: "Recepționer" },
  { value: "none", label: "Fără" },
] as const;

function StatusBadge({ status }: { status: "active" | "pending" }) {
  const pending = status === "pending";
  return (
    <Hint text={pending ? "Invitația e trimisă; persoana încă nu a intrat" : "Are acces la cabinet"}>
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
    </Hint>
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
  isOwner,
  canManage,
  onChanged,
  onRemove,
}: {
  member: TeamMember;
  isSelf: boolean;
  isOwner: boolean;
  canManage: boolean;
  onChanged: () => Promise<void>;
  onRemove: () => void;
}) {
  const [awaitingSpecialty, setAwaitingSpecialty] = React.useState(false);
  const [pendingSpecialty, setPendingSpecialty] = React.useState<
    SpecialtyValue | ""
  >((member.specialty as SpecialtyValue) ?? "");
  const [saving, setSaving] = React.useState(false);

  async function changeClinicalRole(
    clinicalRole: "physician" | "assistant" | "receptionist" | "none",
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
                void changeClinicalRole(v as "assistant" | "receptionist" | "none");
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
                hint="Membrul devine medic, cu specialitatea aleasă"
                disabledHint={saving ? "Se salvează…" : "Alegeți întâi specialitatea"}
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
      {canManage && (
        <td className="py-2.5 text-right">
          {/* The owner is never removable; nor is your own account. */}
          {!isSelf && !isOwner && (
            <Hint text="Membrul pierde accesul la cabinet; vi se cere confirmarea" side="left">
              <button
                type="button"
                aria-label={`Elimină pe ${member.displayName} din organizație`}
                disabled={saving}
                onClick={onRemove}
                className="inline-flex text-muted-foreground outline-none transition-colors duration-150 ease-out hover:text-destructive focus-visible:text-destructive disabled:pointer-events-none disabled:opacity-50"
              >
                <Trash2 className="size-4" />
              </button>
            </Hint>
          )}
        </td>
      )}
    </tr>
  );
}

// Cabinet business profile (specialty + contact/postal address) on
// tier1.practices. View-only for non-admins; admins edit and save. Loads its
// own data so the page's Clerk-driven name/logo block stays independent.
// `header` and `onSaveHeader` let the page fold the organisation identity
// (logo + name, which live in Clerk) into THIS form, so the whole tab saves
// with one button. The header saves first: if renaming fails there is no
// point writing the cabinet columns.
function CabinetProfileForm({
  header,
  onSaveHeader,
  headerValid = true,
  headerDirty = false,
}: {
  header?: React.ReactNode;
  onSaveHeader?: () => Promise<boolean>;
  headerValid?: boolean;
  /** The header input (organisation name) differs from what was loaded. */
  headerDirty?: boolean;
} = {}) {
  const [profile, setProfile] = React.useState<CabinetProfile | null>(null);
  // What the server last gave us, to tell "edited" from "untouched".
  const [saved, setSaved] = React.useState<CabinetProfile | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    getCabinetProfile().then((r) => {
      if (r.ok) {
        setProfile(r.data);
        setSaved(r.data);
      }
    });
  }, []);

  if (!profile) {
    return (
      <p className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">
        Se încarcă datele cabinetului…
      </p>
    );
  }

  const editable = profile.canManage;
  const patch = (p: Partial<CabinetProfile>) =>
    setProfile((cur) => (cur ? { ...cur, ...p } : cur));

  // What is still missing, by the label on the control. A cabinet created
  // moments ago has every one of these empty, and the Save button used to be
  // disabled with nothing said — indistinguishable from a broken page. The
  // button now stays clickable and the form says what it wants.
  const missing = [
    // The seeded placeholder is not a selectable specialty, so a cabinet that
    // has never been configured fails here rather than silently submitting a
    // value the server's enum refuses.
    SPECIALTIES.some((s) => s.value === profile.specialty)
      ? null
      : "Specialitatea principală",
    isValidRoPhone(profile.phone) ? null : "Telefon",
    /^\S+@\S+\.\S+$/.test(profile.email) ? null : "Email",
    profile.city.trim().length >= 2 ? null : "Oraș",
    profile.address.trim().length >= 3 ? null : "Adresa cabinetului",
  ].filter((f): f is string => f !== null);
  const canSubmit = headerValid && missing.length === 0;

  // Nothing typed, nothing to save: the button is disabled and that reads as
  // "already saved", not as a broken form. The moment ANY field differs it
  // becomes clickable again — including when the form is still incomplete, so
  // it can say what is missing instead of going silently dead.
  const dirty =
    headerDirty ||
    (saved !== null &&
      (["specialty", "phone", "email", "city", "address", "county", "postalCode"] as const).some(
        (k) => profile[k] !== saved[k],
      ));

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!profile || saving) return;
    if (!canSubmit) {
      notify.error(
        missing.length > 0
          ? `Completați: ${missing.join(", ")}.`
          : "Verificați datele introduse.",
      );
      return;
    }
    setSaving(true);
    if (onSaveHeader && !(await onSaveHeader())) {
      setSaving(false);
      return;
    }
    try {
      const result = await updateCabinetProfile({
        specialty: profile.specialty as SpecialtyValue,
        phone: profile.phone,
        email: profile.email,
        city: profile.city,
        address: profile.address,
        county: profile.county,
        postalCode: profile.postalCode,
      });
      if (!result.ok) {
        notify.error(result.message);
        return;
      }
      notify.success("Datele cabinetului au fost salvate.");
      setSaved(profile); // clean again — the button goes quiet until the next edit
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSave} className="grid gap-4">
      {header}

      <div className="grid gap-2">
        <NMLabel htmlFor="cab-specialty">Specialitatea principală</NMLabel>
        <NMSelect
          value={profile.specialty}
          disabled={!editable}
          onValueChange={(v) => patch({ specialty: v })}
        >
          <NMSelectTrigger id="cab-specialty" aria-label="Specialitate">
            <NMSelectValue />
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

      <div className="grid gap-4 sm:grid-cols-2">
        <NMField label="Telefon" htmlFor="cab-phone">
          <NMPhoneInput
            id="cab-phone"
            value={profile.phone}
            disabled={!editable}
            onChange={(v) => patch({ phone: v })}
          />
        </NMField>
        <NMField label="Email" htmlFor="cab-email">
          <NMInput
            id="cab-email"
            type="email"
            value={profile.email}
            disabled={!editable}
            onChange={(e) => patch({ email: e.target.value })}
          />
        </NMField>
        <NMField label="Oraș" htmlFor="cab-city">
          <NMCombobox
            id="cab-city"
            options={CITIES}
            value={profile.city}
            onChange={(v) => patch({ city: v })}
            disabled={!editable}
            placeholder="Selectați orașul"
            searchPlaceholder="Căutați orașul…"
          />
        </NMField>
        <NMField label="Județ (opțional)" htmlFor="cab-county">
          <NMInput
            id="cab-county"
            value={profile.county}
            disabled={!editable}
            onChange={(e) => patch({ county: e.target.value })}
          />
        </NMField>
        <NMField label="Adresa cabinetului" htmlFor="cab-address">
          <NMInput
            id="cab-address"
            value={profile.address}
            disabled={!editable}
            onChange={(e) => patch({ address: e.target.value })}
            placeholder="ex.: Str. Exemplu 10"
          />
        </NMField>
        <NMField label="Cod poștal (opțional)" htmlFor="cab-postal">
          <NMInput
            id="cab-postal"
            value={profile.postalCode}
            disabled={!editable}
            onChange={(e) => patch({ postalCode: e.target.value })}
          />
        </NMField>
      </div>

      {editable && (
        <div>
          {/* Same as the Recepție / Asistent saves: sm, content-width. */}
          <NMButton
            type="submit"
            size="sm"
            disabled={saving || !dirty}
            className="w-fit"
            hint="Datele cabinetului se actualizează"
            disabledHint={saving ? "Se salvează…" : "Nu ați schimbat nimic încă"}
          >
            {saving ? "Se salvează…" : "Salvează"}
          </NMButton>
          {dirty && missing.length > 0 && (
            <p className="mt-2 text-sm text-muted-foreground">
              De completat înainte de salvare: {missing.join(", ")}.
            </p>
          )}
        </div>
      )}
    </form>
  );
}

// Organizație: cabinet data + team administration as flat content blocks.
// Two-dimension membership (role-model redesign): is_admin gates management
// (DB is the source of truth — no Clerk has()/orgRole checks here) and the
// clinical function (physician/assistant/none) drives calendar/patients
// access elsewhere in the app.
export default function OrganizationPage() {
  // Clerk in the real app; the demo cabinet in the demo deployment.
  const { isLoaded, organization, invitations, memberships } = useOrganizationView();
  const router = useRouter();

  // The organization owner (Clerk role org:owner) can never be removed — find
  // their user id so the members table hides the control on that row.
  const ownerUserId =
    memberships?.data?.find((m) => m.role === "org:owner")?.publicUserData
      ?.userId ?? null;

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

  // Recepție lives here (it is how the practice answers). This page is a
  // client component, so the keyword list comes through the same server
  // action the settings hub used; null simply drops the keyword column.

  const [triage, setTriage] = React.useState<Triage | null>(null);
  const [dispatch, setDispatch] = React.useState<Dispatch | null>(null);
  React.useEffect(() => {
    let live = true;
    void getTriageSettings()
      .then((t) => live && setTriage(t))
      .catch(() => undefined);
    // Both actions gate themselves on canManage and return null for everyone
    // else, so a non-admin simply sees neither card.
    void getFormDispatchSettings()
      .then((d) => live && setDispatch(d))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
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
    kind: "invitation" | "member";
  } | null>(null);
  const [inviteOpen, setInviteOpen] = React.useState(false);
  const logoInputRef = React.useRef<HTMLInputElement>(null);

  // /account?tab=… opens a tab (the assistant's navigation, help links,
  // e-mails). Facturi and CNAS exist only once their gate says so.
  const [tab, setTab] = useUrlTab(
    [
      "date-organizatie",
      "membri",
      ...(canManage ? (["preturi"] as const) : []),
      "receptie",
      ...(canManage ? (["cnas"] as const) : []),
    ],
    "date-organizatie",
  );

  // Organizație › Recepție › <subtab> (7.8). Read straight from the URL: the
  // subtab strip validates it against what this member may open.
  const section = useSearchParams().get("sectiune");
  useReportBreadcrumbTrail(
    TAB_LABELS[tab],
    tab === "receptie" && section && section in RECEPTION_TABS
      ? RECEPTION_TABS[section as keyof typeof RECEPTION_TABS]
      : null,
  );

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

  // Called by the cabinet form's single submit. Returns false to abort the
  // rest of the save. Skips the Clerk round-trip when the name is unchanged,
  // so saving only cabinet fields does not touch the organisation.
  async function saveOrganizationName(): Promise<boolean> {
    if (!organization) return false;
    if (displayName.trim() === organization.name) return true;
    try {
      await organization.update({ name: displayName });
      router.refresh();
      return true;
    } catch (err) {
      notify.error(readClerkError(err));
      return false;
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
        role: inviteRole as "physician" | "assistant" | "receptionist" | "admin",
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

  async function handleRemoveMember(memberId: string) {
    if (pending) return;
    setPending(true);
    try {
      const result = await removeTeamMember({ memberId });
      if (!result.ok) {
        // Carries the open-drafts / last-admin / owner refusal message.
        notify.error(result.error.message);
        return;
      }
      notify.warning("Membrul a fost eliminat din organizație.");
      setRemoveTarget(null);
      await Promise.all([refreshTeam(), memberships?.revalidate?.()]);
    } finally {
      setPending(false);
    }
  }

  async function handleConfirmRemove() {
    if (!removeTarget) return;
    if (removeTarget.kind === "invitation") await handleRevoke(removeTarget.id);
    else await handleRemoveMember(removeTarget.id);
  }

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <NMTabs
        value={tab}
        onValueChange={setTab}
        // Recepție keeps its subtab strip still and scrolls only its right
        // pane, so there the tabs take the screen's height instead of growing
        // with the content (the other tabs scroll the whole page).
        className={cn("flex flex-1 flex-col", tab === "receptie" && "min-h-0")}
      >
        <div className="sticky top-0 z-10 bg-background px-8 pt-6">
          <NMTabsList>
            <NMTabsTrigger
              value="date-organizatie"
              data-doc="tab-date-organizatie"
              hint="Numele, sigla, specialitatea și adresa cabinetului"
            >
              Date organizație
            </NMTabsTrigger>
            <NMTabsTrigger value="membri" data-doc="tab-membri" hint="Echipa: roluri, administratori și invitații">
              Membri
            </NMTabsTrigger>
            {canManage && (
              <NMTabsTrigger value="preturi" data-doc="tab-preturi" hint="Tipurile de vizită, cu durata și prețul lor">
                Prețuri
              </NMTabsTrigger>
            )}
            <NMTabsTrigger
              value="receptie"
              data-doc="tab-receptie"
              hint="Recepția AI la telefon, trimiterea formularelor, mutări și tablete"
            >
              Recepție
            </NMTabsTrigger>
            {canManage && (
              <NMTabsTrigger
                value="cnas"
                data-doc="tab-cnas"
                hint="Contractul CNAS, parafele și semnătura electronică a medicilor"
              >
                CNAS și semnătură
              </NMTabsTrigger>
            )}
          </NMTabsList>
        </div>

        <NMTabsContent
          value="date-organizatie"
          className="flex flex-col gap-6 p-8 pt-6 [&>section:first-of-type]:border-t-0 [&>section:first-of-type]:pt-0"
        >
          <section className="grid max-w-2xl gap-4 border-t border-border-muted pt-6">
            <div className="flex items-center gap-4">
              <Hint text={canManage ? "Încărcați o imagine nouă pentru sigla cabinetului" : undefined} side="right">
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
              </Hint>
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

            <CabinetProfileForm
              headerValid={displayName.trim().length > 0}
              headerDirty={displayName.trim() !== organization.name}
              onSaveHeader={saveOrganizationName}
              header={
                <NMField label="Numele organizației" htmlFor="acc-name">
                  <NMInput
                    id="acc-name"
                    value={displayName}
                    disabled={!canManage}
                    onChange={(e) => setName(e.target.value)}
                  />
                </NMField>
              }
            />
          </section>
        </NMTabsContent>

        <NMTabsContent
          value="membri"
          className="flex flex-col gap-6 p-8 pt-6 [&>section:first-of-type]:border-t-0 [&>section:first-of-type]:pt-0"
        >
          <section className="grid gap-4">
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
                    <NMButton size="sm" hint="Trimiteți o invitație pe email, cu rolul ales" hintSide="left">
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
                      <NMDialogFooter>
                        <NMButton
                          type="submit"
                          disabled={
                            pending ||
                            !inviteEmail ||
                            (inviteRole === "physician" && !inviteSpecialty)
                          }
                          hint="Persoana primește pe email linkul de intrare în cabinet"
                          disabledHint={
                            pending ? "Se trimite…" : "Completați emailul și, pentru medic, specialitatea"
                          }
                        >
                          Trimite invitația
                        </NMButton>
                      </NMDialogFooter>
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
                    isOwner={!!ownerUserId && m.clerkUserId === ownerUserId}
                    canManage={canManage}
                    onChanged={refreshTeam}
                    onRemove={() =>
                      setRemoveTarget({
                        id: m.id,
                        name: m.displayName,
                        kind: "member",
                      })
                    }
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
                        <Hint text="Anulează invitația; linkul trimis nu mai funcționează" side="left">
                          <button
                            type="button"
                            aria-label={`Anulează invitația pentru ${inv.emailAddress}`}
                            disabled={pending}
                            onClick={() =>
                              setRemoveTarget({
                                id: inv.id,
                                name: inv.emailAddress,
                                kind: "invitation",
                              })
                            }
                            className="inline-flex text-muted-foreground outline-none transition-colors duration-150 ease-out hover:text-destructive focus-visible:text-destructive disabled:pointer-events-none disabled:opacity-50"
                          >
                            <Trash2 className="size-4" />
                          </button>
                        </Hint>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </section>

          {/* Confirm removing a member or revoking a pending invitation. */}
          <NMDialog
            open={removeTarget !== null}
            onOpenChange={(open) => {
              if (!open) setRemoveTarget(null);
            }}
          >
            <NMDialogContent>
              <NMDialogHeader>
                <NMDialogTitle>
                  {removeTarget?.kind === "member"
                    ? "Eliminați membrul?"
                    : "Eliminați accesul?"}
                </NMDialogTitle>
                <NMDialogDescription>
                  {removeTarget?.kind === "member"
                    ? `${removeTarget.name} își pierde accesul la această organizație.`
                    : `Invitația pentru ${removeTarget?.name} va fi anulată.`}{" "}
                  Acțiunea nu poate fi anulată.
                </NMDialogDescription>
              </NMDialogHeader>
              <NMDialogFooter closeSize="sm" closeDisabled={pending}>
                <NMButton
                  variant="danger"
                  size="sm"
                  disabled={pending}
                  onClick={handleConfirmRemove}
                  hint={
                    removeTarget?.kind === "member"
                      ? "Membrul pierde accesul la cabinet; nu se poate anula"
                      : "Invitația se anulează; nu se poate anula"
                  }
                >
                  {removeTarget?.kind === "member"
                    ? "Elimină membrul"
                    : "Elimină accesul"}
                </NMButton>
              </NMDialogFooter>
            </NMDialogContent>
          </NMDialog>
        </NMTabsContent>

        {canManage && (
          <NMTabsContent value="preturi" className="flex flex-col gap-6 p-8 pt-6">
            <PricesPanel />
          </NMTabsContent>
        )}

        <NMTabsContent
          value="receptie"
          className="flex min-h-0 flex-1 flex-col p-8 pt-6"
        >
          <ReceptionSettings isAdmin={self ? self.isAdmin : null} triage={triage} dispatch={dispatch} />
        </NMTabsContent>

        {canManage && (
          <NMTabsContent value="cnas" className="flex flex-col gap-6 p-8 pt-6">
            <CnasSigningSettings />
          </NMTabsContent>
        )}
      </NMTabs>
    </main>
  );
}
