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
    // The sign-in page redirects a signed-in visitor: captured signed out.
    signedOut: true,
    setup: async (page) => {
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
      cabinet: "data-doc:cabinet-curent",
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
    // Tall enough for Semnal sonor and Salvează at the bottom of the tab.
    viewport: { width: 1440, height: 1120 },
    setup: async (page) => {
      await openProfileTab("Notificări")(page);
      // The preferences load after the tab opens.
      await page.getByText("Tipuri de notificări").waitFor();
    },
    planned: true,
    note: "Profil › Notificări: tabelul canalelor și semnalul sonor. Push nu apare în demo (fără chei VAPID).",
    targets: {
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
    // The cabinet list opens for an administrator (canSwitchCabinet). The demo
    // never lists other cabinets, so the list shows only Organizație nouă.
    persona: "admin",
    route: "/dashboard",
    setup: async (page) => {
      await page.locator('[data-doc="cabinet-curent"]').click();
      await page.locator('[data-doc="lista-cabinete"]').waitFor();
    },
    planned: true,
    note: "Lista cabinetelor deschisă din bara de sus (administrator). În demo lista arată doar Organizație nouă.",
    targets: {
      cabinet: "data-doc:cabinet-curent",
      lista: "data-doc:lista-cabinete",
      "organizatie-noua": "data-doc:organizatie-noua",
    },
  },
];
