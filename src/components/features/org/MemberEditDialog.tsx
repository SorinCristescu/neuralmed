"use client";

import * as React from "react";
import { Pencil } from "lucide-react";

import { NMButton } from "@/components/nm/button";
import {
  NMDialog,
  NMDialogContent,
  NMDialogDescription,
  NMDialogFooter,
  NMDialogHeader,
  NMDialogTitle,
  NMDialogTrigger,
} from "@/components/nm/dialog";
import { NMInput, NMLabel } from "@/components/nm/input";
import { Hint } from "@/components/ui/hint";
import {
  NMSelect,
  NMSelectContent,
  NMSelectItem,
  NMSelectTrigger,
  NMSelectValue,
} from "@/components/nm/select";
import { adminLastDay, adminUntilFromDay } from "@/features/members/labels";
import { updateTeamMember } from "@/features/onboarding/server/actions";
import { SPECIALTIES, type SpecialtyValue } from "@/features/onboarding/specialties";
import { addAppDays, appDayKey } from "@/lib/datetime";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

type ClinicalRole = "physician" | "assistant" | "receptionist" | "none";

export type EditableMember = {
  id: string;
  displayName: string;
  clinicalRole: string;
  specialty: string | null;
  isAdmin: boolean;
  adminUntil: string | null;
  status: "active" | "suspended";
};

const ROLE_OPTIONS: { value: ClinicalRole; label: string }[] = [
  { value: "physician", label: "Medic" },
  { value: "assistant", label: "Asistent" },
  { value: "receptionist", label: "Recepționer" },
  { value: "none", label: "Fără" },
];

const CHECK = "size-3.5 accent-primary";
const OPTION = "flex cursor-pointer items-center gap-2 text-sm";

// Organizație › Membri › „Modifică” (#178): one dialog for the clinical role,
// the admin grant (permanent or until a day) and access. Only what changed is
// sent; the server re-checks every rule (titular, own account, last admin).
export function MemberEditDialog({
  member,
  isSelf,
  isOwner,
  onSaved,
}: {
  member: EditableMember;
  isSelf: boolean;
  isOwner: boolean;
  onSaved: () => Promise<void>;
}) {
  const [open, setOpen] = React.useState(false);
  const [role, setRole] = React.useState<ClinicalRole>(member.clinicalRole as ClinicalRole);
  const [specialty, setSpecialty] = React.useState<SpecialtyValue | "">((member.specialty as SpecialtyValue) ?? "");
  const [isAdmin, setIsAdmin] = React.useState(member.isAdmin);
  const [temporary, setTemporary] = React.useState(!!member.adminUntil);
  const [untilDay, setUntilDay] = React.useState(member.adminUntil ? adminLastDay(member.adminUntil) : "");
  const [status, setStatus] = React.useState(member.status);
  const [saving, setSaving] = React.useState(false);

  const today = appDayKey(new Date());
  const canSuspend = !isOwner && !isSelf;
  const suspendNote = isOwner
    ? "Titularul cabinetului nu poate fi suspendat."
    : "Nu vă puteți suspenda propriul cont.";

  function reset() {
    setRole(member.clinicalRole as ClinicalRole);
    setSpecialty((member.specialty as SpecialtyValue) ?? "");
    setIsAdmin(member.isAdmin);
    setTemporary(!!member.adminUntil);
    setUntilDay(member.adminUntil ? adminLastDay(member.adminUntil) : "");
    setStatus(member.status);
  }

  function handleOpenChange(next: boolean) {
    if (saving) return;
    if (next) reset();
    setOpen(next);
  }

  const suspended = status === "suspended";
  const roleChanged = role !== member.clinicalRole || (role === "physician" && specialty !== (member.specialty ?? ""));
  const nextAdmin = !suspended && isAdmin;
  const nextUntil = nextAdmin && temporary && untilDay ? adminUntilFromDay(untilDay).toISOString() : null;
  const adminChanged = nextAdmin !== member.isAdmin || (nextAdmin && nextUntil !== (member.adminUntil ? new Date(member.adminUntil).toISOString() : null));
  const statusChanged = status !== member.status;
  const missing =
    role === "physician" && !specialty
      ? "Alegeți specialitatea medicului"
      : nextAdmin && temporary && !untilDay
        ? "Alegeți data până la care este administrator"
        : null;
  const nothing = !roleChanged && !adminChanged && !statusChanged;

  async function save() {
    if (missing || nothing || saving) return;
    setSaving(true);
    try {
      const result = await updateTeamMember({
        memberId: member.id,
        ...(roleChanged
          ? { clinicalRole: { role, ...(role === "physician" && specialty ? { specialty } : {}) } }
          : {}),
        ...(adminChanged ? { admin: { isAdmin: nextAdmin, until: nextUntil } } : {}),
        ...(statusChanged ? { status } : {}),
      });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      notify.success(
        statusChanged
          ? suspended
            ? `${member.displayName} este suspendat.`
            : `${member.displayName} are din nou acces.`
          : "Modificările sunt salvate.",
      );
      setOpen(false);
      await onSaved();
    } finally {
      setSaving(false);
    }
  }

  return (
    <NMDialog open={open} onOpenChange={handleOpenChange}>
      <NMDialogTrigger asChild>
        <Hint text="Modifică rolul clinic, drepturile de administrare și accesul" side="left">
          <button
            type="button"
            aria-label={`Modifică pe ${member.displayName}`}
            className="inline-flex text-muted-foreground outline-none transition-colors duration-150 ease-out hover:text-foreground focus-visible:text-foreground"
          >
            <Pencil className="size-4" />
          </button>
        </Hint>
      </NMDialogTrigger>
      <NMDialogContent>
        <NMDialogHeader>
          <NMDialogTitle>Modificați membrul</NMDialogTitle>
          <NMDialogDescription>{member.displayName}</NMDialogDescription>
        </NMDialogHeader>

        <div className="grid gap-5">
          <fieldset className="grid gap-2">
            <legend className="mb-1.5 font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">
              Rol clinic
            </legend>
            <div className="grid grid-cols-2 gap-3">
              <NMSelect value={role} onValueChange={(v) => setRole(v as ClinicalRole)}>
                <NMSelectTrigger aria-label="Rol clinic">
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
              {role === "physician" && (
                <NMSelect value={specialty} onValueChange={(v) => setSpecialty(v as SpecialtyValue)}>
                  <NMSelectTrigger aria-label="Specialitate">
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
              )}
            </div>
          </fieldset>

          <fieldset className="grid gap-2" disabled={suspended}>
            <legend className="mb-1.5 font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">
              Administrare
            </legend>
            <label className={OPTION}>
              <input type="checkbox" className={CHECK} checked={nextAdmin} onChange={(e) => setIsAdmin(e.target.checked)} />
              Administrator al cabinetului
            </label>
            {nextAdmin && (
              <div className="grid gap-2 pl-5">
                <label className={OPTION}>
                  <input type="checkbox" className={CHECK} checked={temporary} onChange={(e) => setTemporary(e.target.checked)} />
                  Temporar
                </label>
                {temporary && (
                  <div className="grid max-w-56 gap-1.5">
                    <NMLabel htmlFor="admin-until">Până la (inclusiv)</NMLabel>
                    <NMInput
                      id="admin-until"
                      type="date"
                      min={addAppDays(today, 1)}
                      value={untilDay}
                      onChange={(e) => setUntilDay(e.target.value)}
                    />
                  </div>
                )}
              </div>
            )}
            {suspended && <p className="text-xs text-muted-foreground">Un membru suspendat nu are drepturi de administrare.</p>}
          </fieldset>

          <fieldset className="grid gap-2">
            <legend className="mb-1.5 font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">Acces</legend>
            <div className="flex gap-5">
              {(["active", "suspended"] as const).map((s) => (
                <label key={s} className={cn(OPTION, !canSuspend && s === "suspended" && "cursor-not-allowed opacity-50")}>
                  <input
                    type="radio"
                    name="member-status"
                    className={CHECK}
                    checked={status === s}
                    disabled={!canSuspend && s === "suspended"}
                    onChange={() => setStatus(s)}
                  />
                  {s === "active" ? "Activ" : "Suspendat"}
                </label>
              ))}
            </div>
            {!canSuspend && <p className="text-xs text-muted-foreground">{suspendNote}</p>}
            {suspended && statusChanged && (
              <p className="bg-warning-soft px-3 py-2 text-sm text-foreground">
                {member.displayName} nu va mai putea intra în cabinet până la reactivare.
                {member.clinicalRole === "physician" &&
                  " Nu mai poate fi ales la programări noi; programările existente rămân. Locul de medic rămâne în abonament."}
              </p>
            )}
          </fieldset>
        </div>

        <NMDialogFooter>
          <NMButton
            variant={suspended && statusChanged ? "danger" : "primary"}
            disabled={saving || !!missing || nothing}
            disabledHint={saving ? "Se salvează…" : (missing ?? "Nu ați schimbat nimic")}
            onClick={() => void save()}
          >
            {suspended && statusChanged ? "Suspendă" : "Salvează"}
          </NMButton>
        </NMDialogFooter>
      </NMDialogContent>
    </NMDialog>
  );
}
