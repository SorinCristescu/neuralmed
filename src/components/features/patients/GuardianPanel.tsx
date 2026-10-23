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
import { setGuardian } from "@/features/patients/server/guardian-actions";
import { notify } from "@/lib/toast";

// The Aparținător on the Fișa (spec #1, D10): shown for a minor or a ward,
// asked for when a minor has none. Messages about the child go to this phone.

type Guardian = { name: string | null; relation: string; phone: string };
type Relation = "mamă" | "tată" | "tutore";

const RELATION_WORD: Record<string, string> = { mamă: "mamă", tată: "tată", tutore: "tutore", părinte: "părinte" };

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
        {guardian.name ?? "Fără nume"} ({RELATION_WORD[guardian.relation] ?? guardian.relation}) ·{" "}
        <span className="font-mono">{guardian.phone}</span>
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
  const [relation, setRelation] = React.useState<Relation | "">(
    current && ["mamă", "tată", "tutore"].includes(current.relation) ? (current.relation as Relation) : "",
  );
  const [phone, setPhone] = React.useState(current?.phone ?? "");
  const [pending, setPending] = React.useState(false);

  async function save() {
    if (!relation) {
      notify.error("Alegeți relația cu pacientul.");
      return;
    }
    setPending(true);
    try {
      const result = await setGuardian({ patientId, guardian: { name, relation, phone } });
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
        <NMButton type="button" variant="ghost" size="sm">
          {label}
        </NMButton>
      </NMDialogTrigger>
      <NMDialogContent>
        <NMDialogHeader>
          <NMDialogTitle>Aparținătorul</NMDialogTitle>
          <NMDialogDescription>
            Mesajele despre pacient (programări, mementouri, formulare, rezultate) merg pe telefonul aparținătorului.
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
              <select
                id="ap-relation"
                value={relation}
                onChange={(e) => setRelation(e.target.value as Relation | "")}
                className="h-10 w-full border border-border bg-background px-3 text-sm"
              >
                <option value="">Alegeți…</option>
                <option value="mamă">Mamă</option>
                <option value="tată">Tată</option>
                <option value="tutore">Tutore</option>
              </select>
            </NMField>
            <NMField label="Telefon" htmlFor="ap-phone">
              <NMInput id="ap-phone" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="off" />
            </NMField>
          </div>
          <NMDialogFooter>
            <NMButton type="submit" disabled={pending}>
              {pending ? "Se salvează…" : "Salvează"}
            </NMButton>
          </NMDialogFooter>
        </form>
      </NMDialogContent>
    </NMDialog>
  );
}
