"use client";

// PROTOTYPE (#81), throwaway: the screens every variant shares. The variants
// disagree about navigation and the start screen (variants.tsx); what is
// inside a programare, a formular or the Fișa is the same in all three.

import * as React from "react";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUp,
  Building2,
  CircleCheck,
  CircleDashed,
  CalendarPlus,
  Check,
  Download,
  FileText,
  Info,
  MapPin,
  Phone,
  Share,
  SquarePlus,
  Stethoscope,
} from "lucide-react";

import { NMButton } from "@/components/nm/button";
import { NMInput, NMTextarea } from "@/components/nm/input";
import { NMSwitch } from "@/components/nm/switch";
import { cn } from "@/lib/utils";

import {
  ACCOUNT,
  CABINETS,
  CONSENTS,
  DOCS,
  FOLLOWUPS,
  LABS,
  NOTES,
  PERSONS,
  PRESCRIPTIONS,
  SLOT_DAYS,
  VISIT_TYPES_ONLINE,
  cabinetById,
  personById,
  type Appointment,
  type PersonId,
} from "./data";
import { useStore, useTodo, type Screen } from "./store";
import { Avatar, Badge, Card, Empty, List, Page, PersonChips, Row, Section, Segmented, fam, famInk, famSoft, useShape } from "./ui";

const STATUS: Record<Appointment["status"], { label: string; tone: "primary" | "success" | "muted" | "danger" }> = {
  booked: { label: "De confirmat", tone: "primary" },
  confirmed: { label: "Confirmată", tone: "success" },
  completed: { label: "Încheiată", tone: "muted" },
  cancelled: { label: "Anulată", tone: "danger" },
};

const TODAY = "2026-10-27";

/** A list screen on its own (with its title) or inside a person's screen (without). */
function Frame({ embedded, title, subtitle, action, children }: { embedded: boolean; title: string; subtitle?: string; action?: React.ReactNode; children: React.ReactNode }) {
  if (!embedded) return <Page title={title} subtitle={subtitle} action={action}>{children}</Page>;
  return (
    <div className="grid gap-4">
      {children}
      {action}
    </div>
  );
}

export function titleOf(s: Screen): string {
  switch (s.id) {
    case "home": return "Acasă";
    case "appts": return "Programări";
    case "appt": return "Programarea";
    case "move": return "Mută programarea";
    case "new": return "Programare nouă";
    case "forms": return "Formulare";
    case "form": return "Formular";
    case "msgs": return "Mesaje";
    case "thread": return cabinetById(s.cabinetId).name;
    case "record": return "Fișa";
    case "visits": return "Vizite";
    case "visit": return "Vizita";
    case "labs": return "Analize";
    case "lab": return "Analiză";
    case "docs": return "Documente";
    case "notes": return "Note de la medic";
    case "rx": return "Rețete";
    case "consents": return "Consimțăminte";
    case "declarations": return "Declarațiile mele";
    case "followup": return "Follow-up";
    case "profile": return "Profil";
    case "prefs": return "Notificări și aspect";
    case "install": return "Instalează aplicația";
    case "personal": return "Datele mele";
    case "person": return personById(s.personId).short;
    case "calendar": return "Calendar";
    case "inbox": return "Azi";
  }
}

// ── Appointments ────────────────────────────────────────────────────────────

/** A form's state: done, waiting, or only at the cabinet; an icon and, when asked, its word. */
function FormState({ status, labelled = false }: { status: "pending" | "completed" | "in_office"; labelled?: boolean }) {
  const [Icon, tone, label] =
    status === "completed" ? [CircleCheck, "text-success", "Gata"] : status === "in_office" ? [Building2, "text-danger-strong", "La cabinet"] : [CircleDashed, "text-warning", "Lipsește"];
  return (
    <span className={cn("inline-flex items-center gap-1", tone)}>
      <Icon className="size-4" aria-label={labelled ? undefined : label} />
      {labelled && label}
    </span>
  );
}

const MONTHS = ["ian.", "feb.", "mar.", "apr.", "mai", "iun.", "iul.", "aug.", "sept.", "oct.", "nov.", "dec."];

/** The person an item is for, in their colour. */
export function PersonTag({ personId }: { personId: PersonId }) {
  const p = personById(personId);
  return (
    <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
      <span className="size-2 rounded-full" style={{ background: fam(p.color) }} />
      {p.short}
    </span>
  );
}

export function ApptCard({ a, showPerson = true }: { a: Appointment; showPerson?: boolean }) {
  const s = useStore();
  const c = cabinetById(a.cabinetId);
  const p = personById(a.personId);
  const st = STATUS[a.status];
  const forms = s.forms.filter((f) => f.appointmentId === a.id && f.status === "pending");
  return (
    <Card onClick={() => s.dispatch({ type: "push", screen: { id: "appt", apptId: a.id } })} className="grid-cols-[auto_minmax(0,1fr)] items-start gap-x-4 gap-y-3">
      <span
        className="nmp-num grid w-14 justify-items-center rounded-[var(--r-ctl)] py-2"
        style={{ background: famSoft(p.color), color: famInk(p.color) }}
      >
        <span className="font-sans text-2xl font-bold leading-none">{Number(a.day.slice(8))}</span>
        <span className="font-mono text-[10px] uppercase tracking-[0.04em]">{MONTHS[Number(a.day.slice(5, 7)) - 1]}</span>
      </span>
      <span className="grid min-w-0 gap-1">
        <span className="flex items-start justify-between gap-2">
          <span className="font-sans text-base font-semibold leading-snug tracking-tight">{a.visitType}</span>
          <Badge tone={st.tone}>{st.label}</Badge>
        </span>
        <span className="nmp-num font-mono text-xs text-foreground">
          {a.date.split(", ")[0]}, ora {a.time}
        </span>
        <span className="truncate text-xs text-muted-foreground">
          {c.name} · {a.doctor}
        </span>
        {(showPerson || forms.length > 0) && (
          <span className="mt-1 flex flex-wrap items-center gap-3">
            {showPerson && <PersonTag personId={a.personId} />}
            {forms.length > 0 && (
              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-warning">
                <CircleDashed className="size-3.5" /> {forms.length === 1 ? "un formular de completat" : `${forms.length} formulare de completat`}
              </span>
            )}
          </span>
        )}
      </span>
    </Card>
  );
}

export function AppointmentsScreen({ personFixed }: { personFixed?: PersonId }) {
  const s = useStore();
  const [when, setWhen] = React.useState<"next" | "past">("next");
  const scope = (p: PersonId) => (personFixed ? p === personFixed : s.person === "all" || s.person === p);
  const list = s.appts
    .filter((a) => scope(a.personId))
    .filter((a) => (when === "next" ? a.day >= TODAY && a.status !== "completed" : a.day < TODAY || a.status === "completed"))
    .sort((x, y) => (when === "next" ? x.day.localeCompare(y.day) : y.day.localeCompare(x.day)));
  return (
    <Frame embedded={!!personFixed}
      title="Programări"
      action={
        personFixed ? (
          <NMButton variant="ghost" className="w-full" onClick={() => s.dispatch({ type: "push", screen: { id: "new" } })}>
            <CalendarPlus /> Programare nouă pentru {personById(personFixed).short}
          </NMButton>
        ) : (
          <NMButton size="sm" onClick={() => s.dispatch({ type: "push", screen: { id: "new" } })}>
            <CalendarPlus /> Nouă
          </NMButton>
        )
      }
    >
      {!personFixed && <PersonChips />}
      <Segmented size="sm" value={when} onChange={setWhen} options={[{ value: "next", label: "Viitoare" }, { value: "past", label: "Trecute" }]} />
      <div className="grid gap-3">{list.length ? list.map((a) => <ApptCard key={a.id} a={a} showPerson={!personFixed} />) : <Empty>Nicio programare</Empty>}</div>
    </Frame>
  );
}

export function AppointmentScreen({ apptId }: { apptId: string }) {
  const s = useStore();
  const a = s.appts.find((x) => x.id === apptId)!;
  const c = cabinetById(a.cabinetId);
  const p = personById(a.personId);
  const st = STATUS[a.status];
  const forms = s.forms.filter((f) => f.appointmentId === a.id);
  const upcoming = a.status === "booked" || a.status === "confirmed";
  const docs = DOCS.filter((d) => d.personId === a.personId && d.cabinetId === a.cabinetId && a.status === "completed");
  return (
    <Page title={a.visitType} subtitle={`${a.date} · ${a.time}`}>
      <div className="flex flex-wrap gap-2">
        <Badge tone={st.tone}>{st.label}</Badge>
        {p.relation !== "eu" && <Badge tone="muted">Pentru {p.name}</Badge>}
      </div>
      {a.status === "booked" && (
        <NMButton size="bar" onClick={() => s.dispatch({ type: "sheet", sheet: { id: "confirm", apptId: a.id } })}>
          <Check /> Confirm prezența
        </NMButton>
      )}
      <List>
        <Row leading={<Stethoscope className="size-4 text-muted-foreground" />} title={a.doctor} subtitle={`${c.name} · ${c.specialty}`} />
        <Row leading={<MapPin className="size-4 text-muted-foreground" />} title={c.address} subtitle="Deschide în hărți" onClick={() => undefined} />
        <Row leading={<Phone className="size-4 text-muted-foreground" />} title={c.phone} subtitle="Sunați recepția" onClick={() => undefined} />
        <Row leading={<FileText className="size-4 text-muted-foreground" />} title={`${a.durationMin} de minute`} subtitle="Durata estimată" />
      </List>

      {forms.length > 0 && (
        <Section title="Formulare pentru această programare">
          <List>
            {forms.map((f) => (
              <Row
                key={f.id}
                title={f.name}
                subtitle={
                  f.status === "completed" ? `Completat pe ${f.completedAt}` : f.status === "in_office" ? "Se completează la cabinet, înainte de consultație" : `Aproximativ ${f.minutes} minute`
                }
                meta={<FormState status={f.status} labelled />}
                onClick={f.status === "pending" ? () => s.dispatch({ type: "push", screen: { id: "form", formId: f.id } }) : undefined}
              />
            ))}
          </List>
        </Section>
      )}

      {a.summary && (
        <Section title="Rezumatul vizitei">
          <Card>
            <p className="text-sm leading-relaxed">{a.summary}</p>
          </Card>
        </Section>
      )}
      {docs.length > 0 && (
        <Section title="Documente de la această vizită">
          <List>
            {docs.map((d) => (
              <Row key={d.id} title={d.title} subtitle={d.date} onClick={() => s.dispatch({ type: "sheet", sheet: { id: "doc", docId: d.id } })} />
            ))}
          </List>
        </Section>
      )}

      {upcoming && (
        <Section title="Schimbări">
          {a.changeOpen ? (
            <div className="grid gap-2">
              <div className="grid grid-cols-2 gap-2">
                <NMButton variant="ghost" onClick={() => s.dispatch({ type: "push", screen: { id: "move", apptId: a.id } })}>
                  Mută
                </NMButton>
                <NMButton variant="ghost" className="text-destructive" onClick={() => s.dispatch({ type: "sheet", sheet: { id: "cancel", apptId: a.id } })}>
                  Anulează
                </NMButton>
              </div>
              <p className="font-mono text-[11px] text-muted-foreground">Puteți muta sau anula până {a.changeUntil}. După aceea, sunați cabinetul.</p>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Termenul pentru schimbări a trecut. Sunați cabinetul la {c.phone}.</p>
          )}
        </Section>
      )}
      <NMButton variant="link" className="justify-start px-0" onClick={() => s.dispatch({ type: "push", screen: { id: "thread", cabinetId: c.id, personId: a.personId } })}>
        Scrieți recepției {c.name}
      </NMButton>
    </Page>
  );
}

function SlotPicker({ onPick, cta }: { onPick: (day: string, time: string) => void; cta: string }) {
  const [day, setDay] = React.useState(0);
  const [time, setTime] = React.useState<string | null>(null);
  return (
    <div className="grid gap-4">
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4">
        {SLOT_DAYS.map((d, i) => (
          <button
            key={d.day}
            type="button"
            onClick={() => {
              setDay(i);
              setTime(null);
            }}
            className={cn("grid w-20 shrink-0 gap-0.5 border px-2 py-2 text-center", i === day ? "border-ink bg-ink text-white" : "border-border-muted bg-card")}
          >
            <span className="font-mono text-[11px] uppercase">{d.short.split(" ")[0]}</span>
            <span className="font-sans text-lg font-semibold">{d.short.split(" ")[1]}</span>
            <span className={cn("font-mono text-[10px]", i === day ? "text-white/70" : "text-muted-foreground")}>{d.slots.length} libere</span>
          </button>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {SLOT_DAYS[day].slots.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTime(t)}
            className={cn("border py-3 font-mono text-sm", time === t ? "border-primary bg-primary text-white" : "border-border bg-card hover:border-primary")}
          >
            {t}
          </button>
        ))}
      </div>
      <NMButton size="bar" disabled={!time} onClick={() => time && onPick(SLOT_DAYS[day].day, time)}>
        {time ? `${cta} · ${SLOT_DAYS[day].short}, ${time}` : "Alegeți o oră"}
      </NMButton>
    </div>
  );
}

export function MoveScreen({ apptId }: { apptId: string }) {
  const s = useStore();
  const a = s.appts.find((x) => x.id === apptId)!;
  return (
    <Page title="Mută programarea" subtitle={`Acum: ${a.date} · ${a.time}`}>
      <p className="text-sm text-muted-foreground">
        Intervalele libere ale medicului {a.doctor}, pentru {a.visitType.toLowerCase()}.
      </p>
      <SlotPicker cta="Mută pe" onPick={(date, time) => s.dispatch({ type: "move", apptId, date, time })} />
    </Page>
  );
}

export function NewAppointmentScreen() {
  const s = useStore();
  const [personId, setPerson] = React.useState<PersonId | null>(s.person === "all" ? null : s.person);
  const [cabinetId, setCabinet] = React.useState<string | null>(null);
  const [visit, setVisit] = React.useState<string | null>(null);
  const [doctor, setDoctor] = React.useState<string | null>(null);
  const cabinetsOf = (p: PersonId) => [...new Set(s.appts.filter((a) => a.personId === p).map((a) => a.cabinetId))];
  const step = !personId ? 0 : !cabinetId ? 1 : !visit ? 2 : !doctor ? 3 : 4;
  const crumbs = [personId && personById(personId).short, cabinetId && cabinetById(cabinetId).name, visit, doctor].filter(Boolean);
  return (
    <Page title="Programare nouă" subtitle={`Pasul ${step + 1} din 5`}>
      {crumbs.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {crumbs.map((c) => (
            <Badge key={String(c)} tone="muted">
              {c}
            </Badge>
          ))}
          <button type="button" className="font-mono text-[11px] uppercase text-primary" onClick={() => { setPerson(null); setCabinet(null); setVisit(null); setDoctor(null); }}>
            De la capăt
          </button>
        </div>
      )}
      {step === 0 && (
        <Section title="Pentru cine?">
          <List>
            {PERSONS.map((p) => (
              <Row key={p.id} leading={<Avatar person={p} />} title={p.name} subtitle={p.relation === "eu" ? "Eu" : "În grija mea"} onClick={() => setPerson(p.id)} />
            ))}
          </List>
        </Section>
      )}
      {step === 1 && personId && (
        <Section title="La ce cabinet?">
          <List>
            {cabinetsOf(personId).map((id) => {
              const c = cabinetById(id);
              return <Row key={id} title={c.name} subtitle={`${c.specialty} · ${c.address}`} onClick={() => setCabinet(id)} />;
            })}
          </List>
          <p className="font-mono text-[11px] text-muted-foreground">Puteți face programări doar la cabinetele unde sunteți deja pacient.</p>
        </Section>
      )}
      {step === 2 && cabinetId && (
        <Section title="Ce tip de vizită?">
          <List>
            {VISIT_TYPES_ONLINE[cabinetId].map((v) => (
              <Row key={v.name} title={v.name} subtitle={`${v.minutes} de minute`} meta={v.price} onClick={() => setVisit(v.name)} />
            ))}
          </List>
          <p className="font-mono text-[11px] text-muted-foreground">Aici apar doar vizitele pe care cabinetul le permite online. Pentru altele, sunați cabinetul.</p>
        </Section>
      )}
      {step === 3 && cabinetId && (
        <Section title="La ce medic?">
          <List>
            <Row title="Primul medic liber" subtitle="Cea mai apropiată oră, la oricare medic" onClick={() => setDoctor("Primul medic liber")} />
            {cabinetById(cabinetId).doctors.map((d) => (
              <Row key={d} title={d} onClick={() => setDoctor(d)} />
            ))}
          </List>
        </Section>
      )}
      {step === 4 && personId && cabinetId && visit && doctor && (
        <Section title="Când?">
          <SlotPicker
            cta="Programează"
            onPick={(date, time) =>
              s.dispatch({
                type: "book",
                appt: {
                  id: `a${Date.now()}`,
                  personId,
                  cabinetId,
                  doctor: doctor === "Primul medic liber" ? cabinetById(cabinetId).doctors[0] : doctor,
                  visitType: visit,
                  date,
                  day: "2026-10-30",
                  time,
                  durationMin: 30,
                  status: "confirmed",
                  changeUntil: "cu 24 de ore înainte",
                  changeOpen: true,
                },
              })
            }
          />
        </Section>
      )}
    </Page>
  );
}

// ── Forms ───────────────────────────────────────────────────────────────────

export function FormsScreen({ personFixed }: { personFixed?: PersonId }) {
  const s = useStore();
  const scope = (p: PersonId) => (personFixed ? p === personFixed : s.person === "all" || s.person === p);
  const byAppt = s.appts.filter((a) => scope(a.personId) && s.forms.some((f) => f.appointmentId === a.id));
  return (
    <Frame embedded={!!personFixed} title="Formulare">
      {!personFixed && <PersonChips />}
      {byAppt.length === 0 && <Empty>Nimic de completat</Empty>}
      {byAppt.map((a) => {
        const forms = s.forms.filter((f) => f.appointmentId === a.id);
        const left = forms.filter((f) => f.status === "pending").length;
        return (
          <Section key={a.id} title={`${a.date} · ${cabinetById(a.cabinetId).name}${personById(a.personId).relation !== "eu" ? ` · ${personById(a.personId).short}` : ""}`}>
            <List>
              {forms.map((f) => (
                <Row
                  key={f.id}
                  title={f.name}
                  subtitle={f.status === "completed" ? `Completat pe ${f.completedAt}` : f.status === "in_office" ? "Se completează doar la cabinet" : `Aproximativ ${f.minutes} minute`}
                  meta={<FormState status={f.status} />}
                  onClick={f.status === "pending" ? () => s.dispatch({ type: "push", screen: { id: "form", formId: f.id } }) : undefined}
                />
              ))}
            </List>
            {left === 0 && (
              <p className="flex items-center gap-1.5 px-1 font-mono text-[11px] text-success">
                <CircleCheck className="size-3.5" /> Totul e gata pentru această programare.
              </p>
            )}
          </Section>
        );
      })}
    </Frame>
  );
}

export function FormScreen({ formId }: { formId: string }) {
  const s = useStore();
  const f = s.forms.find((x) => x.id === formId)!;
  const [agree, setAgree] = React.useState(false);
  const p = personById(f.personId);
  return (
    <Page title={f.name} subtitle={p.relation === "eu" ? "Pentru dumneavoastră" : `Pentru ${p.name}, completat de ${ACCOUNT.name}`}>
      {f.kind === "consimțământ" ? (
        <div className="grid gap-4">
          <Card>
            <p className="text-sm leading-relaxed">
              Sunt de acord ca cabinetul {cabinetById("pedia").name} să prelucreze datele de sănătate ale lui {p.name} pentru consultații, tratament și evidența medicală,
              conform legii. Pot retrage acordul oricând din portal.
            </p>
          </Card>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-1 size-4 accent-[var(--primary)]" />
            Am citit și sunt de acord, ca aparținător al lui {p.short}.
          </label>
          <NMButton size="bar" disabled={!agree} onClick={() => s.dispatch({ type: "form", formId })}>
            Semnez și trimit
          </NMButton>
        </div>
      ) : (
        <div className="grid gap-5">
          <label className="grid gap-2">
            <span className="font-mono text-xs font-medium uppercase tracking-[0.04em]">Motivul vizitei</span>
            <NMTextarea placeholder="Pe scurt, cu cuvintele dumneavoastră" defaultValue="Control după schimbarea dozei." />
          </label>
          <div className="grid gap-2">
            <span className="font-mono text-xs font-medium uppercase tracking-[0.04em]">Ați avut amețeli în ultima săptămână?</span>
            <Segmented value="nu" onChange={() => undefined} options={[{ value: "da", label: "Da" }, { value: "nu", label: "Nu" }]} />
          </div>
          <label className="grid gap-2">
            <span className="font-mono text-xs font-medium uppercase tracking-[0.04em]">Tensiunea măsurată acasă (opțional)</span>
            <NMInput placeholder="de exemplu 130 cu 85" />
          </label>
          <NMButton size="bar" onClick={() => s.dispatch({ type: "form", formId })}>
            Trimit formularul
          </NMButton>
          <p className="font-mono text-[11px] text-muted-foreground">Răspunsurile ajung la medic înainte de consultație. Le puteți schimba până atunci.</p>
        </div>
      )}
    </Page>
  );
}

// ── Messages ────────────────────────────────────────────────────────────────

export function MessagesScreen() {
  const s = useStore();
  return (
    <Page title="Mesaje">
      <List>
        {s.threads.map((t) => {
          const c = cabinetById(t.cabinetId);
          const last = t.messages[t.messages.length - 1];
          const p = personById(t.personId);
          return (
            <Row
              key={`${t.cabinetId}-${t.personId}`}
              leading={<Avatar name={c.name} />}
              title={
                <span className="flex items-center gap-2">
                  {c.name}
                  {p.relation !== "eu" && <Badge tone="muted">{p.short}</Badge>}
                </span>
              }
              subtitle={last ? `${last.from === "patient" ? "Dumneavoastră: " : ""}${last.text}` : "Scrieți recepției pentru programări sau întrebări administrative"}
              meta={t.unread > 0 ? <span className="inline-block min-w-5 rounded-full bg-destructive px-1 text-center text-[10px] leading-5 text-white">{t.unread}</span> : last?.time}
              onClick={() => s.dispatch({ type: "push", screen: { id: "thread", cabinetId: t.cabinetId, personId: t.personId } })}
            />
          );
        })}
      </List>
    </Page>
  );
}

const MSG_BANNER = "Doar pentru programări și întrebări administrative. Nu scrieți simptome sau întrebări medicale. Pentru urgențe sunați la 112.";

export function ThreadScreen({ cabinetId, personId }: { cabinetId: string; personId: PersonId }) {
  const s = useStore();
  const t = s.threads.find((x) => x.cabinetId === cabinetId && x.personId === personId);
  const [text, setText] = React.useState("");
  React.useEffect(() => {
    s.dispatch({ type: "readThread", cabinetId, personId });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cabinetId, personId]);
  const c = cabinetById(cabinetId);
  return (
    <div className="grid gap-4">
      <div className="flex items-start gap-2 border border-warning/40 bg-warning/10 p-3 text-xs leading-relaxed">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
        {MSG_BANNER}
      </div>
      <p className="text-center font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">
        Recepția {c.name}
        {personById(personId).relation !== "eu" ? ` · despre ${personById(personId).short}` : ""}
      </p>
      <div className="grid gap-3">
        {(t?.messages ?? []).map((m) => (
          <div key={m.id} className={cn("grid max-w-[85%] gap-1", m.from === "patient" ? "justify-self-end" : "justify-self-start")}>
            <div className={cn("border px-3 py-2 text-sm leading-relaxed", m.from === "patient" ? "border-primary bg-primary text-white" : "border-border-muted bg-surface-card")}>{m.text}</div>
            <span className={cn("font-mono text-[10px] text-muted-foreground", m.from === "patient" && "text-right")}>
              {m.from === "cabinet" ? `${m.author} · ` : ""}
              {m.time}
            </span>
          </div>
        ))}
        {(t?.messages.length ?? 0) === 0 && <Empty>Niciun mesaj încă</Empty>}
      </div>
      <form
        className="sticky bottom-0 flex gap-2 border-t border-border-muted bg-background pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          s.dispatch({ type: "send", cabinetId, personId, text: text.trim() });
          setText("");
        }}
      >
        <NMInput value={text} onChange={(e) => setText(e.target.value)} placeholder="Mesaj pentru recepție" />
        <NMButton type="submit">Trimite</NMButton>
      </form>
    </div>
  );
}

// ── The record (Fișa) ────────────────────────────────────────────────────────

export function RecordScreen({ personFixed }: { personFixed?: PersonId }) {
  const s = useStore();
  const [who, setWho] = React.useState<PersonId>(personFixed ?? (s.person === "all" ? "ana" : s.person));
  const todo = useTodo();
  const go = (screen: Screen) => s.dispatch({ type: "push", screen });
  const labsOut = LABS.filter((l) => l.personId === who && l.out).length;
  const newDocs = todo.newDocs.filter((d) => d.personId === who).length;
  const newNotes = todo.newNotes.filter((n) => n.personId === who).length;
  const fu = todo.followups.filter((f) => f.personId === who);
  return (
    <Frame embedded={!!personFixed} title="Fișa">
      {!personFixed && <Segmented value={who} onChange={setWho} options={PERSONS.map((p) => ({ value: p.id, label: p.short }))} />}
      {fu.map((f) => (
        <Card key={f.id} onClick={() => go({ id: "followup", fuId: f.id })} className="border-primary">
          <span className="font-sans text-base font-semibold">{f.title}</span>
          <span className="text-xs text-muted-foreground">
            Întrebare de la {f.doctor}, {f.due}
          </span>
          <span className="inline-flex items-center gap-1 font-mono text-xs text-primary">
            Răspundeți în două minute <ArrowRight className="size-3.5" />
          </span>
        </Card>
      ))}
      <Section title="Medical">
        <List>
          <Row title="Vizite" subtitle="Cu rezumatul fiecărei consultații" onClick={() => go({ id: "visits" })} />
          <Row title="Analize" subtitle={labsOut ? `${labsOut} în afara intervalului` : "Toate în interval"} meta={labsOut ? <Badge tone="warning">{labsOut}</Badge> : undefined} onClick={() => go({ id: "labs" })} />
          <Row title="Documente" subtitle="Scrisori, trimiteri, adeverințe" meta={newDocs ? <Badge tone="primary">Nou</Badge> : undefined} onClick={() => go({ id: "docs" })} />
          <Row title="Note de la medic" meta={newNotes ? <Badge tone="primary">Nou</Badge> : undefined} onClick={() => go({ id: "notes" })} />
          <Row title="Rețete" onClick={() => go({ id: "rx" })} />
        </List>
      </Section>
      <Section title="Acorduri și declarații">
        <List>
          <Row title="Consimțăminte" subtitle="Ce acorduri ați dat și cum le retrageți" onClick={() => go({ id: "consents" })} />
          <Row title="Declarațiile mele" subtitle="Alergii și medicație declarate de dumneavoastră" onClick={() => go({ id: "declarations" })} />
        </List>
      </Section>
      <NMButton variant="ghost" className="w-full">
        <Download /> Descarcă toată fișa (PDF)
      </NMButton>
    </Frame>
  );
}

export function VisitsScreen() {
  const s = useStore();
  const past = s.appts.filter((a) => a.status === "completed");
  return (
    <Page title="Vizite">
      <List>
        {past.map((a) => (
          <Row key={a.id} title={a.visitType} subtitle={`${cabinetById(a.cabinetId).name} · ${a.doctor}${personById(a.personId).relation !== "eu" ? ` · ${personById(a.personId).short}` : ""}`} meta={a.date.split(", ")[1]} onClick={() => s.dispatch({ type: "push", screen: { id: "appt", apptId: a.id } })} />
        ))}
      </List>
    </Page>
  );
}

function Spark({ values, out }: { values: number[]; out: boolean }) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 100},${30 - ((v - min) / (max - min || 1)) * 26 - 2}`).join(" ");
  return (
    <svg viewBox="0 0 100 30" className="h-8 w-20" aria-hidden>
      <polyline points={pts} fill="none" strokeWidth="1.5" className={out ? "stroke-warning" : "stroke-primary"} />
    </svg>
  );
}

export function LabsScreen() {
  const s = useStore();
  return (
    <Page title="Analize" subtitle="Confirmate de medic · 15 octombrie · Synevo">
      <List>
        {LABS.map((l) => (
          <Row
            key={l.id}
            title={l.test}
            subtitle={`Interval: ${l.range} ${l.unit}`}
            leading={<Spark values={l.history} out={!!l.out} />}
            meta={
              <span className={cn("grid justify-items-end gap-0.5", l.out ? "text-warning" : "text-foreground")}>
                <span className="font-sans text-base font-semibold normal-case">{l.value}</span>
                <span className="inline-flex items-center gap-1 normal-case">
                  {l.unit}
                  {l.out && <ArrowUp className="size-3" aria-label="peste interval" />}
                </span>
              </span>
            }
            onClick={() => s.dispatch({ type: "push", screen: { id: "lab", labId: l.id } })}
          />
        ))}
      </List>
      <p className="flex gap-2 text-xs text-muted-foreground">
        <Info className="size-4 shrink-0" /> Rezultatele apar aici după ce medicul le confirmă. Pentru întrebări despre ele, discutați cu medicul la consultație.
      </p>
    </Page>
  );
}

export function LabScreen({ labId }: { labId: string }) {
  const l = LABS.find((x) => x.id === labId)!;
  return (
    <Page title={l.test} subtitle={`${l.date} · Synevo`}>
      <Card>
        <span className={cn("font-sans text-4xl font-bold", l.out && "text-warning")}>
          {l.value} <span className="text-base font-medium text-muted-foreground">{l.unit}</span>
        </span>
        <span className="text-sm text-muted-foreground">Interval de referință: {l.range} {l.unit}</span>
        {l.out && (
          <Badge tone="warning">
            <ArrowUp className="size-3" /> Peste interval
          </Badge>
        )}
      </Card>
      <Section title="Evoluție">
        <Card>
          <svg viewBox="0 0 300 120" className="h-40 w-full" aria-label="Evoluția valorii">
            {l.history.map((v, i) => {
              const min = Math.min(...l.history) * 0.9;
              const max = Math.max(...l.history) * 1.05;
              const x = 30 + (i / (l.history.length - 1)) * 240;
              const y = 110 - ((v - min) / (max - min)) * 100;
              return (
                <g key={i}>
                  <circle cx={x} cy={y} r="4" className="fill-primary" />
                  <text x={x} y={y - 10} textAnchor="middle" className="fill-foreground font-mono text-[11px]">{v}</text>
                </g>
              );
            })}
            <polyline
              fill="none"
              strokeWidth="1.5"
              className="stroke-primary"
              points={l.history
                .map((v, i) => {
                  const min = Math.min(...l.history) * 0.9;
                  const max = Math.max(...l.history) * 1.05;
                  return `${30 + (i / (l.history.length - 1)) * 240},${110 - ((v - min) / (max - min)) * 100}`;
                })
                .join(" ")}
            />
          </svg>
          <div className="flex justify-between font-mono text-[10px] text-muted-foreground">
            <span>aprilie</span>
            <span>iulie</span>
            <span>octombrie</span>
          </div>
        </Card>
      </Section>
    </Page>
  );
}

export function DocsScreen() {
  const s = useStore();
  return (
    <Page title="Documente">
      <List>
        {DOCS.map((d) => (
          <Row
            key={d.id}
            leading={<FileText className="size-5 text-muted-foreground" />}
            title={d.title}
            subtitle={`${cabinetById(d.cabinetId).name} · ${d.date}${personById(d.personId).relation !== "eu" ? ` · ${personById(d.personId).short}` : ""}`}
            meta={!s.readDocs.includes(d.id) ? <Badge tone="primary">Nou</Badge> : undefined}
            onClick={() => {
              s.dispatch({ type: "readDoc", docId: d.id });
              s.dispatch({ type: "sheet", sheet: { id: "doc", docId: d.id } });
            }}
          />
        ))}
      </List>
    </Page>
  );
}

export function NotesScreen() {
  const s = useStore();
  React.useEffect(() => {
    NOTES.forEach((n) => s.dispatch({ type: "readNote", noteId: n.id }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Page title="Note de la medic">
      {NOTES.map((n) => (
        <Card key={n.id}>
          <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">
            {n.doctor} · {cabinetById(n.cabinetId).name} · {n.date}
          </span>
          <p className="text-sm leading-relaxed">{n.text}</p>
        </Card>
      ))}
    </Page>
  );
}

export function RxScreen() {
  return (
    <Page title="Rețete">
      <List>
        {PRESCRIPTIONS.map((r) => (
          <Row key={r.id} title={r.drug} subtitle={`${r.dose} · ${r.doctor}`} meta={r.date} />
        ))}
      </List>
    </Page>
  );
}

export function ConsentsScreen() {
  return (
    <Page title="Consimțăminte">
      <List>
        {CONSENTS.map((c) => (
          <Row key={c.id} title={c.name} subtitle={`${cabinetById(c.cabinetId).name} · ${personById(c.personId).short} · din ${c.since}`} meta={<span className="inline-flex items-center gap-1 text-success"><CircleCheck className="size-3.5" /> Activ</span>} onClick={() => undefined} />
        ))}
      </List>
      <p className="text-xs text-muted-foreground">Apăsați pe un acord ca să-l citiți sau să-l retrageți.</p>
    </Page>
  );
}

export function DeclarationsScreen() {
  return (
    <Page title="Declarațiile mele">
      <List>
        <Row title="Alergie: praf de casă" subtitle="Declarat pe 15 octombrie · neconfirmat de medic" meta={<Badge tone="warning">În verificare</Badge>} />
        <Row title="Medicație: Enalapril 10 mg" subtitle="Declarat pe 15 octombrie · confirmat" meta={<CircleCheck className="size-4 text-success" aria-label="confirmat" />} />
      </List>
      <NMButton variant="ghost" className="w-full">Adaugă o declarație</NMButton>
    </Page>
  );
}

export function FollowupScreen({ fuId }: { fuId: string }) {
  const s = useStore();
  const f = FOLLOWUPS.find((x) => x.id === fuId)!;
  const [score, setScore] = React.useState<number | null>(null);
  return (
    <Page title={f.title} subtitle={`De la ${f.doctor} · ${f.due}`}>
      <div className="grid gap-2">
        <span className="font-mono text-xs font-medium uppercase tracking-[0.04em]">Cum vă simțiți, de la 1 la 5?</span>
        <div className="grid grid-cols-5 gap-2">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" onClick={() => setScore(n)} className={cn("border py-3 font-sans text-lg font-semibold", score === n ? "border-primary bg-primary text-white" : "border-border bg-card")}>
              {n}
            </button>
          ))}
        </div>
      </div>
      <div className="grid gap-2">
        <span className="font-mono text-xs font-medium uppercase tracking-[0.04em]">Ați avut efecte neplăcute?</span>
        <Segmented value="nu" onChange={() => undefined} options={[{ value: "da", label: "Da" }, { value: "nu", label: "Nu" }]} />
      </div>
      <label className="grid gap-2">
        <span className="font-mono text-xs font-medium uppercase tracking-[0.04em]">Altceva pentru medic (opțional)</span>
        <NMTextarea />
      </label>
      <NMButton size="bar" disabled={!score} onClick={() => s.dispatch({ type: "followup", fuId })}>
        Trimit răspunsul
      </NMButton>
      <p className="font-mono text-[11px] text-muted-foreground">Dacă vă simțiți rău acum, sunați la 112.</p>
    </Page>
  );
}

// ── Profile ─────────────────────────────────────────────────────────────────

export function ProfileScreen() {
  const s = useStore();
  const go = (screen: Screen) => s.dispatch({ type: "push", screen });
  return (
    <Page title="Profil">
      <Card>
        <div className="flex items-center gap-3">
          <Avatar person={PERSONS[0]} size="lg" />
          <div className="grid">
            <span className="font-sans text-base font-semibold">{ACCOUNT.name}</span>
            <span className="font-mono text-xs text-muted-foreground">{ACCOUNT.email}</span>
          </div>
        </div>
      </Card>
      <Section title="Persoane">
        <List>
          {PERSONS.map((p) => (
            <Row key={p.id} leading={<Avatar person={p} />} title={p.name} subtitle={p.relation === "eu" ? "Eu" : `În grija mea · ${p.age} ani`} />
          ))}
        </List>
      </Section>
      <Section title="Cabinete">
        <List>
          {CABINETS.map((c) => (
            <Row key={c.id} title={c.name} subtitle={c.specialty} />
          ))}
        </List>
      </Section>
      <Section title="Setări">
        <List>
          <Row title="Datele mele" onClick={() => go({ id: "personal" })} />
          <Row title="Notificări și aspect" onClick={() => go({ id: "prefs" })} />
          <Row title="Instalează aplicația pe telefon" meta={s.prefs.installed ? <span className="inline-flex items-center gap-1 text-success"><CircleCheck className="size-3.5" /> Instalată</span> : undefined} onClick={() => go({ id: "install" })} />
          <Row title="Ieșire din cont" tone="danger" chevron={false} onClick={() => s.dispatch({ type: "overlay", overlay: "signin" })} />
        </List>
      </Section>
      <Section title="Prototip: alte ecrane">
        <List>
          <Row title="Intrarea cu cod pe email" onClick={() => s.dispatch({ type: "overlay", overlay: "signin" })} />
          <Row title="Bun venit (prima intrare)" onClick={() => s.dispatch({ type: "overlay", overlay: "welcome" })} />
          <Row title="Mai multe nume pe același email" onClick={() => s.dispatch({ type: "overlay", overlay: "link" })} />
          <Row title="Cont fără niciun cabinet" onClick={() => s.dispatch({ type: "overlay", overlay: "nocabinet" })} />
        </List>
      </Section>
    </Page>
  );
}

export function PersonalScreen() {
  return (
    <Page title="Datele mele">
      <div className="grid gap-4">
        {[
          ["Nume", "Popescu"],
          ["Prenume", "Ana"],
          ["Telefon", "0722 111 222"],
          ["Email", ACCOUNT.email],
        ].map(([label, value]) => (
          <label key={label} className="grid gap-2">
            <span className="font-mono text-xs font-medium uppercase tracking-[0.04em]">{label}</span>
            <NMInput defaultValue={value} />
          </label>
        ))}
        <NMButton size="bar">Salvează</NMButton>
        <p className="text-xs text-muted-foreground">Schimbările ajung la cabinete ca propunere. Recepția le verifică înainte să vă actualizeze fișa.</p>
      </div>
    </Page>
  );
}

function ThemeChoice() {
  // Prototype: the portal follows the phone's theme unless the patient picks one.
  const [theme, setTheme] = React.useState<"system" | "light" | "dark">(() =>
    typeof document !== "undefined" && document.documentElement.classList.contains("dark") ? "dark" : "system",
  );
  const apply = (t: "system" | "light" | "dark") => {
    setTheme(t);
    const dark = t === "dark" || (t === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", dark);
  };
  return (
    <Section title="Aspect">
      <Segmented value={theme} onChange={apply} options={[{ value: "system", label: "Ca telefonul" }, { value: "light", label: "Luminos" }, { value: "dark", label: "Întunecat" }]} />
    </Section>
  );
}

export function PrefsScreen() {
  const s = useStore();
  return (
    <Page title="Notificări și aspect">
      <ThemeChoice />
      <List>
        <label className="flex items-center gap-3 bg-card px-4 py-3">
          <span className="grid flex-1 gap-0.5">
            <span className="text-sm font-medium">Notificări pe telefon</span>
            <span className="text-xs text-muted-foreground">Programări, documente noi, mesaje, note de la medic</span>
          </span>
          <NMSwitch checked={s.prefs.push} onCheckedChange={(v) => s.dispatch({ type: "pref", key: "push", value: v })} />
        </label>
        <label className="flex items-center gap-3 bg-card px-4 py-3">
          <span className="grid flex-1 gap-0.5">
            <span className="text-sm font-medium">Emailuri „E timpul pentru control”</span>
            <span className="text-xs text-muted-foreground">Doar de la cabinetele unde ați dat acordul de contact</span>
          </span>
          <NMSwitch checked={s.prefs.recall} onCheckedChange={(v) => s.dispatch({ type: "pref", key: "recall", value: v })} />
        </label>
      </List>
      <p className="text-xs text-muted-foreground">Emailurile despre programări (confirmare, mutare, anulare) pleacă mereu: sunt parte din programare.</p>
    </Page>
  );
}

export function InstallScreen() {
  const s = useStore();
  const [os, setOs] = React.useState<"ios" | "android">("ios");
  return (
    <Page title="Instalează aplicația" subtitle="NeuralMed pe ecranul telefonului">
      <Segmented value={os} onChange={setOs} options={[{ value: "ios", label: "iPhone" }, { value: "android", label: "Android" }]} />
      {os === "ios" ? (
        <List>
          <Row leading={<span className="font-mono text-xs text-muted-foreground">01</span>} title="Deschideți portalul în Safari" chevron={false} />
          <Row leading={<span className="font-mono text-xs text-muted-foreground">02</span>} title={<span className="flex items-center gap-1.5">Apăsați <Share className="size-4" /> Distribuie</span>} subtitle="Butonul din bara de jos a ecranului" chevron={false} />
          <Row leading={<span className="font-mono text-xs text-muted-foreground">03</span>} title={<span className="flex items-center gap-1.5">Alegeți <SquarePlus className="size-4" /> Adaugă pe ecranul principal</span>} chevron={false} />
          <Row leading={<span className="font-mono text-xs text-muted-foreground">04</span>} title="Deschideți NeuralMed de pe ecran și permiteți notificările" chevron={false} />
        </List>
      ) : (
        <NMButton size="bar" onClick={() => s.dispatch({ type: "pref", key: "installed", value: true })}>
          Instalează NeuralMed
        </NMButton>
      )}
      <p className="text-xs text-muted-foreground">Aplicația e gratuită și nu ocupă aproape deloc spațiu. Primiți notificări pentru programări și documente noi.</p>
    </Page>
  );
}

// ── Sheets ──────────────────────────────────────────────────────────────────

export function renderSheet(sheet: NonNullable<ReturnType<typeof useStore>["sheet"]>) {
  return <SheetBody sheet={sheet} />;
}

function SheetBody({ sheet }: { sheet: NonNullable<ReturnType<typeof useStore>["sheet"]> }) {
  const s = useStore();
  const close = () => s.dispatch({ type: "sheet", sheet: null });
  if (sheet.id === "confirm" || sheet.id === "cancel") {
    const a = s.appts.find((x) => x.id === sheet.apptId)!;
    const confirm = sheet.id === "confirm";
    return (
      <div className="grid gap-4">
        <h2 className="font-sans text-xl font-semibold tracking-tight">{confirm ? "Confirmați prezența?" : "Anulați programarea?"}</h2>
        <p className="text-sm text-muted-foreground">
          {a.visitType}, {a.date}, ora {a.time}, la {cabinetById(a.cabinetId).name}.
          {confirm ? " Cabinetul vă așteaptă." : " Intervalul se eliberează pentru alt pacient."}
        </p>
        <NMButton size="bar" variant={confirm ? "primary" : "danger"} onClick={() => s.dispatch({ type: confirm ? "confirm" : "cancel", apptId: a.id })}>
          {confirm ? "Da, vin" : "Da, anulez"}
        </NMButton>
        <NMButton variant="ghost" onClick={close}>
          Renunță
        </NMButton>
      </div>
    );
  }
  if (sheet.id === "person") {
    const opts = [{ id: "all" as const, name: "Toată familia", sub: "Ana și Matei" }, ...PERSONS.map((p) => ({ id: p.id, name: p.name, sub: p.relation === "eu" ? "Eu" : "În grija mea" }))];
    return (
      <div className="grid gap-3">
        <h2 className="font-sans text-xl font-semibold tracking-tight">Pentru cine vedeți portalul?</h2>
        <List>
          {opts.map((o) => (
            <Row key={o.id} leading={o.id === "all" ? <Avatar name="Familia" /> : <Avatar person={personById(o.id)} />} title={o.name} subtitle={o.sub} meta={s.person === o.id ? <Check className="size-4 text-primary" /> : undefined} chevron={false} onClick={() => s.dispatch({ type: "person", person: o.id })} />
          ))}
        </List>
      </div>
    );
  }
  if (sheet.id === "doc") {
    const d = DOCS.find((x) => x.id === sheet.docId)!;
    return (
      <div className="grid gap-4">
        <h2 className="font-sans text-xl font-semibold tracking-tight">{d.title}</h2>
        <p className="font-mono text-xs text-muted-foreground">
          {cabinetById(d.cabinetId).name} · {d.date}
        </p>
        <div className="grid aspect-[3/4] place-items-center border border-border-muted bg-surface-card font-mono text-xs text-muted-foreground">Previzualizare PDF</div>
        <NMButton size="bar">
          <Download /> Descarcă
        </NMButton>
      </div>
    );
  }
  return null;
}

// ── Full-screen flows: sign-in, welcome, the link question, no cabinet ──────

export function Overlay() {
  const s = useStore();
  const shape = useShape();
  const [step, setStep] = React.useState<"email" | "code">("email");
  const [answers, setAnswers] = React.useState<Record<string, string>>({});
  if (!s.overlay) return null;
  const done = () => {
    setStep("email");
    s.dispatch({ type: "overlay", overlay: null });
  };
  return (
    <div className="absolute inset-0 z-30 overflow-y-auto bg-background">
      <div className={cn("mx-auto grid min-h-full max-w-md content-center gap-6 px-6 py-10", shape === "desktop" && "max-w-sm")}>
        {s.overlay === "signin" && step === "email" && (
          <>
            <h1 className="font-sans text-[28px] font-bold leading-tight tracking-tight">Intrați în cont</h1>
            <p className="text-sm text-muted-foreground">Vă trimitem un cod pe email. Nu aveți nevoie de parolă.</p>
            <NMInput type="email" defaultValue={ACCOUNT.email} />
            <NMButton size="bar" onClick={() => setStep("code")}>
              Trimite codul
            </NMButton>
          </>
        )}
        {s.overlay === "signin" && step === "code" && (
          <>
            <h1 className="font-sans text-[28px] font-bold leading-tight tracking-tight">Codul din email</h1>
            <p className="text-sm text-muted-foreground">L-am trimis la {ACCOUNT.email}. Expiră în 10 minute.</p>
            <div className="grid grid-cols-6 gap-2">
              {"482913".split("").map((d, i) => (
                <span key={i} className="grid aspect-square place-items-center border border-border bg-card font-mono text-xl">
                  {d}
                </span>
              ))}
            </div>
            <NMButton size="bar" onClick={done}>
              Intră
            </NMButton>
            <button type="button" className="font-mono text-xs text-primary" onClick={() => setStep("email")}>
              Nu a venit? Trimite din nou
            </button>
          </>
        )}
        {s.overlay === "welcome" && (
          <>
            <h1 className="font-sans text-[28px] font-bold leading-tight tracking-tight">Bun venit, Ana</h1>
            <p className="text-sm text-muted-foreground">Cardio Plus v-a făcut un cont în portalul NeuralMed. Aici aveți:</p>
            <List>
              <Row title="Programările" subtitle="Le confirmați, le mutați sau faceți una nouă" chevron={false} />
              <Row title="Formularele" subtitle="Le completați de acasă, înainte de vizită" chevron={false} />
              <Row title="Fișa" subtitle="Rezumatul vizitelor, analize, documente" chevron={false} />
              <Row title="Mesaje către recepție" subtitle="Pentru întrebări administrative" chevron={false} />
            </List>
            <NMButton size="bar" onClick={() => s.dispatch({ type: "overlay", overlay: "link" })}>
              Continuă
            </NMButton>
          </>
        )}
        {s.overlay === "link" && (
          <>
            <h1 className="font-sans text-[28px] font-bold leading-tight tracking-tight">Cine sunt acești pacienți?</h1>
            <p className="text-sm text-muted-foreground">Pe emailul {ACCOUNT.email} am găsit mai multe persoane. Spuneți-ne cine este fiecare.</p>
            {[
              { id: "ana", name: "Ana Popescu", where: "Cardio Plus, Dermamed" },
              { id: "matei", name: "Matei Popescu", where: "Pediatrie Zâmbet" },
              { id: "ion", name: "Ion Popescu", where: "Cardio Plus" },
            ].map((p) => (
              <div key={p.id} className="grid gap-2 border border-border bg-card p-4">
                <span className="font-sans text-base font-semibold">{p.name}</span>
                <span className="font-mono text-[11px] text-muted-foreground">{p.where}</span>
                <Segmented
                  value={answers[p.id] ?? ""}
                  onChange={(v) => setAnswers({ ...answers, [p.id]: v })}
                  options={[
                    { value: "eu", label: "Eu" },
                    { value: "grija", label: "În grija mea" },
                    { value: "nu", label: "Nu-l cunosc" },
                  ]}
                />
                {answers[p.id] === "nu" && <p className="text-xs text-muted-foreground">Nu-l vedeți în cont. Anunțăm cabinetul să corecteze emailul din fișa lui.</p>}
              </div>
            ))}
            <NMButton size="bar" disabled={Object.keys(answers).length < 3} onClick={done}>
              Gata
            </NMButton>
          </>
        )}
        {s.overlay === "nocabinet" && (
          <>
            <h1 className="font-sans text-[28px] font-bold leading-tight tracking-tight">Încă nu sunteți pacientul unui cabinet NeuralMed</h1>
            <p className="text-sm text-muted-foreground">
              Completați-vă profilul acum. Când un cabinet NeuralMed vă înregistrează cu acest email, contul se leagă singur și vă vedeți aici programările și fișa.
            </p>
            <NMInput placeholder="Nume și prenume" />
            <NMInput placeholder="Telefon" />
            <NMButton size="bar" onClick={done}>
              Salvează profilul
            </NMButton>
          </>
        )}
        <p className="font-mono text-xs text-muted-foreground">Portalul pacientului NeuralMed</p>
        <button type="button" className="font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground" onClick={done}>
          Închide (prototip)
        </button>
      </div>
    </div>
  );
}

export function renderShared(screen: Screen): React.ReactNode {
  switch (screen.id) {
    case "appts": return <AppointmentsScreen />;
    case "appt": return <AppointmentScreen apptId={screen.apptId} />;
    case "move": return <MoveScreen apptId={screen.apptId} />;
    case "new": return <NewAppointmentScreen />;
    case "forms": return <FormsScreen />;
    case "form": return <FormScreen formId={screen.formId} />;
    case "msgs": return <MessagesScreen />;
    case "thread": return <ThreadScreen cabinetId={screen.cabinetId} personId={screen.personId} />;
    case "record": return <RecordScreen />;
    case "visits": return <VisitsScreen />;
    case "visit": return <AppointmentScreen apptId={screen.apptId} />;
    case "labs": return <LabsScreen />;
    case "lab": return <LabScreen labId={screen.labId} />;
    case "docs": return <DocsScreen />;
    case "notes": return <NotesScreen />;
    case "rx": return <RxScreen />;
    case "consents": return <ConsentsScreen />;
    case "declarations": return <DeclarationsScreen />;
    case "followup": return <FollowupScreen fuId={screen.fuId} />;
    case "profile": return <ProfileScreen />;
    case "prefs": return <PrefsScreen />;
    case "install": return <InstallScreen />;
    case "personal": return <PersonalScreen />;
    default: return null;
  }
}
