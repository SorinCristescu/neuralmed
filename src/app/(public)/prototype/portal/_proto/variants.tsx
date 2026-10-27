"use client";

// PROTOTYPE (#81), throwaway: three ways to organise the portal on a phone.
//   A „Taburi clasice”: five tabs, one per area; whose things you see is a
//     row of chips at the top of each list.
//   B „Persoana întâi”: the start screen is the family; each person opens
//     their own Programări / Formulare / Fișa.
//   C „De făcut”: the start screen is a feed of what needs you, acted on in
//     place; a calendar and a Dosar for the rest.
// Desktop keeps the cabinet app's sidebar in all three, with the same tabs.

import * as React from "react";
import { flushSync } from "react-dom";
import {
  Check,
  ChevronRight,
  CalendarDays,
  ClipboardList,
  FolderHeart,
  Home,
  Inbox,
  MessageCircle,
  Plus,
  UserRound,
} from "lucide-react";

import { NMButton } from "@/components/nm/button";
import { cn } from "@/lib/utils";

import { CABINETS, DOCS, FOLLOWUPS, NOTES, PERSONS, cabinetById, personById, type PersonId } from "./data";
import {
  ApptCard,
  AppointmentsScreen,
  FormsScreen,
  RecordScreen,
  renderShared,
  titleOf,
} from "./screens";
import { useStore, useTodo, type Screen } from "./store";
import { Avatar, Badge, Card, Empty, List, Page, PersonChips, Row, Section, fam, famInk, famSoft, useShape, Tabs, withViewTransition, type TabDef } from "./ui";

export type Variant = { key: string; name: string; tabs: TabDef[]; render: (s: Screen) => React.ReactNode; titleOf: (s: Screen) => string };

const recordBadge = (t: ReturnType<typeof useTodo>) => t.newDocs.length + t.newNotes.length + t.followups.length;

// ── Shared bits for the start screens ───────────────────────────────────────

function InstallBanner() {
  const s = useStore();
  const shape = useShape();
  if (s.prefs.installed || shape === "desktop") return null;
  return (
    <Card onClick={() => s.dispatch({ type: "push", screen: { id: "install" } })} className="border-primary bg-primary-soft">
      <span className="font-sans text-base font-semibold">Instalați NeuralMed pe telefon</span>
      <span className="text-xs text-muted-foreground">Deschideți portalul cu o atingere și primiți notificări pentru programări.</span>
    </Card>
  );
}

function TodoList({ personId }: { personId?: PersonId }) {
  const s = useStore();
  const t = useTodo();
  const mine = <T extends { personId: PersonId }>(xs: T[]) => (personId ? xs.filter((x) => x.personId === personId) : xs);
  const go = (screen: Screen) => s.dispatch({ type: "push", screen });
  const rows = [
    ...mine(t.toConfirm).map((a) => (
      <Row key={a.id} title="Confirmați prezența" subtitle={`${a.visitType}, ${a.date} · ${personById(a.personId).short}`} meta={<span className="inline-block size-2 rounded-full bg-primary" />} onClick={() => go({ id: "appt", apptId: a.id })} />
    )),
    ...mine(t.formsPending).map((f) => (
      <Row key={f.id} title={`Completați: ${f.name}`} subtitle={`${f.minutes} minute · ${personById(f.personId).short}`} meta={<span className="inline-block size-2 rounded-full bg-warning" />} onClick={() => go({ id: "form", formId: f.id })} />
    )),
    ...mine(t.followups).map((f) => <Row key={f.id} title="Răspundeți medicului" subtitle={f.title} meta={<span className="inline-block size-2 rounded-full bg-primary" />} onClick={() => go({ id: "followup", fuId: f.id })} />),
    ...mine(t.newNotes).map((n) => <Row key={n.id} title={`Notă nouă de la ${n.doctor}`} subtitle={n.text.slice(0, 60) + "…"} meta={<Badge tone="primary">Nou</Badge>} onClick={() => go({ id: "notes" })} />),
    ...mine(t.newDocs).map((d) => <Row key={d.id} title={`Document nou: ${d.title}`} subtitle={cabinetById(d.cabinetId).name} meta={<Badge tone="primary">Nou</Badge>} onClick={() => go({ id: "docs" })} />),
  ];
  return rows.length ? <List>{rows}</List> : <Empty>Nimic de făcut acum</Empty>;
}

// ── Variant A: classic tabs ─────────────────────────────────────────────────

function HomeA() {
  const s = useStore();
  const t = useTodo();
  const next = s.appts
    .filter((a) => (s.person === "all" || a.personId === s.person) && (a.status === "booked" || a.status === "confirmed"))
    .sort((x, y) => x.day.localeCompare(y.day))[0];
  return (
    <Page
      title="Bună ziua, Ana"
      subtitle="Marți, 27 octombrie"
      action={
        <button type="button" onClick={() => s.dispatch({ type: "push", screen: { id: "profile" } })} aria-label="Profil">
          <Avatar person={PERSONS[0]} />
        </button>
      }
    >
      <PersonChips />
      <InstallBanner />
      {next && (
        <Section title="Următoarea programare">
          <ApptCard a={next} />
        </Section>
      )}
      <Section title="De făcut">
        <TodoList />
      </Section>
      {t.unread > 0 && (
        <Section title="Mesaje">
          <List>
            <Row title="Cardio Plus v-a răspuns" subtitle="Da, vă așteptăm de la 9:45…" meta={<Badge tone="danger">{t.unread}</Badge>} onClick={() => s.dispatch({ type: "push", screen: { id: "thread", cabinetId: "cardio", personId: "ana" } })} />
          </List>
        </Section>
      )}
      <div className="grid grid-cols-2 gap-2">
        <NMButton variant="ghost" onClick={() => s.dispatch({ type: "push", screen: { id: "new" } })}>
          <Plus /> Programare
        </NMButton>
        <NMButton variant="ghost" onClick={() => s.dispatch({ type: "tab", tab: "msgs" })}>
          <MessageCircle /> Recepției
        </NMButton>
      </div>
    </Page>
  );
}

const variantA: Variant = {
  key: "A",
  name: "Taburi clasice",
  tabs: [
    { id: "home", label: "Acasă", icon: Home, root: { id: "home" } },
    { id: "appts", label: "Programări", icon: CalendarDays, root: { id: "appts" }, badge: (t) => t.toConfirm.length },
    { id: "forms", label: "Formulare", icon: ClipboardList, root: { id: "forms" }, badge: (t) => t.formsPending.length },
    { id: "msgs", label: "Mesaje", icon: MessageCircle, root: { id: "msgs" }, badge: (t) => t.unread },
    { id: "record", label: "Fișa", icon: FolderHeart, root: { id: "record" }, badge: recordBadge },
  ],
  render: (s) => (s.id === "home" ? <HomeA /> : renderShared(s)),
  titleOf,
};

// ── Variant B: person first ─────────────────────────────────────────────────

/** What one person is waiting on, in plain words, most urgent first. */
function waitingFor(personId: PersonId, s: ReturnType<typeof useStore>, t: ReturnType<typeof useTodo>) {
  const lines: { text: string; tone: "primary" | "warning"; go: Screen }[] = [];
  for (const a of t.toConfirm.filter((x) => x.personId === personId))
    lines.push({ text: `Confirmați programarea de ${a.date.split(", ")[0]}`, tone: "primary", go: { id: "appt", apptId: a.id } });
  const forms = s.forms.filter((f) => f.personId === personId && f.status === "pending");
  if (forms.length) lines.push({ text: forms.length === 1 ? `Completați: ${forms[0].name}` : `${forms.length} formulare de completat`, tone: "warning", go: forms.length === 1 ? { id: "form", formId: forms[0].id } : { id: "person", personId } });
  for (const f of t.followups.filter((x) => x.personId === personId)) lines.push({ text: `Răspundeți medicului: ${f.title}`, tone: "primary", go: { id: "followup", fuId: f.id } });
  const news = t.newDocs.filter((d) => d.personId === personId).length + t.newNotes.filter((n) => n.personId === personId).length;
  if (news) lines.push({ text: news === 1 ? "Ceva nou în fișă" : `${news} noutăți în fișă`, tone: "primary", go: { id: "person", personId } });
  return lines;
}

/** Opening a person morphs their folder into the person screen's header. */
function openPerson(dispatch: ReturnType<typeof useStore>["dispatch"], personId: PersonId) {
  const go = () => flushSync(() => dispatch({ type: "push", screen: { id: "person", personId } }));
  withViewTransition(go);
}

function Folder({ personId }: { personId: PersonId }) {
  const s = useStore();
  const t = useTodo();
  const p = personById(personId);
  const lines = waitingFor(personId, s, t);
  const next = s.appts.filter((a) => a.personId === personId && (a.status === "booked" || a.status === "confirmed")).sort((x, y) => x.day.localeCompare(y.day))[0];
  const cabinets = [...new Set(s.appts.filter((a) => a.personId === personId).map((a) => cabinetById(a.cabinetId).name))];
  return (
    <div className="grid grid-rows-[auto_1fr]">
      {/* The folder's tab: the person, in their colour. */}
      <span
        className="nmp-num flex w-fit items-center gap-2 rounded-t-[var(--r-ctl)] px-3.5 pb-1.5 pt-2 font-mono text-xs font-medium uppercase tracking-[0.04em] text-white"
        style={{ background: fam(p.color) }}
      >
        {p.short}
        <span className="font-normal normal-case tracking-normal">{p.relation === "eu" ? "eu" : `în grija mea · ${p.age} ani`}</span>
        {lines.length > 0 && (
          <span className="ml-1 min-w-5 rounded-full bg-white px-1.5 text-center text-[11px] leading-5" style={{ color: fam(p.color) }} aria-label={`${lines.length} de făcut`}>
            {lines.length}
          </span>
        )}
      </span>
      <button
        type="button"
        onClick={() => openPerson(s.dispatch, personId)}
        style={{ viewTransitionName: `person-${personId}` }}
        className="grid content-start gap-4 rounded-[var(--r-card)] rounded-tl-none border border-border-muted bg-card p-4 text-left transition-colors duration-150 active:bg-[var(--p-press)]"
      >
        <span className="flex items-center justify-between gap-3">
          <span className="font-sans text-xl font-semibold tracking-tight">{p.name}</span>
          <ChevronRight className="size-5 shrink-0 text-muted-foreground/60" />
        </span>
        {lines.length > 0 ? (
          <span className="grid gap-2">
            {lines.slice(0, 3).map((l) => (
              <span key={l.text} className="flex items-start gap-2.5 text-sm leading-snug">
                <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", l.tone === "warning" ? "bg-warning" : "bg-primary")} />
                {l.text}
              </span>
            ))}
          </span>
        ) : (
          <span className="flex items-center gap-2 text-sm text-success">
            <Check className="size-4" /> Nimic de făcut acum
          </span>
        )}
        {next && (
          <span className="flex items-center gap-3 rounded-[var(--r-ctl)] bg-[var(--p-tile)] px-3 py-2.5">
            <CalendarDays className="size-4 shrink-0 text-muted-foreground" />
            <span className="grid min-w-0">
              <span className="truncate text-sm font-medium">{next.visitType}</span>
              <span className="nmp-num font-mono text-[11px] text-muted-foreground">
                {next.date}, ora {next.time}
              </span>
            </span>
          </span>
        )}
        <span className="font-mono text-[11px] text-muted-foreground">{cabinets.join(" · ")}</span>
      </button>
    </div>
  );
}

function HomeB() {
  const s = useStore();
  const shape = useShape();
  return (
    <Page title="Familia mea" subtitle="Marți, 27 octombrie">
      <InstallBanner />
      <div className={cn("grid gap-5", shape !== "phone" && "grid-cols-2")}>
        {PERSONS.map((p) => (
          <Folder key={p.id} personId={p.id} />
        ))}
      </div>
      <Section title="Cabinetele dumneavoastră">
        <List>
          {CABINETS.map((c) => (
            <Row
              key={c.id}
              leading={<Avatar name={c.name} />}
              title={c.name}
              subtitle={c.specialty}
              meta="Scrieți"
              onClick={() => s.dispatch({ type: "push", screen: { id: "thread", cabinetId: c.id, personId: c.id === "pedia" ? "matei" : "ana" } })}
            />
          ))}
        </List>
      </Section>
    </Page>
  );
}

function PersonScreen({ personId }: { personId: PersonId }) {
  const s = useStore();
  const t = useTodo();
  const p = personById(personId);
  const [part, setPart] = React.useState<"appts" | "forms" | "record">("appts");
  const lines = waitingFor(personId, s, t);
  return (
    <div className="grid gap-5">
      {/* The folder, opened: the same surface, now the person's header. */}
      <div
        style={{ viewTransitionName: `person-${personId}`, background: famSoft(p.color) }}
        className="grid gap-4 rounded-[var(--r-card)] border border-border-muted p-5"
      >
        <div className="flex items-center gap-4">
          <Avatar person={p} size="xl" />
          <div className="grid min-w-0">
            <h1 className="truncate font-sans text-[28px] font-bold leading-tight tracking-tight">{p.name}</h1>
            <p className="font-mono text-xs" style={{ color: famInk(p.color) }}>
              {p.relation === "eu" ? "Eu" : `În grija mea · ${p.age} ani`}
            </p>
          </div>
        </div>
        {lines.length > 0 && (
          <div className="grid gap-px overflow-hidden rounded-[var(--r-ctl)] bg-border-muted">
            {lines.map((l) => (
              <button
                key={l.text}
                type="button"
                onClick={() => (l.go.id === "person" ? setPart(l.text.includes("formulare") ? "forms" : "record") : s.dispatch({ type: "push", screen: l.go }))}
                className="flex min-h-11 items-center gap-2.5 bg-card px-3 py-2 text-left text-sm transition-colors duration-150 active:bg-[var(--p-press)]"
              >
                <span className={cn("size-2 shrink-0 rounded-full", l.tone === "warning" ? "bg-warning" : "bg-primary")} />
                <span className="flex-1">{l.text}</span>
                <ChevronRight className="size-4 text-muted-foreground/60" />
              </button>
            ))}
          </div>
        )}
      </div>
      <Tabs value={part} onChange={setPart} options={[{ value: "appts", label: "Programări" }, { value: "forms", label: "Formulare" }, { value: "record", label: "Fișa" }]} />
      {part === "appts" && <AppointmentsScreen personFixed={personId} />}
      {part === "forms" && <FormsScreen personFixed={personId} />}
      {part === "record" && <RecordScreen personFixed={personId} />}
    </div>
  );
}

const variantB: Variant = {
  key: "B",
  name: "Persoana întâi",
  tabs: [
    { id: "home", label: "Acasă", icon: Home, root: { id: "home" }, badge: (t) => t.toConfirm.length + t.formsPending.length + t.followups.length },
    { id: "appts", label: "Programări", icon: CalendarDays, root: { id: "appts" } },
    { id: "msgs", label: "Mesaje", icon: MessageCircle, root: { id: "msgs" }, badge: (t) => t.unread },
    { id: "profile", label: "Profil", icon: UserRound, root: { id: "profile" } },
  ],
  render: (s) => (s.id === "home" ? <HomeB /> : s.id === "person" ? <PersonScreen personId={s.personId} /> : renderShared(s)),
  titleOf,
};

// ── Variant C: what needs me ────────────────────────────────────────────────

function FeedCard({ kicker, title, body, children, tone = "ink" }: { kicker: string; title: string; body?: string; children: React.ReactNode; tone?: "ink" | "primary" | "warning" }) {
  return (
    <div className={cn("grid gap-3 border bg-card p-4", tone === "ink" && "border-border", tone === "primary" && "border-primary", tone === "warning" && "border-warning")}>
      <span className={cn("font-mono text-[11px] uppercase tracking-[0.04em]", tone === "warning" ? "text-warning" : tone === "primary" ? "text-primary" : "text-muted-foreground")}>{kicker}</span>
      <span className="font-sans text-base font-semibold leading-snug">{title}</span>
      {body && <p className="text-sm leading-relaxed text-muted-foreground">{body}</p>}
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

function InboxC() {
  const s = useStore();
  const t = useTodo();
  const go = (screen: Screen) => s.dispatch({ type: "push", screen });
  const empty = !t.toConfirm.length && !t.formsPending.length && !t.followups.length && !t.newDocs.length && !t.newNotes.length && !t.unread;
  return (
    <Page title="Azi" subtitle="Marți, 27 octombrie">
      <InstallBanner />
      {t.toConfirm.map((a) => (
        <FeedCard key={a.id} kicker={`Programare · ${personById(a.personId).short}`} title={`${a.visitType}, ${a.date}, ora ${a.time}`} body={`${cabinetById(a.cabinetId).name} · ${a.doctor}. Confirmați că veniți.`} tone="primary">
          <NMButton size="sm" onClick={() => s.dispatch({ type: "confirm", apptId: a.id })}>
            Vin
          </NMButton>
          <NMButton size="sm" variant="ghost" onClick={() => go({ id: "move", apptId: a.id })}>
            Mută
          </NMButton>
          <NMButton size="sm" variant="link" onClick={() => go({ id: "appt", apptId: a.id })}>
            Detalii
          </NMButton>
        </FeedCard>
      ))}
      {t.formsPending.map((f) => (
        <FeedCard key={f.id} kicker={`Formular · ${personById(f.personId).short}`} title={f.name} body={`Aproximativ ${f.minutes} minute, înainte de vizita din ${s.appts.find((a) => a.id === f.appointmentId)?.date}.`} tone="warning">
          <NMButton size="sm" onClick={() => go({ id: "form", formId: f.id })}>
            Completează
          </NMButton>
        </FeedCard>
      ))}
      {FOLLOWUPS.filter((f) => !s.followupsDone.includes(f.id)).map((f) => (
        <FeedCard key={f.id} kicker={`Follow-up · ${f.doctor}`} title={f.title} body={f.due} tone="primary">
          <NMButton size="sm" onClick={() => go({ id: "followup", fuId: f.id })}>
            Răspunde
          </NMButton>
        </FeedCard>
      ))}
      {NOTES.filter((n) => !s.readNotes.includes(n.id)).map((n) => (
        <FeedCard key={n.id} kicker={`Notă de la medic · ${n.date}`} title={n.doctor} body={n.text}>
          <NMButton size="sm" variant="ghost" onClick={() => s.dispatch({ type: "readNote", noteId: n.id })}>
            Am citit
          </NMButton>
        </FeedCard>
      ))}
      {DOCS.filter((d) => !s.readDocs.includes(d.id)).map((d) => (
        <FeedCard key={d.id} kicker={`Document nou · ${cabinetById(d.cabinetId).name}`} title={d.title} body={d.date}>
          <NMButton
            size="sm"
            variant="ghost"
            onClick={() => {
              s.dispatch({ type: "readDoc", docId: d.id });
              s.dispatch({ type: "sheet", sheet: { id: "doc", docId: d.id } });
            }}
          >
            Deschide
          </NMButton>
        </FeedCard>
      ))}
      {t.unread > 0 && (
        <FeedCard kicker="Mesaj · Cardio Plus" title="Recepția v-a răspuns" body="Da, vă așteptăm de la 9:45. Vă rugăm să completați chestionarul înainte, din portal.">
          <NMButton size="sm" variant="ghost" onClick={() => go({ id: "thread", cabinetId: "cardio", personId: "ana" })}>
            Răspunde
          </NMButton>
        </FeedCard>
      )}
      {empty && <Empty>Gata pentru azi. Nimic nu vă așteaptă.</Empty>}
    </Page>
  );
}

const MONTH = [
  { label: "Octombrie 2026", offset: 3, days: 31, month: "10" },
  { label: "Noiembrie 2026", offset: 6, days: 30, month: "11" },
];

function CalendarC() {
  const s = useStore();
  const [m, setM] = React.useState(0);
  const [day, setDay] = React.useState("2026-10-28");
  const month = MONTH[m];
  const dayKey = (d: number) => `2026-${month.month}-${String(d).padStart(2, "0")}`;
  const onDay = s.appts.filter((a) => a.day === day && a.status !== "cancelled");
  return (
    <Page
      title="Calendar"
      action={
        <NMButton size="sm" onClick={() => s.dispatch({ type: "push", screen: { id: "new" } })}>
          <Plus /> Nouă
        </NMButton>
      }
    >
      <PersonChips />
      <div className="grid gap-2 border border-border bg-card p-3">
        <div className="flex items-center justify-between">
          <button type="button" className="px-2 font-mono text-sm" onClick={() => setM(0)} disabled={m === 0}>
            ‹
          </button>
          <span className="font-sans text-base font-semibold">{month.label}</span>
          <button type="button" className="px-2 font-mono text-sm" onClick={() => setM(1)} disabled={m === 1}>
            ›
          </button>
        </div>
        <div className="grid grid-cols-7 text-center font-mono text-[10px] uppercase text-muted-foreground">
          {["L", "M", "M", "J", "V", "S", "D"].map((d, i) => (
            <span key={i}>{d}</span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-y-1 text-center">
          {Array.from({ length: month.offset }).map((_, i) => (
            <span key={`e${i}`} />
          ))}
          {Array.from({ length: month.days }).map((_, i) => {
            const d = i + 1;
            const key = dayKey(d);
            const appts = s.appts.filter((a) => a.day === key && a.status !== "cancelled" && (s.person === "all" || a.personId === s.person));
            return (
              <button key={d} type="button" onClick={() => setDay(key)} className={cn("mx-auto grid size-10 place-items-center font-mono text-sm", key === day && "bg-ink text-white", key === "2026-10-27" && key !== day && "text-primary")}>
                <span>{d}</span>
                <span className="-mt-2 flex gap-0.5">
                  {appts.map((a) => (
                    <span key={a.id} className={cn("size-1.5 rounded-full", a.personId === "ana" ? "bg-ink" : "bg-primary", key === day && "bg-white")} />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
        <div className="flex gap-4 font-mono text-[10px] text-muted-foreground">
          <span className="flex items-center gap-1"><span className="size-1.5 rounded-full bg-ink" /> Ana</span>
          <span className="flex items-center gap-1"><span className="size-1.5 rounded-full bg-primary" /> Matei</span>
        </div>
      </div>
      <Section title={day === "2026-10-27" ? "Azi" : "Ziua aleasă"}>{onDay.length ? <div className="grid gap-3">{onDay.map((a) => <ApptCard key={a.id} a={a} />)}</div> : <Empty>Nicio programare în această zi</Empty>}</Section>
    </Page>
  );
}

const variantC: Variant = {
  key: "C",
  name: "De făcut",
  tabs: [
    { id: "inbox", label: "Azi", icon: Inbox, root: { id: "inbox" }, badge: (t) => t.toConfirm.length + t.formsPending.length + t.followups.length + t.newDocs.length + t.newNotes.length },
    { id: "calendar", label: "Calendar", icon: CalendarDays, root: { id: "calendar" } },
    { id: "record", label: "Dosar", icon: FolderHeart, root: { id: "record" } },
    { id: "msgs", label: "Mesaje", icon: MessageCircle, root: { id: "msgs" }, badge: (t) => t.unread },
    { id: "profile", label: "Profil", icon: UserRound, root: { id: "profile" } },
  ],
  render: (s) => (s.id === "inbox" ? <InboxC /> : s.id === "calendar" ? <CalendarC /> : renderShared(s)),
  titleOf: (s) => (s.id === "record" ? "Dosar" : titleOf(s)),
};

export const VARIANTS: Variant[] = [variantA, variantB, variantC];
