"use client";

import * as React from "react";
import Link from "next/link";

import { NMButton } from "@/components/nm/button";
import { NMConfirmDialog } from "@/components/nm/confirm-dialog";
import { NMField, NMTextarea } from "@/components/nm/input";
import { NMSelect, NMSelectContent, NMSelectItem, NMSelectTrigger, NMSelectValue } from "@/components/nm/select";
import { NMSwitch } from "@/components/nm/switch";
import { teleconsultInfo } from "@/features/telemedicine/info-text";
import type { Modality, SetupDoctorRow, TelemedicineSetup } from "@/features/telemedicine/server/setup";
import {
  disableTelemedicine,
  enableTelemedicine,
  getTelemedicineSetup,
  saveTelemedicineTexts,
  setDoctorTeleconsult,
  setIntervalModality,
} from "@/features/telemedicine/server/setupActions";
import type { StepKey, StepStatus } from "@/features/telemedicine/setup";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

// Organizație › Teleconsultații (docs/plans/telemedicina.md, #251): a list of
// steps with progress (Q-A2). The admin turns telemedicine on alone, with the
// declaration (Q-A1), picks the eligible doctors (Q-A6), marks video hours
// (Q-A3) and confirms the texts patients read (Q-A8). Video visit types are
// made in Prețuri; this tab only shows them and sends there.

const STEP_TITLE: Record<StepKey, string> = {
  pornire: "Pornirea",
  specialitati: "Specialități eligibile",
  medici: "Medicii",
  tipuri: "Tipuri video și prețuri",
  program: "Programul video",
  texte: "Textele pentru pacient",
  apel_test: "Apelul de test",
  plata: "Plata online",
};

const WEEKDAY = ["Luni", "Marți", "Miercuri", "Joi", "Vineri", "Sâmbătă", "Duminică"];
const MODALITY_LABEL: Record<Modality, string> = { office: "La cabinet", video: "Video", both: "Ambele" };

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("ro-RO", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Bucharest" });
const fmtLei = (cents: number) => `${(cents / 100).toLocaleString("ro-RO", { maximumFractionDigits: 2 })} lei`;

export function TelemedicinePanel({ onOpenTab }: { onOpenTab: (tab: "preturi") => void }) {
  const [setup, setSetup] = React.useState<TelemedicineSetup | null | undefined>(undefined);

  const load = React.useCallback(async () => {
    try {
      setSetup(await getTelemedicineSetup());
    } catch {
      setSetup(null);
    }
  }, []);

  React.useEffect(() => {
    // setState runs after the await inside `load`; see KioskDevicesCard.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  if (setup === undefined) return <p className="text-sm text-muted-foreground">Se încarcă…</p>;
  if (setup === null) {
    return <p className="text-sm text-muted-foreground">Doar administratorul cabinetului configurează telemedicina.</p>;
  }

  const status = Object.fromEntries(setup.steps.map((s) => [s.key, s.status])) as Record<StepKey, StepStatus>;
  const missing = setup.steps.filter((s) => s.status === "todo").map((s) => STEP_TITLE[s.key].toLowerCase());
  const pct = Math.round((setup.progress.done / setup.progress.total) * 100);

  return (
    <div className="grid max-w-3xl gap-6">
      <header className="grid gap-3">
        <p className="text-sm text-muted-foreground">
          Teleconsultații video din Portalul pacientului, cu Fișa deschisă lângă apel. Parcurgeți pașii în ce ordine
          vreți; fiecare arată ce lipsește.
        </p>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">Pregătire</p>
            <p className="font-mono text-sm font-medium">
              {setup.progress.done} din {setup.progress.total} pași
            </p>
          </div>
          <span
            data-doc="stare-portal"
            className={cn(
              "inline-flex h-6 items-center border px-2 font-mono text-[10px] uppercase tracking-[0.04em]",
              setup.visible
                ? "border-success bg-success-soft text-foreground"
                : "border-border-muted bg-surface-card text-muted-foreground",
            )}
          >
            {setup.visible ? "Vizibil în portal" : "Încă nu e vizibil în portal"}
          </span>
        </div>
        <div className="h-1.5 bg-surface-deep" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Pregătire">
          <div className="h-full bg-primary transition-[width] duration-300" style={{ width: `${pct}%` }} />
        </div>
      </header>

      <ol className="grid">
        <Step n={1} k="pornire" status={status.pornire}>
          <StartStep setup={setup} onChanged={load} />
        </Step>
        <Step n={2} k="specialitati" status={status.specialitati}>
          <SpecialtiesStep doctors={setup.doctors} />
        </Step>
        <Step n={3} k="medici" status={status.medici}>
          <DoctorsStep doctors={setup.doctors} enabled={setup.enabled} onChanged={load} />
        </Step>
        <Step n={4} k="tipuri" status={status.tipuri}>
          <VideoTypesStep types={setup.videoTypes} onOpenPrices={() => onOpenTab("preturi")} />
        </Step>
        <Step n={5} k="program" status={status.program}>
          <ScheduleStep doctors={setup.doctors.filter((d) => d.eligible && d.picked)} onChanged={load} />
        </Step>
        <Step n={6} k="texte" status={status.texte}>
          <TextsStep setup={setup} onChanged={load} />
        </Step>
        <Step n={7} k="apel_test" status={status.apel_test}>
          <TestCallStep doctors={setup.doctors.filter((d) => d.eligible && d.picked)} />
        </Step>
        <Step n={8} k="plata" status={status.plata} last>
          <p className="text-sm text-muted-foreground">
            Conectarea contului Stripe al cabinetului, ca pacienții să plătească în portal. Vine într-o etapă următoare.
          </p>
        </Step>
      </ol>

      <p className="border-t border-border-muted pt-4 text-sm text-muted-foreground">
        {setup.visible
          ? "Pacienții văd „Teleconsultație” în portal pentru medicii gata."
          : `Pacienții văd „Teleconsultație” în portal după ce sunt gata: ${missing.join(", ")}.`}
      </p>
    </div>
  );
}

function Step({
  n,
  k,
  status,
  last,
  children,
}: {
  n: number;
  k: StepKey;
  status: StepStatus;
  last?: boolean;
  children: React.ReactNode;
}) {
  const label =
    status === "done" ? "Gata" : status === "blocked" ? "În curând" : status === "later" ? "Faza B" : "De făcut";
  return (
    <li
      data-doc={`pas-${k}`}
      className={cn("grid grid-cols-[28px_minmax(0,1fr)] gap-4 py-5", !last && "border-b border-dashed border-border-muted")}
    >
      <span
        aria-hidden
        className={cn(
          "grid size-7 place-items-center border font-mono text-xs",
          status === "done" && "border-success bg-success text-white",
          status === "todo" && "border-border",
          (status === "blocked" || status === "later") && "border-border-muted text-faint",
        )}
      >
        {status === "done" ? "✓" : status === "later" ? "B" : n}
      </span>
      <div className="grid min-w-0 gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className={cn("font-heading text-base font-semibold", status === "later" && "text-muted-foreground")}>
            {STEP_TITLE[k]}
          </h3>
          <span className="font-mono text-[10px] uppercase tracking-[0.04em] text-muted-foreground">{label}</span>
        </div>
        {children}
      </div>
    </li>
  );
}

function StartStep({ setup, onChanged }: { setup: TelemedicineSetup; onChanged: () => Promise<void> }) {
  const [declared, setDeclared] = React.useState(false);
  const [pending, setPending] = React.useState(false);
  const [confirmOff, setConfirmOff] = React.useState(false);

  async function start() {
    setPending(true);
    try {
      const r = await enableTelemedicine({ declared });
      if (!r.ok) {
        notify.error(r.message);
        return;
      }
      notify.success("Telemedicina este pornită.");
      await onChanged();
    } catch {
      notify.error("Nu s-a putut porni. Verificați conexiunea.");
    } finally {
      setPending(false);
    }
  }

  if (setup.enabled) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm">
          Pornită{setup.enabledByName ? ` de ${setup.enabledByName}` : ""}
          {setup.enabledAt ? ` pe ${fmtDate(setup.enabledAt)}` : ""}.
        </p>
        <NMButton type="button" variant="ghost" size="sm" onClick={() => setConfirmOff(true)} hint="Pacienții nu mai pot programa Teleconsultații noi">
          Oprește telemedicina
        </NMButton>
        <NMConfirmDialog
          open={confirmOff}
          onOpenChange={setConfirmOff}
          title="Opriți telemedicina?"
          description="Pacienții nu mai pot programa Teleconsultații noi. Medicii aleși, programul video și textele rămân, pentru o repornire."
          confirmLabel="Oprește"
          pendingLabel="Se oprește…"
          tone="danger"
          onConfirm={async () => {
            const r = await disableTelemedicine();
            if (!r.ok) {
              notify.error(r.message);
              return;
            }
            setConfirmOff(false);
            notify.success("Telemedicina este oprită.");
            await onChanged();
          }}
        />
      </div>
    );
  }

  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground">
        Pornirea e gratuită și nu are nevoie de aprobare. Legea permite teleconsultații doar unităților medicale
        autorizate.
      </p>
      <label className="flex items-start gap-2 text-sm" data-doc="declaratie-unitate">
        <input
          type="checkbox"
          className="mt-0.5 size-4 accent-primary"
          checked={declared}
          onChange={(e) => setDeclared(e.target.checked)}
        />
        <span>Declar pe propria răspundere că {setup.cabinetName} este unitate medicală autorizată.</span>
      </label>
      <div>
        <NMButton type="button" size="sm" disabled={!declared || pending} onClick={() => void start()} hint="Pornește telemedicina pentru cabinet">
          {pending ? "Se pornește…" : "Pornește telemedicina"}
        </NMButton>
      </div>
    </div>
  );
}

function SpecialtiesStep({ doctors }: { doctors: SetupDoctorRow[] }) {
  const eligible = [...new Set(doctors.filter((d) => d.eligible).map((d) => d.specialtyName ?? ""))].filter(Boolean);
  if (doctors.length === 0) {
    return <p className="text-sm text-muted-foreground">Cabinetul nu are încă medici. Îi invitați din Membri.</p>;
  }
  return (
    <div className="grid gap-2">
      <p className="text-sm text-muted-foreground">
        Teleconsultațiile se pot oferi doar în specialitățile din HG 1133/2022.{" "}
        {eligible.length > 0
          ? `Medicii cabinetului acoperă ${eligible.length === 1 ? "o specialitate eligibilă" : `${eligible.length} specialități eligibile`}:`
          : "Niciun medic al cabinetului nu are o specialitate eligibilă."}
      </p>
      {eligible.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {eligible.map((name) => (
            <li key={name} className="border border-border-muted bg-surface-card px-2 py-0.5 font-mono text-xs">
              {name}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function DoctorsStep({
  doctors,
  enabled,
  onChanged,
}: {
  doctors: SetupDoctorRow[];
  enabled: boolean;
  onChanged: () => Promise<void>;
}) {
  if (doctors.length === 0) return <p className="text-sm text-muted-foreground">Niciun medic în cabinet.</p>;
  return (
    <div className="grid gap-2">
      {!enabled && <p className="text-sm text-muted-foreground">Alegeți medicii după ce porniți telemedicina.</p>}
      <ul className="grid border border-border-muted">
        {doctors.map((d) => (
          <li key={d.memberId} className="flex items-center justify-between gap-3 border-b border-dashed border-border-muted px-3 py-2.5 last:border-b-0">
            <div className={cn("min-w-0", !d.eligible && "text-muted-foreground")}>
              <p className="truncate font-mono text-sm">{d.name}</p>
              <p className="font-mono text-[11px] text-muted-foreground">
                {d.eligible
                  ? `${d.specialtyName ?? ""}${d.picked ? (d.testPassedAt ? " · apel de test făcut" : " · fără apel de test") : ""}`
                  : d.reason}
              </p>
            </div>
            <DoctorSwitch doctor={d} disabled={!enabled || !d.eligible} onChanged={onChanged} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function DoctorSwitch({
  doctor,
  disabled,
  onChanged,
}: {
  doctor: SetupDoctorRow;
  disabled: boolean;
  onChanged: () => Promise<void>;
}) {
  const [on, setOn] = React.useState(doctor.picked);
  const [pending, setPending] = React.useState(false);

  async function change(next: boolean) {
    setOn(next);
    setPending(true);
    try {
      const r = await setDoctorTeleconsult({ memberId: doctor.memberId, picked: next });
      if (!r.ok) {
        setOn(!next);
        notify.error(r.message);
        return;
      }
      notify.success(`${doctor.name}: ${next ? "oferă" : "nu mai oferă"} Teleconsultații.`);
      await onChanged();
    } catch {
      setOn(!next);
      notify.error("Nu s-a putut salva. Verificați conexiunea.");
    } finally {
      setPending(false);
    }
  }

  return (
    <NMSwitch
      checked={on}
      disabled={disabled || pending}
      onCheckedChange={(next) => void change(next)}
      aria-label={`Teleconsultații — ${doctor.name}`}
    />
  );
}

function VideoTypesStep({
  types,
  onOpenPrices,
}: {
  types: TelemedicineSetup["videoTypes"];
  onOpenPrices: () => void;
}) {
  return (
    <div className="grid gap-3">
      {types.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Niciun tip de vizită video. Îl creați în Prețuri, cu bifa „Teleconsultație (video)”, prețul și durata lui.
        </p>
      ) : (
        <ul className="grid border border-border-muted">
          {types.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-3 border-b border-dashed border-border-muted px-3 py-2.5 font-mono text-sm last:border-b-0">
              <span className="min-w-0 truncate">{t.name}</span>
              <span className="shrink-0 tabular-nums text-muted-foreground">
                {t.durationMin} min · {fmtLei(t.priceCents)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div>
        <NMButton type="button" variant="ghost" size="sm" onClick={onOpenPrices} hint="Tipurile de vizită, cu durata și prețul lor">
          {types.length === 0 ? "Adaugă în Prețuri" : "Modifică în Prețuri"}
        </NMButton>
      </div>
    </div>
  );
}

function ScheduleStep({ doctors, onChanged }: { doctors: SetupDoctorRow[]; onChanged: () => Promise<void> }) {
  if (doctors.length === 0) {
    return <p className="text-sm text-muted-foreground">Alegeți întâi medicii (pasul 3).</p>;
  }
  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">
        Pentru fiecare interval din programul medicului: la cabinet, video sau ambele. Pacienții văd la Teleconsultații
        doar orele Video și Ambele.
      </p>
      {doctors.map((d) => (
        <div key={d.memberId} className="grid gap-2">
          <p className="font-mono text-sm font-medium">{d.name}</p>
          {d.hours.length === 0 ? (
            <p className="text-sm text-muted-foreground">Medicul nu are încă un program de lucru.</p>
          ) : (
            <ul className="grid border border-border-muted">
              {d.hours.map((h) => (
                <li key={h.id} className="flex items-center justify-between gap-3 border-b border-dashed border-border-muted px-3 py-2 last:border-b-0">
                  <span className="font-mono text-sm tabular-nums">
                    {WEEKDAY[h.weekday]} · {h.startTime}–{h.endTime}
                  </span>
                  <IntervalSelect interval={h} doctor={d.name} onChanged={onChanged} />
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}

function IntervalSelect({
  interval,
  doctor,
  onChanged,
}: {
  interval: SetupDoctorRow["hours"][number];
  doctor: string;
  onChanged: () => Promise<void>;
}) {
  const [value, setValue] = React.useState<Modality>(interval.modality);
  const [pending, setPending] = React.useState(false);

  async function change(next: Modality) {
    const prev = value;
    setValue(next);
    setPending(true);
    try {
      const r = await setIntervalModality({ availabilityId: interval.id, modality: next });
      if (!r.ok) {
        setValue(prev);
        notify.error(r.message);
        return;
      }
      await onChanged();
    } catch {
      setValue(prev);
      notify.error("Nu s-a putut salva. Verificați conexiunea.");
    } finally {
      setPending(false);
    }
  }

  return (
    <NMSelect value={value} onValueChange={(v) => void change(v as Modality)} disabled={pending}>
      <NMSelectTrigger
        className="w-36"
        aria-label={`${doctor}, ${WEEKDAY[interval.weekday]} ${interval.startTime}–${interval.endTime}`}
      >
        <NMSelectValue />
      </NMSelectTrigger>
      <NMSelectContent>
        {(Object.keys(MODALITY_LABEL) as Modality[]).map((m) => (
          <NMSelectItem key={m} value={m}>
            {MODALITY_LABEL[m]}
          </NMSelectItem>
        ))}
      </NMSelectContent>
    </NMSelect>
  );
}

function TextsStep({ setup, onChanged }: { setup: TelemedicineSetup; onChanged: () => Promise<void> }) {
  const [contact, setContact] = React.useState(setup.texts.contact || setup.defaults.contact);
  const [support, setSupport] = React.useState(setup.texts.support || setup.defaults.support);
  const [pending, setPending] = React.useState(false);
  const changed = contact !== setup.texts.contact || support !== setup.texts.support;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    try {
      const r = await saveTelemedicineTexts({ contact, support });
      if (!r.ok) {
        notify.error(r.message);
        return;
      }
      notify.success("Textele au fost confirmate.");
      await onChanged();
    } catch {
      notify.error("Nu s-au putut salva. Verificați conexiunea.");
    } finally {
      setPending(false);
    }
  }

  const info = teleconsultInfo({ cabinetName: setup.cabinetName, contact, support });

  return (
    <form onSubmit={save} className="grid gap-3" noValidate>
      <p className="text-sm text-muted-foreground">
        Înainte de programare, pacientul citește informațiile cerute de HG 1133/2022. Textul e al NeuralMed, completat
        cu datele cabinetului; dumneavoastră verificați contactul și suportul tehnic.
      </p>
      <NMField label="Contactul cabinetului" htmlFor="tm-contact" hint="Cum vă găsește pacientul pentru o teleconsultație.">
        <NMTextarea id="tm-contact" rows={2} value={contact} maxLength={300} onChange={(e) => setContact(e.target.value)} />
      </NMField>
      <NMField label="Suport tehnic" htmlFor="tm-support" hint="Cine ajută pacientul când apelul nu merge.">
        <NMTextarea id="tm-support" rows={2} value={support} maxLength={300} onChange={(e) => setSupport(e.target.value)} />
      </NMField>
      <details className="border border-border-muted bg-surface-card px-3 py-2" data-doc="previzualizare-texte">
        <summary className="cursor-pointer font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">
          Ce citește pacientul
        </summary>
        <dl className="mt-3 grid gap-2 text-sm">
          {info.map((s) => (
            <div key={s.key}>
              <dt className="font-medium">{s.title}</dt>
              <dd className="text-muted-foreground">{s.body}</dd>
            </div>
          ))}
        </dl>
      </details>
      <div className="flex flex-wrap items-center gap-3">
        <NMButton type="submit" size="sm" disabled={pending || (!changed && setup.texts.confirmedAt !== null)} hint="Pacienții vor citi aceste texte">
          {pending ? "Se salvează…" : setup.texts.confirmedAt ? "Salvează textele" : "Confirm textele"}
        </NMButton>
        {setup.texts.confirmedAt && !changed && (
          <span className="font-mono text-xs text-muted-foreground">Confirmate pe {fmtDate(setup.texts.confirmedAt)}.</span>
        )}
      </div>
    </form>
  );
}

/** Step 7 (Q-A7): each picked doctor runs the test call once, from their own account. */
function TestCallStep({ doctors }: { doctors: SetupDoctorRow[] }) {
  return (
    <div className="grid gap-3 text-sm">
      <p className="text-muted-foreground">
        Fiecare medic ales face o dată un apel de test, cu un pacient simulat, din contul lui: îndemnul îi apare în Azi.
        Pacienții îl pot programa video abia după aceea.
      </p>
      {doctors.length > 0 && (
        <ul className="grid gap-1" data-doc="medici-apel-test">
          {doctors.map((d) => (
            <li key={d.memberId} className="flex items-center justify-between gap-2 font-mono text-xs">
              <span>{d.name}</span>
              <span className={d.testPassedAt ? "text-success" : "text-muted-foreground"}>
                {d.testPassedAt ? "test făcut" : "fără test"}
              </span>
            </li>
          ))}
        </ul>
      )}
      <Link href="/profile/test-call" className="w-fit text-primary underline-offset-4 hover:underline" data-doc="deschide-apel-test">
        Deschide apelul de test
      </Link>
    </div>
  );
}
