"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";

import { NMButton } from "@/components/nm/button";
import { NMField, NMInput, NMLabel } from "@/components/nm/input";
import {
  NMSelect,
  NMSelectContent,
  NMSelectItem,
  NMSelectTrigger,
  NMSelectValue,
} from "@/components/nm/select";
import {
  completeOnboarding,
  deleteVisitType,
  saveCnas,
  savePhysicianSchedule,
  upsertVisitType,
} from "@/features/onboarding/server/operational";
import { SPECIALTIES, type SpecialtyValue } from "@/features/onboarding/specialties";
import { notify } from "@/lib/toast";

// Operational step (TASK-027): per-physician weekly hours (slot-engine
// input), specialties, visit types with template assignment, CNAS.

const WEEKDAYS = ["Luni", "Marți", "Miercuri", "Joi", "Vineri", "Sâmbătă", "Duminică"];

export type OperationalData = {
  physicians: { id: string; displayName: string; specialty: string | null }[];
  availability: { memberId: string; weekday: number; startTime: string; endTime: string }[];
  visitTypes: {
    id: string;
    name: string;
    specialty: string;
    durationMin: number;
    priceCents: number;
    noteTemplateId: string | null;
    intakeTemplateId: string | null;
  }[];
  templates: { id: string; kind: string; name: string }[];
  cnas: { contracted: boolean; contractNumber: string; cui: string };
};

type DayRow = { enabled: boolean; start: string; end: string };

function PhysicianSchedule({
  physician,
  initialHours,
}: {
  physician: OperationalData["physicians"][number];
  initialHours: { weekday: number; startTime: string; endTime: string }[];
}) {
  const [specialty, setSpecialty] = React.useState<SpecialtyValue>(
    (SPECIALTIES.find((s) => s.value === physician.specialty)?.value ??
      "cardiologie") as SpecialtyValue,
  );
  const [days, setDays] = React.useState<DayRow[]>(() =>
    WEEKDAYS.map((_, weekday) => {
      const row = initialHours.find((h) => h.weekday === weekday);
      return row
        ? { enabled: true, start: row.startTime, end: row.endTime }
        : { enabled: weekday < 5, start: "09:00", end: "17:00" };
    }),
  );
  const [pending, setPending] = React.useState(false);
  const [saved, setSaved] = React.useState(initialHours.length > 0);

  function patch(i: number, p: Partial<DayRow>) {
    setDays((d) => d.map((row, j) => (j === i ? { ...row, ...p } : row)));
    setSaved(false);
  }

  async function handleSave() {
    if (pending) return;
    setPending(true);
    try {
      const result = await savePhysicianSchedule({
        memberId: physician.id,
        specialty,
        hours: days
          .map((d, weekday) => ({ ...d, weekday }))
          .filter((d) => d.enabled)
          .map((d) => ({ weekday: d.weekday, startTime: d.start, endTime: d.end })),
      });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      setSaved(true);
      notify.success(`Programul pentru ${physician.displayName} a fost salvat.`);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid gap-3 border border-border-muted p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-mono text-sm font-medium">{physician.displayName}</p>
        <NMSelect value={specialty} onValueChange={(v) => { setSpecialty(v as SpecialtyValue); setSaved(false); }}>
          <NMSelectTrigger aria-label="Specialitate" className="w-56 py-2 text-xs">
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

      <div className="grid gap-1.5">
        {WEEKDAYS.map((label, i) => (
          <div key={label} className="flex items-center gap-3">
            <label className="flex w-24 cursor-pointer items-center gap-2 font-mono text-xs uppercase tracking-[0.04em]">
              <input
                type="checkbox"
                checked={days[i].enabled}
                onChange={(e) => patch(i, { enabled: e.target.checked })}
                className="size-3.5 accent-primary"
              />
              {label}
            </label>
            {days[i].enabled ? (
              <span className="flex items-center gap-2">
                <NMInput
                  type="time"
                  aria-label={`${label} — de la`}
                  value={days[i].start}
                  onChange={(e) => patch(i, { start: e.target.value })}
                  className="w-28 px-2 py-1.5 text-xs"
                />
                <span className="text-faint">–</span>
                <NMInput
                  type="time"
                  aria-label={`${label} — până la`}
                  value={days[i].end}
                  onChange={(e) => patch(i, { end: e.target.value })}
                  className="w-28 px-2 py-1.5 text-xs"
                />
              </span>
            ) : (
              <span className="font-mono text-xs text-faint">liber</span>
            )}
          </div>
        ))}
      </div>

      <div>
        <NMButton type="button" size="sm" variant={saved ? "ghost" : "primary"} disabled={pending} onClick={handleSave}>
          {pending ? "Se salvează…" : saved ? "✓ Salvat" : "Salvează programul"}
        </NMButton>
      </div>
    </div>
  );
}

function TemplateSelect({
  id,
  label,
  value,
  templates,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  templates: { id: string; name: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <div className="grid gap-2">
      <NMLabel htmlFor={id}>{label}</NMLabel>
      <NMSelect value={value} onValueChange={onChange}>
        <NMSelectTrigger id={id} aria-label={label}>
          <NMSelectValue />
        </NMSelectTrigger>
        <NMSelectContent>
          <NMSelectItem value="none">— fără —</NMSelectItem>
          {templates.map((t) => (
            <NMSelectItem key={t.id} value={t.id}>
              {t.name}
            </NMSelectItem>
          ))}
        </NMSelectContent>
      </NMSelect>
    </div>
  );
}

export function OperationalStep({
  data,
  onDone,
  onBack,
}: {
  data: OperationalData;
  // "billing" → the card step comes next; "active" → no card step here
  // (billing not configured outside production).
  onDone: (state: "billing" | "active") => void;
  onBack: () => void;
}) {
  const router = useRouter();
  const [pending, setPending] = React.useState(false);

  // Visit-type add form.
  const [vtName, setVtName] = React.useState("");
  const [vtSpecialty, setVtSpecialty] = React.useState<SpecialtyValue>("cardiologie");
  const [vtDuration, setVtDuration] = React.useState("30");
  const [vtPrice, setVtPrice] = React.useState("250");
  const [vtNote, setVtNote] = React.useState("none");
  const [vtIntake, setVtIntake] = React.useState("none");

  // CNAS.
  const [cnas, setCnas] = React.useState(data.cnas.contracted);
  const [cnasNo, setCnasNo] = React.useState(data.cnas.contractNumber);
  const [cui, setCui] = React.useState(data.cnas.cui);

  const noteTemplates = data.templates.filter((t) => t.kind === "clinical_note");
  const intakeTemplates = data.templates.filter((t) => t.kind === "previsit_intake");

  async function handleAddVisitType(e: React.FormEvent) {
    e.preventDefault();
    if (pending) return;
    setPending(true);
    try {
      const result = await upsertVisitType({
        name: vtName,
        specialty: vtSpecialty,
        durationMin: Number(vtDuration) || 30,
        priceCents: Math.round((Number(vtPrice.replace(",", ".")) || 0) * 100),
        noteTemplateId: vtNote === "none" ? null : vtNote,
        intakeTemplateId: vtIntake === "none" ? null : vtIntake,
      });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      notify.success("Tipul de vizită a fost adăugat.");
      setVtName("");
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  async function handleFinish() {
    if (pending) return;
    setPending(true);
    try {
      const cnasResult = await saveCnas({
        contracted: cnas,
        contractNumber: cnasNo,
        cui,
      });
      if (!cnasResult.ok) {
        notify.error(cnasResult.error.message);
        return;
      }
      const result = await completeOnboarding();
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      if (result.data.state === "active") notify.success("Cabinetul este activ!");
      onDone(result.data.state);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid max-w-2xl gap-8">
      <section className="grid gap-3">
        <NMLabel>Programul fiecărui medic</NMLabel>
        {data.physicians.map((p) => (
          <PhysicianSchedule
            key={p.id}
            physician={p}
            initialHours={data.availability.filter((a) => a.memberId === p.id)}
          />
        ))}
      </section>

      <section className="grid gap-3 border-t border-border-muted pt-6">
        <NMLabel>Tipuri de vizită</NMLabel>
        {data.visitTypes.length > 0 && (
          <ul className="grid gap-1.5">
            {data.visitTypes.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3">
                <span className="min-w-0 truncate font-mono text-sm">
                  {t.name}
                  <span className="text-muted-foreground">
                    {" "}
                    · {SPECIALTIES.find((s) => s.value === t.specialty)?.label ?? t.specialty} ·{" "}
                    {t.durationMin} min · {(t.priceCents / 100).toFixed(0)} RON
                  </span>
                </span>
                <button
                  type="button"
                  aria-label={`Șterge ${t.name}`}
                  onClick={async () => {
                    const result = await deleteVisitType({ id: t.id });
                    if (!result.ok) notify.error(result.error.message);
                    else router.refresh();
                  }}
                  className="shrink-0 text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}

        <form onSubmit={handleAddVisitType} className="grid gap-3 border border-dashed border-border-muted p-4">
          <NMField label="Denumire" htmlFor="vt-name">
            <NMInput
              id="vt-name"
              placeholder="ex. Consultație cardiologie inițială"
              value={vtName}
              onChange={(e) => setVtName(e.target.value)}
            />
          </NMField>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="grid gap-2">
              <NMLabel htmlFor="vt-specialty">Specialitate</NMLabel>
              <NMSelect value={vtSpecialty} onValueChange={(v) => setVtSpecialty(v as SpecialtyValue)}>
                <NMSelectTrigger id="vt-specialty" aria-label="Specialitate">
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
            <NMField label="Durată (min)" htmlFor="vt-duration">
              <NMInput
                id="vt-duration"
                inputMode="numeric"
                value={vtDuration}
                onChange={(e) => setVtDuration(e.target.value)}
              />
            </NMField>
            <NMField label="Preț (RON)" htmlFor="vt-price">
              <NMInput
                id="vt-price"
                inputMode="decimal"
                value={vtPrice}
                onChange={(e) => setVtPrice(e.target.value)}
              />
            </NMField>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TemplateSelect
              id="vt-note"
              label="Șablon notă clinică"
              value={vtNote}
              templates={noteTemplates}
              onChange={setVtNote}
            />
            <TemplateSelect
              id="vt-intake"
              label="Chestionar pre-consult"
              value={vtIntake}
              templates={intakeTemplates}
              onChange={setVtIntake}
            />
          </div>
          <div>
            <NMButton type="submit" variant="ghost" size="sm" disabled={pending || !vtName.trim()}>
              <Plus aria-hidden /> Adaugă tipul de vizită
            </NMButton>
          </div>
        </form>
      </section>

      <section className="grid gap-3 border-t border-border-muted pt-6">
        <label className="flex w-fit cursor-pointer items-center gap-2 font-mono text-xs font-medium uppercase tracking-[0.04em]">
          <input
            type="checkbox"
            checked={cnas}
            onChange={(e) => setCnas(e.target.checked)}
            className="size-4 accent-primary"
          />
          Cabinet în contract cu CNAS
        </label>
        {cnas && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <NMField label="Număr contract" htmlFor="cnas-no">
              <NMInput id="cnas-no" value={cnasNo} onChange={(e) => setCnasNo(e.target.value)} />
            </NMField>
            <NMField label="CUI" htmlFor="cnas-cui">
              <NMInput id="cnas-cui" value={cui} onChange={(e) => setCui(e.target.value)} />
            </NMField>
          </div>
        )}
      </section>

      <div className="border-t border-border-muted pt-4">
        <div className="flex flex-wrap items-center gap-3">
          <NMButton type="button" variant="ghost" size="sm" onClick={onBack}>
            <ArrowLeft aria-hidden /> Înapoi
          </NMButton>
          <NMButton type="button" disabled={pending} onClick={handleFinish}>
            {pending ? "Se salvează…" : "Continuă"}
          </NMButton>
        </div>
        <p className="mt-2 font-mono text-xs text-faint">
          Necesare: program salvat pentru fiecare medic și cel puțin un tip de
          vizită.
        </p>
      </div>
    </div>
  );
}
