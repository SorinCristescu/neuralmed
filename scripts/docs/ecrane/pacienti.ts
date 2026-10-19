import type { Page } from "@playwright/test";

import type { ShotDef } from "./types";

// Opens the first patient in the list (the demo seed sorts the fictional
// patients so the first one has a full record: allergies, history, lab
// results, issued documents, a pending patient proposal).
async function openFirstPatient(page: Page) {
  await page.locator("table tbody tr").first().getByRole("link").click();
  await page.waitForURL(/\/patients\/[^/?]+/);
  await page.getByRole("tab").first().waitFor();
}

async function openPatientTab(page: Page, tab: string) {
  await openFirstPatient(page);
  await page.getByRole("tab", { name: tab }).click();
  await page.getByRole("tabpanel").waitFor();
}

export const PACIENTI: ShotDef[] = [
  {
    id: "pacienti/lista",
    persona: "medic",
    route: "/patients",
    planned: true,
    note: "Lista pacienților din cabinetul demo, cu cel puțin 5 pacienți fictivi.",
    targets: {
      cautare: 'role=searchbox[name="Căutare pacienți"]',
      "buton-pacient-nou": 'role=button[name="Pacient nou"]',
      "primul-pacient": "table tbody tr >> nth=0",
    },
  },
  {
    id: "pacienti/pacient-nou",
    persona: "medic",
    route: "/patients",
    setup: async (page) => {
      await page.getByRole("button", { name: "Pacient nou" }).click();
      await page.getByRole("dialog").waitFor();
    },
    clipTo: "role=dialog",
    planned: true,
    note: "Dialogul Pacient nou, gol.",
    targets: {
      dialog: "role=dialog",
      "camp-prenume": 'role=textbox[name="Prenume"]',
      "buton-inregistreaza": 'role=button[name="Înregistrează pacientul"]',
    },
  },
  {
    id: "pacienti/fisa-medicala",
    persona: "medic",
    route: "/patients",
    setup: (page) => openPatientTab(page, "Fișa medicală"),
    planned: true,
    note: "Primul pacient demo, tabul Fișa medicală, cu date de identificare, 1–2 alergii (una neconfirmată) și antecedente.",
    targets: {
      "tab-fisa": 'role=tab[name="Fișa medicală"]',
      "sectiune-identificare": 'h2:has-text("Date de identificare și asigurare")',
      "sectiune-alergii": 'h2:has-text("Alergii (")',
      "sectiune-antecedente": 'h2:has-text("Antecedente")',
    },
  },
  {
    id: "pacienti/propuneri",
    persona: "medic",
    route: "/patients",
    setup: (page) => openPatientTab(page, "Fișa medicală"),
    planned: true,
    note: "Primul pacient demo, secțiunea De la pacient: o alergie declarată neconfirmată și o propunere de modificare a adresei din fișa de preconsultație.",
    targets: {
      "sectiune-de-la-pacient": 'h2:has-text("De la pacient")',
      "buton-confirma-declaratie": 'role=button[name="Confirmă"]',
      "camp-motiv": 'role=textbox[name="Motivul deciziei"]',
      "buton-accepta": 'role=button[name="Acceptă"]',
      "buton-respinge": 'role=button[name="Respinge"]',
    },
  },
  {
    id: "pacienti/analize",
    persona: "medic",
    route: "/patients",
    setup: (page) => openPatientTab(page, "Analize"),
    planned: true,
    note: "Primul pacient demo, tabul Analize: un rezultat confirmat, unul în schiță și un buletin PDF încărcat.",
    targets: {
      "tab-analize": 'role=tab[name="Analize"]',
      "buton-adauga-rezultat": 'role=button[name="Adaugă rezultat"]',
      "buton-confirma-valoare": 'role=button[name="Confirmă valoarea"]',
      "optiune-whatsapp": "role=checkbox",
      "buton-incarca-document": 'role=button[name="Încarcă document"]',
    },
  },
  {
    id: "pacienti/documente",
    persona: "medic",
    route: "/patients",
    setup: (page) => openPatientTab(page, "Documente"),
    planned: true,
    note: "Primul pacient demo, tabul Documente, cu 2–3 documente emise (scrisoare medicală, scrisoare de trimitere).",
    targets: {
      "tab-documente": 'role=tab[name="Documente"]',
      "lista-documente": "role=tabpanel",
    },
  },
  {
    id: "pacienti/consimtaminte",
    persona: "medic",
    route: "/patients",
    setup: (page) => openPatientTab(page, "Consimțăminte"),
    planned: true,
    note: "Primul pacient demo, tabul Consimțăminte: două consimțăminte active și unul Lipsă.",
    targets: {
      "tab-consimtaminte": 'role=tab[name="Consimțăminte"]',
      "buton-colecteaza": 'role=button[name="Colectează"]',
      "buton-revoca": 'role=button[name="Revocă"]',
    },
  },
  {
    id: "pacienti/colectare-consimtamant",
    persona: "medic",
    route: "/patients",
    setup: async (page) => {
      await openPatientTab(page, "Consimțăminte");
      await page.getByRole("button", { name: "Colectează" }).first().click();
      await page.getByRole("dialog").waitFor();
    },
    clipTo: "role=dialog",
    planned: true,
    note: "Dialogul Colectare consimțământ, cu un formular de consimțământ publicat preselectat.",
    targets: {
      dialog: "role=dialog",
      "text-consimtamant": 'role=combobox[name="Text consimțământ"]',
      "buton-confirm": 'role=button[name="Confirm — pacientul a fost de acord"]',
    },
  },
  {
    id: "pacienti/istoric-extern",
    persona: "medic",
    route: "/patients",
    setup: (page) => openPatientTab(page, "Istoric vizite"),
    planned: true,
    note: "Necesită PORTABILITY_ENABLED și un pacient demo care a acordat acces la rezumatele altui cabinet demo. Tabul Istoric vizite, secțiunea Istoric extern.",
    targets: {
      "istoric-extern": 'section:has(h2:has-text("Istoric extern"))',
    },
  },
  {
    id: "pacienti/medicatie",
    persona: "medic",
    route: "/medications",
    setup: async (page) => {
      await page
        .getByRole("searchbox", { name: "Caută medicament sau substanță" })
        .fill("paracetamol");
      const first = page.locator("main ul li button").first();
      await first.waitFor();
      await first.click();
    },
    planned: true,
    note: "Pagina Medicație, căutare „paracetamol”, primul rezultat deschis (linkul RCP vizibil).",
    targets: {
      cautare: 'role=searchbox[name="Caută medicament sau substanță"]',
      "primul-rezultat": "main ul li >> nth=0",
      "link-rcp": "text=Vezi informațiile oficiale",
    },
  },
];
