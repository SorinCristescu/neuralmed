"use client";

// PROTOTYPE (#81), throwaway: in-memory state and app-style navigation. Each
// tab keeps its own stack of screens, like a native app: tapping the active
// tab pops back to its root.

import * as React from "react";

import {
  APPOINTMENTS,
  DOCS,
  FOLLOWUPS,
  FORMS,
  NOTES,
  THREADS,
  type Appointment,
  type Form,
  type PersonId,
  type Thread,
} from "./data";

export type Screen =
  | { id: "home" }
  | { id: "appts" }
  | { id: "appt"; apptId: string }
  | { id: "move"; apptId: string }
  | { id: "new" }
  | { id: "forms" }
  | { id: "form"; formId: string }
  | { id: "msgs" }
  | { id: "thread"; cabinetId: string; personId: PersonId }
  | { id: "record" }
  | { id: "visits" }
  | { id: "visit"; apptId: string }
  | { id: "labs" }
  | { id: "lab"; labId: string }
  | { id: "docs" }
  | { id: "notes" }
  | { id: "rx" }
  | { id: "consents" }
  | { id: "declarations" }
  | { id: "followup"; fuId: string }
  | { id: "profile" }
  | { id: "prefs" }
  | { id: "install" }
  | { id: "personal" }
  | { id: "person"; personId: PersonId }
  | { id: "calendar" }
  | { id: "inbox" };

export type Overlay = "signin" | "link" | "welcome" | "nocabinet" | null;
export type Sheet =
  | { id: "confirm"; apptId: string }
  | { id: "cancel"; apptId: string }
  | { id: "person" }
  | { id: "install" }
  | { id: "doc"; docId: string }
  | null;

export type PersonFilter = "all" | PersonId;

type State = {
  appts: Appointment[];
  forms: Form[];
  threads: Thread[];
  readDocs: string[];
  readNotes: string[];
  followupsDone: string[];
  prefs: { push: boolean; recall: boolean; installed: boolean };
  person: PersonFilter;
  tab: string;
  stacks: Record<string, Screen[]>;
  sheet: Sheet;
  overlay: Overlay;
  toast: string | null;
};

type Action =
  | { type: "init"; tabs: { id: string; root: Screen }[] }
  | { type: "tab"; tab: string }
  | { type: "push"; screen: Screen; tab?: string }
  | { type: "back" }
  | { type: "sheet"; sheet: Sheet }
  | { type: "overlay"; overlay: Overlay }
  | { type: "toast"; text: string | null }
  | { type: "person"; person: PersonFilter }
  | { type: "confirm"; apptId: string }
  | { type: "cancel"; apptId: string }
  | { type: "move"; apptId: string; date: string; time: string }
  | { type: "book"; appt: Appointment }
  | { type: "form"; formId: string }
  | { type: "send"; cabinetId: string; personId: PersonId; text: string }
  | { type: "readThread"; cabinetId: string; personId: PersonId }
  | { type: "readDoc"; docId: string }
  | { type: "readNote"; noteId: string }
  | { type: "followup"; fuId: string }
  | { type: "pref"; key: keyof State["prefs"]; value: boolean };

const initial: State = {
  appts: APPOINTMENTS,
  forms: FORMS,
  threads: THREADS,
  readDocs: DOCS.filter((d) => !d.isNew).map((d) => d.id),
  readNotes: NOTES.filter((n) => !n.isNew).map((n) => n.id),
  followupsDone: FOLLOWUPS.filter((f) => f.done).map((f) => f.id),
  prefs: { push: true, recall: true, installed: false },
  person: "all",
  tab: "",
  stacks: {},
  sheet: null,
  overlay: null,
  toast: null,
};

function reduce(s: State, a: Action): State {
  switch (a.type) {
    case "init":
      return { ...s, tab: a.tabs[0].id, stacks: Object.fromEntries(a.tabs.map((t) => [t.id, [t.root]])) };
    case "tab":
      // Tapping the active tab pops back to its root, as in iOS.
      if (a.tab === s.tab) return { ...s, stacks: { ...s.stacks, [a.tab]: s.stacks[a.tab].slice(0, 1) } };
      return { ...s, tab: a.tab, sheet: null };
    case "push": {
      const tab = a.tab ?? s.tab;
      const stack = a.tab && a.tab !== s.tab ? s.stacks[tab].slice(0, 1) : s.stacks[tab];
      return { ...s, tab, sheet: null, stacks: { ...s.stacks, [tab]: [...stack, a.screen] } };
    }
    case "back": {
      const stack = s.stacks[s.tab];
      return stack.length > 1 ? { ...s, stacks: { ...s.stacks, [s.tab]: stack.slice(0, -1) } } : s;
    }
    case "sheet":
      return { ...s, sheet: a.sheet };
    case "overlay":
      return { ...s, overlay: a.overlay, sheet: null };
    case "toast":
      return { ...s, toast: a.text };
    case "person":
      return { ...s, person: a.person, sheet: null };
    case "confirm":
      return { ...s, sheet: null, toast: "Prezența a fost confirmată. Cabinetul a fost anunțat.", appts: s.appts.map((x) => (x.id === a.apptId ? { ...x, status: "confirmed" } : x)) };
    case "cancel":
      return { ...s, sheet: null, toast: "Programarea a fost anulată. Ați primit confirmarea pe email.", appts: s.appts.map((x) => (x.id === a.apptId ? { ...x, status: "cancelled" } : x)) };
    case "move": {
      const stack = s.stacks[s.tab];
      return {
        ...s,
        toast: `Programarea a fost mutată: ${a.date}, ora ${a.time}.`,
        appts: s.appts.map((x) => (x.id === a.apptId ? { ...x, date: a.date, time: a.time, status: "booked" } : x)),
        stacks: { ...s.stacks, [s.tab]: stack.slice(0, -1) },
      };
    }
    case "book": {
      const stack = s.stacks[s.tab];
      return { ...s, toast: "Programarea a fost făcută. Ați primit confirmarea pe email.", appts: [...s.appts, a.appt], stacks: { ...s.stacks, [s.tab]: [...stack.slice(0, -1), { id: "appt", apptId: a.appt.id }] } };
    }
    case "form": {
      const stack = s.stacks[s.tab];
      return { ...s, toast: "Formularul a fost trimis cabinetului.", forms: s.forms.map((f) => (f.id === a.formId ? { ...f, status: "completed", completedAt: "azi" } : f)), stacks: { ...s.stacks, [s.tab]: stack.slice(0, -1) } };
    }
    case "send":
      return {
        ...s,
        threads: s.threads.map((t) =>
          t.cabinetId === a.cabinetId && t.personId === a.personId
            ? { ...t, messages: [...t.messages, { id: `m${Date.now()}`, from: "patient", author: "Ana Popescu", text: a.text, time: "acum" }] }
            : t,
        ),
      };
    case "readThread":
      return { ...s, threads: s.threads.map((t) => (t.cabinetId === a.cabinetId && t.personId === a.personId ? { ...t, unread: 0 } : t)) };
    case "readDoc":
      return s.readDocs.includes(a.docId) ? s : { ...s, readDocs: [...s.readDocs, a.docId] };
    case "readNote":
      return s.readNotes.includes(a.noteId) ? s : { ...s, readNotes: [...s.readNotes, a.noteId] };
    case "followup": {
      const stack = s.stacks[s.tab];
      return { ...s, toast: "Mulțumim. Răspunsul a ajuns la medic.", followupsDone: [...s.followupsDone, a.fuId], stacks: { ...s.stacks, [s.tab]: stack.slice(0, -1) } };
    }
    case "pref":
      return { ...s, prefs: { ...s.prefs, [a.key]: a.value }, toast: a.key === "installed" ? "Aplicația NeuralMed a fost instalată." : null };
  }
}

type Store = State & { dispatch: React.Dispatch<Action>; screen: Screen; depth: number };

const Ctx = React.createContext<Store | null>(null);

export function StoreProvider({ tabs, children }: { tabs: { id: string; root: Screen }[]; children: React.ReactNode }) {
  const [state, dispatch] = React.useReducer(reduce, initial, (s) => reduce(s, { type: "init", tabs }));
  React.useEffect(() => {
    if (!state.toast) return;
    const t = setTimeout(() => dispatch({ type: "toast", text: null }), 3200);
    return () => clearTimeout(t);
  }, [state.toast]);
  const stack = state.stacks[state.tab] ?? [tabs[0].root];
  const value = { ...state, dispatch, screen: stack[stack.length - 1], depth: stack.length };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const s = React.useContext(Ctx);
  if (!s) throw new Error("useStore outside StoreProvider");
  return s;
}

/** What still needs the patient, for badges and the to-do lists. */
export function useTodo() {
  const s = useStore();
  const inScope = (p: PersonId) => s.person === "all" || s.person === p;
  const toConfirm = s.appts.filter((a) => a.status === "booked" && inScope(a.personId) && a.day >= "2026-10-27");
  const formsPending = s.forms.filter((f) => f.status === "pending" && inScope(f.personId));
  const formsInOffice = s.forms.filter((f) => f.status === "in_office" && inScope(f.personId));
  const unread = s.threads.filter((t) => inScope(t.personId)).reduce((n, t) => n + t.unread, 0);
  const newDocs = DOCS.filter((d) => !s.readDocs.includes(d.id) && inScope(d.personId));
  const newNotes = NOTES.filter((n) => !s.readNotes.includes(n.id) && inScope(n.personId));
  const followups = FOLLOWUPS.filter((f) => !s.followupsDone.includes(f.id) && inScope(f.personId));
  return { toConfirm, formsPending, formsInOffice, unread, newDocs, newNotes, followups };
}
