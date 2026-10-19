import type { Page } from "@playwright/test";

import type { ShotDef } from "./types";

// Opens one tab of the profile page (/profile).
function openProfileTab(name: string) {
  return async (page: Page) => {
    await page.getByRole("tab", { name }).click();
  };
}

export const PRIMII_PASI: ShotDef[] = [
  {
    id: "primii-pasi/autentificare",
    persona: "medic",
    route: "/sign-in",
    // The sign-in page redirects a signed-in visitor to /dashboard: drop the
    // persona's session for this capture only.
    setup: async (page) => {
      await page.context().clearCookies();
      await page.goto("/sign-in");
      await page.getByRole("button", { name: "Continuă cu email" }).waitFor();
    },
    planned: true,
    note: "Pagina Autentificare, deconectat, câmpul Email gol.",
    targets: {
      google: 'role=button[name="Continuă cu Google"]',
      email: 'role=textbox[name="Email"]',
      "continua-email": 'role=button[name="Continuă cu email"]',
    },
  },
  {
    id: "primii-pasi/meniu",
    persona: "medic",
    route: "/dashboard",
    planned: true,
    note: "Pagina Azi a unui medic, meniul deschis; clopoțelul cu cel puțin o notificare.",
    targets: {
      meniu: '[data-sidebar="sidebar"]',
      "meniu-azi": 'role=link[name="Azi"]',
      cabinet: 'role=button[name="Schimbă cabinetul"]',
      clopotel: 'a[href="/notifications"]',
      profil: '[data-sidebar="footer"] a[href="/profile"]',
    },
  },
  {
    id: "primii-pasi/azi",
    persona: "medic",
    route: "/dashboard",
    planned: true,
    note: "Azi pentru un medic cu 3–4 programări azi și cel puțin o schiță în coada de revizuire.",
    targets: {
      programari: "text=Programările de azi",
      coada: "text=/de revizuit|Coada de revizuire/",
    },
  },
  {
    id: "primii-pasi/azi-receptie",
    persona: "receptie",
    route: "/dashboard",
    planned: true,
    note: "Azi pentru recepție: cel puțin un pacient cu formulare necompletate (În așteptare).",
    targets: {
      formulare: "text=Formulare de completat",
      "vezi-formularele": 'role=button[name="Vezi formularele"] >> nth=0',
    },
  },
  {
    id: "primii-pasi/notificari",
    persona: "medic",
    route: "/notifications",
    planned: true,
    note: "Centrul de notificări cu 2–3 notificări, dintre care una cu prioritate ridicată și una cu butonul Închide.",
    targets: {
      clopotel: 'a[href="/notifications"]',
      lista: "text=Centrul de notificări",
      "buton-inchide": 'role=button[name="Închide"] >> nth=0',
    },
  },
  {
    id: "primii-pasi/notificari-preferinte",
    persona: "medic",
    route: "/profile",
    setup: openProfileTab("Notificări"),
    planned: true,
    note: "Profil › Notificări: tabelul canalelor și semnalul sonor (push disponibil dacă e configurat).",
    targets: {
      push: "text=Notificări push pe acest dispozitiv",
      tabel: "text=Tipuri de notificări",
      sunet: "text=Semnal sonor >> nth=0",
      salveaza: 'role=button[name="Salvează"]',
    },
  },
  {
    id: "primii-pasi/profil",
    persona: "medic",
    route: "/profile",
    planned: true,
    note: "Profil › Date personale al unui medic, cu parafa completată.",
    targets: {
      fotografie: 'role=button[name="Schimbă fotografia"]',
      prenume: 'role=textbox[name="Prenume"]',
      parafa: 'role=textbox[name="Cod parafă"]',
      deconectare: 'role=button[name="Deconectare"]',
    },
  },
  {
    id: "primii-pasi/preferinte",
    persona: "medic",
    route: "/profile",
    setup: openProfileTab("Preferințe"),
    planned: true,
    note: "Profil › Preferințe: temă, limbă, sfaturi contextuale.",
    targets: {
      tema: 'role=radiogroup[name="Temă"]',
      limba: 'role=radiogroup[name="Limbă"]',
      sfaturi: 'role=switch[name="Sfaturi contextuale"]',
    },
  },
  {
    id: "primii-pasi/schimbare-cabinet",
    persona: "medic",
    route: "/dashboard",
    setup: async (page) => {
      await page.getByRole("button", { name: "Schimbă cabinetul" }).click();
      await page.getByRole("menu").waitFor();
    },
    planned: true,
    note: "Lista cabinetelor deschisă; persona trebuie să fie membră în cel puțin două cabinete demo.",
    targets: {
      cabinet: 'role=button[name="Schimbă cabinetul"]',
      lista: "role=menu",
      "organizatie-noua": 'role=menuitem[name=/Organizație nouă/]',
    },
  },
];
