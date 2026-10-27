"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { NMButton } from "@/components/nm/button";
import type { BookingPerson } from "@/features/portal/server/booking";
import { bookMyAppointment, getBookingHours } from "@/features/portal/server/booking-actions";
import { byDay, type MoveDay } from "@/features/schedule/move-days";

// «Programare nouă» (ticket #87): for whom, at which Cabinet, which visit
// type (only those the Cabinet allows online), with which Medic, then a free
// hour. Each step shows only when it has a choice to make; a single option is
// taken for the patient. «Da, programez» is the only press that books.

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

export function NewAppointment({ people }: { people: BookingPerson[] }) {
  const router = useRouter();
  const [personId, setPersonId] = React.useState<string | null>(only(people));
  const person = people.find((p) => p.id === personId);
  const [practiceId, setPracticeId] = React.useState<string | null>(only(person?.practices));
  const practice = person?.practices.find((c) => c.id === practiceId);
  const [visitTypeId, setVisitTypeId] = React.useState<string | null>(only(practice?.visitTypes));
  const visitType = practice?.visitTypes.find((t) => t.id === visitTypeId);
  const [physicianId, setPhysicianId] = React.useState<string | null>(only(visitType?.physicians));
  const physician = visitType?.physicians.find((d) => d.id === physicianId);

  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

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
    pickVisitType(only(c?.visitTypes), c);
  };
  const pickVisitType = (id: string | null, c = practice) => {
    const t = c?.visitTypes.find((x) => x.id === id);
    setVisitTypeId(id);
    setPhysicianId(only(t?.physicians));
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
      const res = await bookMyAppointment({ ...choice, startsAt: picked });
      if (res.ok) {
        router.push(`/portal/programari/${res.appointmentId}?noua=1`);
        return;
      }
      setError(
        res.reason === "unavailable"
          ? "Ora aleasă tocmai a fost ocupată. Alegeți altă oră."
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
          title="Tipul vizitei"
          options={practice.visitTypes}
          value={visitTypeId}
          label={(t) => `${t.name} · ${t.durationMin} min`}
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

      {pickedTime && day && (
        <div className="grid gap-3 rounded-[var(--r-ctl)] border border-primary p-4">
          <p className="text-sm">
            Faceți programarea pe {day.longLabel}, ora {pickedTime.label}? Primiți confirmarea pe email.
          </p>
          <div className="grid gap-2 sm:flex sm:flex-wrap">
            <NMButton type="button" onClick={() => void book()} disabled={busy}>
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
