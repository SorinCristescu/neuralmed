import type { T } from "./types";

// Every cookie and browser-storage key the site and app write. All are
// strictly necessary or remember a choice the user made, so they are exempt
// from consent (Law 506/2004 art. 4(5)) and no cookie banner is needed.
// Adding an analytics or advertising cookie changes that: ask consent first.

export type StorageItem = { name: string; kind: T; purpose: T; lifetime: T };

const COOKIE: T = { ro: "Cookie", en: "Cookie" };
const LOCAL: T = { ro: "Stocare locală", en: "Local storage" };
const YEAR: T = { ro: "1 an", en: "1 year" };
const UNTIL_CLEARED: T = { ro: "Până la ștergere", en: "Until cleared" };

export const STORAGE_ITEMS: StorageItem[] = [
  {
    name: "__session, __client_uat, __clerk_*",
    kind: { ro: "Cookie + stocare locală", en: "Cookie + local storage" },
    purpose: { ro: "Sesiunea de autentificare și protecția împotriva roboților (Clerk)", en: "Sign-in session and bot protection (Clerk)" },
    lifetime: { ro: "Sesiune / până la deconectare", en: "Session / until sign-out" },
  },
  {
    name: "nm-lang",
    kind: { ro: "Cookie + stocare locală", en: "Cookie + local storage" },
    purpose: { ro: "Limba aleasă (RO/EN)", en: "Chosen language (RO/EN)" },
    lifetime: YEAR,
  },
  {
    name: "nm-theme",
    kind: LOCAL,
    purpose: { ro: "Tema aleasă (luminos/întunecat)", en: "Chosen theme (light/dark)" },
    lifetime: UNTIL_CLEARED,
  },
  {
    name: "nm-tooltips",
    kind: COOKIE,
    purpose: { ro: "Preferința pentru indicii în aplicație", en: "In-app hints preference" },
    lifetime: YEAR,
  },
  {
    name: "sidebar_state",
    kind: COOKIE,
    purpose: { ro: "Meniul lateral deschis sau închis", en: "Sidebar open or closed" },
    lifetime: { ro: "7 zile", en: "7 days" },
  },
  {
    name: "nm-calendar-prefs",
    kind: LOCAL,
    purpose: { ro: "Vizualizarea aleasă în calendar", en: "Chosen calendar view" },
    lifetime: UNTIL_CLEARED,
  },
  {
    name: "nm_demo_welcomed, nm_demo_prospect",
    kind: COOKIE,
    purpose: { ro: "Accesul la cabinetul demo", en: "Access to the demo practice" },
    lifetime: { ro: "Până la 1 an", en: "Up to 1 year" },
  },
  {
    name: "nm_kiosk",
    kind: COOKIE,
    purpose: { ro: "Asocierea tabletei de recepție cu cabinetul", en: "Pairing the reception tablet with the practice" },
    lifetime: { ro: "90 de zile", en: "90 days" },
  },
  {
    name: "nm-visit-*",
    kind: LOCAL,
    purpose: {
      ro: "Reluarea unei înregistrări de consultație întrerupte (contoare, fără audio)",
      en: "Resuming an interrupted consultation recording (counters, no audio)",
    },
    lifetime: UNTIL_CLEARED,
  },
  {
    name: "neuralmed-offline",
    kind: { ro: "IndexedDB", en: "IndexedDB" },
    purpose: {
      ro: "Nota manuală completată fără internet, până se sincronizează",
      en: "A manual note filled in offline, until it syncs",
    },
    lifetime: { ro: "Până la sincronizare", en: "Until synced" },
  },
];
