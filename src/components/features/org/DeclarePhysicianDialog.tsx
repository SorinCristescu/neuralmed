"use client";

import * as React from "react";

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
import { NMLabel } from "@/components/nm/input";
import {
  NMSelect,
  NMSelectContent,
  NMSelectItem,
  NMSelectTrigger,
  NMSelectValue,
} from "@/components/nm/select";
import { declareSelfPhysician } from "@/features/onboarding/server/actions";
import {
  SPECIALTIES,
  type SpecialtyValue,
} from "@/features/onboarding/specialties";
import { notify } from "@/lib/toast";

// "Deveniți medic" (role-model redesign, task 7): an admin who onboarded as
// a pure admin (clinicalRole "none") declares themself a treating physician
// too. Mirrors the specialty-select pattern already used in the onboarding
// Wizard (components/features/onboarding/Wizard.tsx).
export function DeclarePhysicianDialog({
  onDeclared,
}: {
  onDeclared: () => Promise<void> | void;
}) {
  const [open, setOpen] = React.useState(false);
  const [specialty, setSpecialty] = React.useState<SpecialtyValue | "">("");
  const [pending, setPending] = React.useState(false);

  // Single close path so Cancel and the dialog's own dismiss (escape,
  // overlay click) both clear the staged specialty — no stale value can
  // survive to the next open.
  function handleOpenChange(next: boolean) {
    if (pending) return;
    setOpen(next);
    if (!next) setSpecialty("");
  }

  async function handleAccept() {
    if (!specialty || pending) return;
    setPending(true);
    try {
      const result = await declareSelfPhysician({ specialty });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      notify.success("Ați devenit medic în cadrul organizației.");
      setOpen(false);
      setSpecialty("");
      await onDeclared();
    } finally {
      setPending(false);
    }
  }

  return (
    <NMDialog open={open} onOpenChange={handleOpenChange}>
      <NMDialogTrigger asChild>
        <NMButton
          size="sm"
          variant="ghost"
          hint="Alegeți specialitatea; veți putea semna note și rețete"
          hintSide="left"
        >
          Deveniți medic
        </NMButton>
      </NMDialogTrigger>
      <NMDialogContent>
        <NMDialogHeader>
          <NMDialogTitle>Deveniți medic</NMDialogTitle>
          <NMDialogDescription>
            Ca medic, veți putea crea și semna note clinice și rețete — și vă
            asumați responsabilitatea clinică a actelor pe care le semnați.
          </NMDialogDescription>
        </NMDialogHeader>
        <div className="grid gap-2">
          <NMLabel htmlFor="declare-specialty">Specialitatea</NMLabel>
          <NMSelect
            value={specialty}
            onValueChange={(v) => setSpecialty(v as SpecialtyValue)}
          >
            <NMSelectTrigger id="declare-specialty" aria-label="Specialitate">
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
        <NMDialogFooter closeSize="sm" closeDisabled={pending}>
          <NMButton
            size="sm"
            disabled={pending || !specialty}
            onClick={handleAccept}
            hint="Vă asumați responsabilitatea clinică a actelor pe care le semnați"
            disabledHint={pending ? "Se salvează…" : "Alegeți întâi specialitatea"}
          >
            Accept
          </NMButton>
        </NMDialogFooter>
      </NMDialogContent>
    </NMDialog>
  );
}
