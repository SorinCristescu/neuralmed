import type { Page } from "@playwright/test";

import type { ShotDef } from "./types";

// Platform HQ screens (/platform/*). Captured as the "platforma" persona — a
// super-admin, so every menu entry and every edit button is visible.

// Opens the first client in the Clienți table (demo cabinet).
async function openFirstClient(page: Page) {
  await page.getByRole("link", { name: /^Detalii / }).first().click();
  await page.getByText("Recepție AI").waitFor();
}

// Opens the first template of the library in the builder.
async function openFirstTemplate(page: Page) {
  await page.locator('a[href^="/platform/templates/"]').first().click();
  await page.getByText("Secțiuni formular").waitFor();
}

export const PLATFORMA: ShotDef[] = [
  {
    id: "platforma/azi",
    persona: "platforma",
    route: "/platform/today",
    planned: true,
    note: "Pagina Azi: cele șase cifre de sus, Onboarding și De făcut.",
    targets: {
      meniu: 'role=link[name="Azi"]',
      cifre: "text=Clienți total",
      onboarding: "text=Onboarding",
      "de-facut": "text=De făcut",
    },
  },
  {
    id: "platforma/clienti",
    persona: "platforma",
    route: "/platform/clients",
    planned: true,
    note: "Lista Clienți, cu cel puțin cabinetul demo. Săgeata arată spre butonul de detalii al primului rând.",
    targets: {
      meniu: 'role=link[name="Clienți"]',
      tabel: "role=table",
      detalii: "role=link[name=/^Detalii /] >> nth=0",
    },
  },
  {
    id: "platforma/client-receptie-ai",
    persona: "platforma",
    route: "/platform/clients",
    setup: openFirstClient,
    planned: true,
    note: "Fișa cabinetului demo: datele, blocul Recepție AI cu cei trei pași și lista de membri.",
    targets: {
      date: "text=Specialitate",
      "pas-1": 'role=button[name=/Alocă număr Twilio/]',
      "pas-2": 'role=button[name=/redirecționare|Retrage verificarea/]',
      "pas-3": 'role=button[name=/recepția AI/]',
      membri: "text=/^Membri \\(/",
    },
  },
  {
    id: "platforma/utilizatori",
    persona: "platforma",
    route: "/platform/users",
    planned: true,
    note: "Lista Utilizatori cu căutarea, filtrul de status, sortarea și butonul Filtrează.",
    mask: ["role=table"],
    targets: {
      cautare: 'role=searchbox',
      filtreaza: 'role=button[name="Filtrează"]',
      tabel: "role=table",
    },
  },
  {
    id: "platforma/baze-de-date",
    persona: "platforma",
    route: "/platform/databases",
    planned: true,
    note: "Baze de date, tabul Medicamente: Nomenclator ANMDMR cu Re-sincronizează și lista medicamentelor.",
    targets: {
      taburi: "role=tablist",
      "tab-medicamente": 'role=tab[name="Medicamente"]',
      resincronizeaza: 'role=button[name="Re-sincronizează"]',
      anomalii: "text=/rezolvă/",
    },
  },
  {
    id: "platforma/anomalii",
    persona: "platforma",
    route: "/platform/databases/anomalies",
    planned: true,
    note: "Anomalii de sincronizare cu cel puțin o anomalie deschisă (Aplică snapshotul / Respinge).",
    targets: {
      explicatie: "text=/O anomalie blocă/",
      aplica: 'role=button[name="Aplică snapshotul"] >> nth=0',
      respinge: 'role=button[name="Respinge"] >> nth=0',
    },
  },
  {
    id: "platforma/sabloane",
    persona: "platforma",
    route: "/platform/templates",
    planned: true,
    note: "Biblioteca Șabloane, grupată pe tipuri, cu etichetele Publicat / Nepublicat și butonul Șablon nou.",
    targets: {
      "sablon-nou": 'role=button[name="Șablon nou"]',
      grup: "text=/^Consimțăminte \\(/",
      stare: "text=Publicat >> nth=0",
    },
  },
  {
    id: "platforma/sablon-nou",
    persona: "platforma",
    route: "/platform/templates",
    setup: async (page) => {
      await page.getByRole("button", { name: "Șablon nou" }).click();
      await page.getByRole("dialog").waitFor();
    },
    clipTo: "role=dialog",
    planned: true,
    note: "Dialogul Șablon nou, cu tipul Document medical ales (apare și Documentul produs).",
    targets: {
      tip: "#pt-kind",
      document: "#pt-doc",
      nume: "#pt-name",
      creeaza: 'role=button[name="Creează și deschide"]',
    },
  },
  {
    id: "platforma/editor-sablon",
    persona: "platforma",
    route: "/platform/templates",
    setup: openFirstTemplate,
    planned: true,
    note: "Editorul unui șablon publicat: Secțiuni formular, Proprietăți / Previzualizare, starea salvării și Publică.",
    targets: {
      sectiuni: "text=Secțiuni formular",
      proprietati: 'role=tab[name="Proprietăți"]',
      previzualizare: 'role=tab[name="Previzualizare"]',
      "adauga-sectiune": 'role=button[name="Adaugă secțiune"]',
      publica: 'role=button[name="Publică"]',
    },
  },
  {
    id: "platforma/publicare-sablon",
    persona: "platforma",
    route: "/platform/templates",
    setup: async (page) => {
      await openFirstTemplate(page);
      await page.getByRole("button", { name: "Publică" }).click();
      await page.getByRole("dialog").waitFor();
    },
    clipTo: "role=dialog",
    planned: true,
    note: "Dialogul de publicare al unui șablon: nota pentru cabinete și bifa Modificare impusă legal.",
    targets: {
      nota: "#pt-note",
      "impusa-legal": 'role=checkbox',
      confirma: 'role=button[name=/^Publică v/]',
      anuleaza: 'role=button[name="Anulează"]',
    },
  },
  {
    id: "platforma/campanii",
    persona: "platforma",
    route: "/platform/campaigns",
    planned: true,
    note: "Campanii: cererile de demo (dacă există) și cabinetele țintă grupate pe etape.",
    targets: {
      "cabinet-nou": 'role=button[name="Cabinet nou"]',
      import: 'role=button[name="Import CSV"]',
      "opt-out": 'role=button[name="Registru opt-out"]',
    },
  },
  {
    id: "platforma/facturare",
    persona: "platforma",
    route: "/platform/billing",
    planned: true,
    note: "Abonamente clienți: un rând pe cabinet, cu planul, starea și linkul Stripe.",
    targets: {
      meniu: 'role=link[name="Facturare"]',
      stripe: "role=link[name=/Stripe/] >> nth=0",
    },
  },
  {
    id: "platforma/setari",
    persona: "platforma",
    route: "/platform/settings",
    planned: true,
    note: "Echipa platformei: formularul de invitație (Email, rol, Invită) și lista echipei.",
    targets: {
      email: "#staff-email",
      invita: 'role=button[name="Invită"]',
      tabel: "role=table",
    },
  },
];
