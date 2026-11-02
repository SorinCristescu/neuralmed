"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { NMButton } from "@/components/nm/button";
import type { BookingPerson, BookingVisitType } from "@/features/portal/server/booking";
import { bookMyAppointment, getBookingHours, saveMyCnp } from "@/features/portal/server/booking-actions";
import { byDay, type MoveDay } from "@/features/schedule/move-days";
import { TELECONSULT_INFO_VERSION, teleconsultInfo } from "@/features/telemedicine/info-text";

// «Programare nouă» (ticket #87): for whom, at which Cabinet, which visit
// type (only those the Cabinet allows online), with which Medic, then a free
// hour. Each step shows only when it has a choice to make; a single option is
// taken for the patient. «Da, programez» is the only press that books.
//
// Teleconsultații (#252, Q-B1): where a Cabinet offers them, «La cabinet /
// Teleconsultație» comes after the Cabinet. A Teleconsultație needs the CNP
// once, and the HG 1133 information accepted (with the separate, optional
// scribe agreement, Q-B3) before booking.

type Mode = BookingVisitType["modality"];
const MODES: { id: Mode; label: string }[] = [
  { id: "office", label: "La cabinet" },
  { id: "video", label: "Teleconsultație (video)" },
];
const lei = (cents: number) => `${(cents / 100).toLocaleString("ro-RO", { maximumFractionDigits: 2 })} lei`;

const daysOf = (hours: string[]): MoveDay[] => byDay(hours.map((h) => ({ startsAt: new Date(h) })));

function Choice<T extends { id: string }>({
  title,
  options,
  value,
  label,
  onPick,
}: {
  title: string;
  options: T[];
  value: string | null;
  label: (o: T) => React.ReactNode;
  onPick: (id: string) => void;
}) {
  if (options.length < 2) return null;
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-2 font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">{title}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <NMButton
            key={o.id}
            type="button"
            size="sm"
            variant={o.id === value ? "primary" : "ghost"}
            aria-pressed={o.id === value}
            onClick={() => onPick(o.id)}
          >
            {label(o)}
          </NMButton>
        ))}
      </div>
    </fieldset>
  );
}

const only = <T extends { id: string }>(list: T[] | undefined) => (list && list.length === 1 ? list[0].id : null);

const modesOf = (c: BookingPerson["practices"][number] | undefined): Mode[] =>
  MODES.map((m) => m.id).filter((m) => c?.visitTypes.some((t) => t.modality === m));

export function NewAppointment({ people, initialMode }: { people: BookingPerson[]; initialMode?: Mode }) {
  const router = useRouter();
  const [personId, setPersonId] = React.useState<string | null>(only(people));
  const person = people.find((p) => p.id === personId);
  const [practiceId, setPracticeId] = React.useState<string | null>(only(person?.practices));
  const practice = person?.practices.find((c) => c.id === practiceId);
  const firstMode = (c: typeof practice): Mode | null => {
    const modes = modesOf(c);
    if (modes.length === 1) return modes[0];
    return initialMode && modes.includes(initialMode) ? initialMode : null;
  };
  const [mode, setMode] = React.useState<Mode | null>(firstMode(practice));
  const types = practice?.visitTypes.filter((t) => t.modality === mode) ?? [];
  const [visitTypeId, setVisitTypeId] = React.useState<string | null>(only(types));
  const visitType = types.find((t) => t.id === visitTypeId);
  const video = visitType?.modality === "video";
  const [physicianId, setPhysicianId] = React.useState<string | null>(only(visitType?.physicians));
  const physician = visitType?.physicians.find((d) => d.id === physicianId);

  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  // A Teleconsultație: the CNP saved here, the information accepted, the scribe decision.
  const [cnpSaved, setCnpSaved] = React.useState<Set<string>>(new Set());
  const [accepted, setAccepted] = React.useState(false);
  const [scribe, setScribe] = React.useState(false);
  const needsCnp = Boolean(video && person?.needsCnp && !cnpSaved.has(person.id));

  // Each choice resets the ones after it, taking a single option by itself.
  const pickPerson = (id: string) => {
    setError(null);
    const p = people.find((x) => x.id === id);
    setPersonId(id);
    pickPractice(only(p?.practices), p);
  };
  const pickPractice = (id: string | null, p = person) => {
    const c = p?.practices.find((x) => x.id === id);
    setPracticeId(id);
    pickMode(firstMode(c), c);
  };
  const pickMode = (m: Mode | null, c = practice) => {
    setMode(m);
    pickVisitType(only(c?.visitTypes.filter((t) => t.modality === m)), c);
  };
  const pickVisitType = (id: string | null, c = practice) => {
    const t = c?.visitTypes.find((x) => x.id === id);
    setVisitTypeId(id);
    setPhysicianId(only(t?.physicians));
    setAccepted(false);
    setScribe(false);
  };
  const pickPhysician = (id: string) => {
    setError(null);
    setPhysicianId(id);
  };

  const choice = person && practice && visitType && physician
    ? { patientId: person.id, practiceId: practice.id, visitTypeId: visitType.id, physicianId: physician.id }
    : null;
  const key = choice ? `${choice.patientId}/${choice.practiceId}/${choice.visitTypeId}/${choice.physicianId}` : null;

  // The hours, the day and the hour picked belong to one choice: kept with
  // its key, so a new choice starts clean without resetting anything.
  const [hours, setHours] = React.useState<{ key: string; days: MoveDay[] } | null>(null);
  const [at, setAt] = React.useState<{ key: string; dayId: string | null; picked: string | null } | null>(null);
  const days = hours && hours.key === key ? hours.days : null;
  const dayId = at && at.key === key ? at.dayId : null;
  const picked = at && at.key === key ? at.picked : null;
  const setDayId = (id: string) => key && setAt({ key, dayId: id, picked: null });
  const setPicked = (startsAt: string | null) => key && setAt({ key, dayId: day?.id ?? null, picked: startsAt });

  const load = React.useCallback(async (c: NonNullable<typeof choice>, k: string) => {
    const res = await getBookingHours(c);
    setHours({ key: k, days: res.ok ? daysOf(res.hours) : [] });
  }, []);

  React.useEffect(() => {
    if (!choice || !key) return;
    let live = true;
    void getBookingHours(choice).then((res) => {
      if (live) setHours({ key, days: res.ok ? daysOf(res.hours) : [] });
    });
    return () => {
      live = false;
    };
    // `key` names the choice; the object itself is rebuilt every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const day = days?.find((d) => d.id === dayId) ?? days?.[0];
  const pickedTime = day?.times.find((t) => t.startsAt === picked);

  async function book() {
    if (!choice || !picked || !key) return;
    setBusy(true);
    setError(null);
    try {
      const res = await bookMyAppointment({
        ...choice,
        startsAt: picked,
        ...(video ? { acceptance: { infoVersion: TELECONSULT_INFO_VERSION, scribeConsent: scribe } } : {}),
      });
      if (res.ok) {
        router.push(`/portal/programari/${res.appointmentId}?noua=1`);
        return;
      }
      setError(
        res.reason === "unavailable"
          ? "Ora aleasă tocmai a fost ocupată. Alegeți altă oră."
          : res.reason === "consent"
            ? "Citiți informațiile și bifați acordul pentru teleconsultație."
            : res.reason === "identity"
              ? "Pentru o teleconsultație, completați întâi CNP-ul."
              : "Programarea nu se mai poate face de aici. Sunați la cabinet.",
      );
      setPicked(null);
      if (key) await load(choice, key);
    } catch {
      setError("Nu am putut salva. Încercați din nou.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6" data-doc="programare-noua-portal">
      <Choice title="Pentru cine" options={people} value={personId} label={(p) => p.fullName} onPick={pickPerson} />
      {person && <Choice title="Cabinetul" options={person.practices} value={practiceId} label={(c) => c.name} onPick={(id) => pickPractice(id)} />}
      {practice && (
        <Choice
          title="Cum"
          options={MODES.filter((m) => modesOf(practice).includes(m.id))}
          value={mode}
          label={(m) => m.label}
          onPick={(id) => pickMode(id as Mode)}
        />
      )}
      {practice && mode === "video" && modesOf(practice).length > 1 && (
        <p className="-mt-3 text-sm text-muted-foreground">Consultație prin video, de acasă, din portal.</p>
      )}
      {practice && (
        <Choice
          title="Tipul vizitei"
          options={types}
          value={visitTypeId}
          label={(t) => (t.modality === "video" ? `${t.name} · ${t.durationMin} min · ${lei(t.priceCents)}` : `${t.name} · ${t.durationMin} min`)}
          onPick={(id) => pickVisitType(id)}
        />
      )}
      {visitType && <Choice title="Medicul" options={visitType.physicians} value={physicianId} label={(d) => d.name} onPick={pickPhysician} />}

      {choice && (
        <p className="text-sm text-muted-foreground">
          {visitType!.name}, cu {physician!.name}, la {practice!.name}
          {people.length > 1 ? `, pentru ${person!.fullName}` : ""}.
        </p>
      )}

      {choice && needsCnp && person && (
        <CnpStep
          patientId={person.id}
          name={person.relation === "self" ? null : person.fullName}
          onSaved={() => setCnpSaved((s) => new Set(s).add(person.id))}
        />
      )}

      {choice && days === null && <p className="font-mono text-xs text-muted-foreground">Se caută orele libere…</p>}
      {choice && days?.length === 0 && (
        <p className="rounded-[var(--r-ctl)] border border-border-muted p-3 text-sm">
          {physician!.name} nu are ore libere în următoarele 4 săptămâni. Sunați la cabinet.
        </p>
      )}

      {day && (
        <>
          <fieldset className="grid gap-2">
            <legend className="mb-2 font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">Ziua</legend>
            <div className="flex flex-wrap gap-2">
              {days!.map((d) => (
                <NMButton
                  key={d.id}
                  type="button"
                  size="sm"
                  variant={d.id === day.id ? "primary" : "ghost"}
                  aria-pressed={d.id === day.id}
                  onClick={() => {
                    setDayId(d.id);
                    setPicked(null);
                  }}
                  disabled={busy}
                >
                  {d.label}
                </NMButton>
              ))}
            </div>
          </fieldset>
          <fieldset className="grid gap-2">
            <legend className="mb-2 font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">Ora</legend>
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
              {day.times.map((t) => (
                <NMButton
                  key={t.startsAt}
                  type="button"
                  size="sm"
                  variant={t.startsAt === picked ? "primary" : "ghost"}
                  aria-pressed={t.startsAt === picked}
                  onClick={() => setPicked(t.startsAt)}
                  disabled={busy}
                >
                  {t.label}
                </NMButton>
              ))}
            </div>
          </fieldset>
        </>
      )}

      {pickedTime && day && video && practice?.teleconsult && physician && (
        <TeleconsultInfo
          cabinetName={practice.name}
          contact={practice.teleconsult.contact}
          support={practice.teleconsult.support}
          doctor={{ name: physician.name, qualification: physician.specialtyName ? `medic, ${physician.specialtyName}` : "medic" }}
          fee={lei(visitType!.priceCents)}
          accepted={accepted}
          onAccepted={setAccepted}
          scribe={scribe}
          onScribe={setScribe}
        />
      )}

      {pickedTime && day && (
        <div className="grid gap-3 rounded-[var(--r-ctl)] border border-primary p-4">
          <p className="text-sm">
            {video
              ? `Faceți programarea la teleconsultație pe ${day.longLabel}, ora ${pickedTime.label}? Primiți confirmarea pe email.`
              : `Faceți programarea pe ${day.longLabel}, ora ${pickedTime.label}? Primiți confirmarea pe email.`}
          </p>
          <div className="grid gap-2 sm:flex sm:flex-wrap">
            <NMButton type="button" onClick={() => void book()} disabled={busy || (video && (!accepted || needsCnp))}>
              {busy ? "Se programează…" : "Da, programez"}
            </NMButton>
            <NMButton type="button" variant="ghost" onClick={() => setPicked(null)} disabled={busy}>
              Altă oră
            </NMButton>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm text-danger-strong">
          {error}
        </p>
      )}
    </div>
  );
}

/** A Teleconsultație needs the CNP once (#252); the birth date comes from it. */
function CnpStep({ patientId, name, onSaved }: { patientId: string; name: string | null; onSaved: () => void }) {
  const [cnp, setCnp] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await saveMyCnp({ patientId, cnp });
      if (r.ok) onSaved();
      else setError(r.message);
    } catch {
      setError("Nu am putut salva. Încercați din nou.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="grid gap-3 rounded-[var(--r-ctl)] border border-border-muted p-4" data-doc="cnp-teleconsultatie">
      <p className="text-sm">
        Pentru o teleconsultație, cabinetul are nevoie de CNP-ul {name ? `lui ${name}` : "dumneavoastră"}. Îl cerem o
        singură dată; data nașterii se completează din el.
      </p>
      <label className="grid gap-1 text-sm">
        <span className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">CNP</span>
        <input
          inputMode="numeric"
          autoComplete="off"
          maxLength={13}
          value={cnp}
          onChange={(e) => setCnp(e.target.value.replace(/\D/g, ""))}
          className="h-11 rounded-[var(--r-ctl)] border border-border bg-background px-3 font-mono text-base tracking-wider"
        />
      </label>
      {error && (
        <p role="alert" className="text-sm text-danger-strong">
          {error}
        </p>
      )}
      <div>
        <NMButton type="submit" size="sm" disabled={busy || cnp.length !== 13}>
          {busy ? "Se salvează…" : "Salvez CNP-ul"}
        </NMButton>
      </div>
    </form>
  );
}

/** The HG 1133 information, the required acceptance and the optional scribe agreement (Q-B2, Q-B3). */
export function TeleconsultInfo({
  cabinetName,
  contact,
  support,
  doctor,
  fee,
  accepted,
  onAccepted,
  scribe,
  onScribe,
}: {
  cabinetName: string;
  contact: string;
  support: string;
  doctor: { name: string; qualification: string };
  fee: string;
  accepted: boolean;
  onAccepted: (v: boolean) => void;
  scribe: boolean;
  onScribe: (v: boolean) => void;
}) {
  const info = teleconsultInfo({ cabinetName, contact, support, doctor, fee });
  const [open, setOpen] = React.useState(false);
  const shown = open ? info : info.filter((s) => s.key === "medic" || s.key === "tarif" || s.key === "limite");
  return (
    <section className="grid gap-3 rounded-[var(--r-ctl)] border border-border-muted p-4" data-doc="informatii-teleconsultatie">
      <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">Înainte să confirmați</h2>
      <dl className="grid gap-2 text-sm">
        {shown.map((s) => (
          <div key={s.key}>
            <dt className="font-medium">{s.title}</dt>
            <dd className="text-muted-foreground">{s.body}</dd>
          </div>
        ))}
      </dl>
      {!open && (
        <button type="button" onClick={() => setOpen(true)} className="justify-self-start text-sm text-primary underline-offset-4 hover:underline">
          Citiți tot: contactul, suportul tehnic, datele, cum decurge
        </button>
      )}
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={accepted} onChange={(e) => onAccepted(e.target.checked)} />
        <span>
          Am citit informațiile și sunt de acord cu teleconsultația. <span className="text-muted-foreground">(obligatoriu)</span>
        </span>
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={scribe} onChange={(e) => onScribe(e.target.checked)} />
        <span>
          Sunt de acord ca asistentul AI al medicului să asculte apelul, pentru notițe. Sunetul nu se păstrează.{" "}
          <span className="text-muted-foreground">(opțional; îl puteți schimba până la apel)</span>
        </span>
      </label>
    </section>
  );
}
