"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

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
import { NMField, NMInput } from "@/components/nm/input";
import { NMSelect, NMSelectContent, NMSelectItem, NMSelectTrigger, NMSelectValue } from "@/components/nm/select";
import { GUARDIAN_RELATIONS, RELATION_LABEL, type GuardianRelation } from "@/features/patients/minor";
import { setGuardian } from "@/features/patients/server/guardian-actions";
import { notify } from "@/lib/toast";

// The Aparținător on the Fișa (spec #1, D10): shown for a minor or a ward,
// asked for when a minor has none. Emails about the child go to the
// Aparținător's own email (0121), and their portal account sees the child.

type Guardian = { name: string | null; relation: string; phone: string; email?: string | null };

const isRelation = (r: string): r is GuardianRelation => (GUARDIAN_RELATIONS as readonly string[]).includes(r);

export function GuardianPanel({
  patientId,
  guardian,
  minor,
}: {
  patientId: string;
  guardian: Guardian | null;
  minor: boolean;
}) {
  if (!guardian && !minor) return null;
  return guardian ? (
    <div className="flex flex-wrap items-center justify-between gap-3 border border-border-muted p-3" data-doc="apartinator-fisa">
      <p className="text-sm">
        <span className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">Aparținător · </span>
        {guardian.name ?? "Fără nume"} ({guardian.relation}) ·{" "}
        <span className="font-mono">{guardian.phone}</span>
        {guardian.email ? (
          <>
            {" "}· <span className="font-mono">{guardian.email}</span>
          </>
        ) : null}
      </p>
      <GuardianDialog patientId={patientId} current={guardian} label="Schimbă aparținătorul" />
    </div>
  ) : (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 border border-warning bg-warning-soft p-3">
      <p className="text-sm">Pacientul este minor și nu are aparținător: mesajele despre el nu au cui să ajungă.</p>
      <GuardianDialog patientId={patientId} current={null} label="Adaugă aparținătorul" />
    </div>
  );
}

function GuardianDialog({ patientId, current, label }: { patientId: string; current: Guardian | null; label: string }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState(current?.name ?? "");
  const [relation, setRelation] = React.useState<GuardianRelation | "">(
    current && isRelation(current.relation) ? current.relation : "",
  );
  const [phone, setPhone] = React.useState(current?.phone ?? "");
  const [email, setEmail] = React.useState(current?.email ?? "");
  const [pending, setPending] = React.useState(false);

  async function save() {
    if (!relation) {
      notify.error("Alegeți relația cu pacientul.");
      return;
    }
    setPending(true);
    try {
      const result = await setGuardian({ patientId, guardian: { name, relation, phone, email: email.trim() || null } });
      if (!result.ok) {
        notify.error(result.error);
        return;
      }
      notify.success("Aparținătorul a fost salvat.");
      setOpen(false);
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <NMDialog open={open} onOpenChange={setOpen}>
      <NMDialogTrigger asChild>
        <NMButton
          type="button"
          variant="ghost"
          size="sm"
          hint="Emailurile despre pacient merg la aparținător; contul lui din portal îl vede pe pacient"
        >
          {label}
        </NMButton>
      </NMDialogTrigger>
      <NMDialogContent>
        <NMDialogHeader>
          <NMDialogTitle>Aparținătorul</NMDialogTitle>
          <NMDialogDescription>
            Emailurile despre pacient (programări, mementouri, formulare) merg la aparținător. Cu emailul lui, contul din
            portal îl vede pe pacient la „Persoane în grijă”.
          </NMDialogDescription>
        </NMDialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!pending) void save();
          }}
        >
          <NMField label="Numele aparținătorului" htmlFor="ap-name">
            <NMInput id="ap-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
          </NMField>
          <div className="grid grid-cols-2 gap-3">
            <NMField label="Relația" htmlFor="ap-relation">
              <NMSelect value={relation || undefined} onValueChange={(v) => setRelation(v as GuardianRelation)}>
                <NMSelectTrigger id="ap-relation" aria-label="Relația">
                  <NMSelectValue placeholder="Alegeți…" />
                </NMSelectTrigger>
                <NMSelectContent>
                  {GUARDIAN_RELATIONS.map((r) => (
                    <NMSelectItem key={r} value={r}>
                      {RELATION_LABEL[r]}
                    </NMSelectItem>
                  ))}
                </NMSelectContent>
              </NMSelect>
            </NMField>
            <NMField label="Telefon" htmlFor="ap-phone">
              <NMInput id="ap-phone" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="off" />
            </NMField>
          </div>
          <NMField label="Emailul aparținătorului" htmlFor="ap-email">
            <NMInput id="ap-email" data-doc="apartinator-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
          </NMField>
          <NMDialogFooter>
            <NMButton
              type="submit"
              disabled={pending}
              hint="Aparținătorul primește de acum emailurile despre pacient"
            >
              {pending ? "Se salvează…" : "Salvează"}
            </NMButton>
          </NMDialogFooter>
        </form>
      </NMDialogContent>
    </NMDialog>
  );
}
