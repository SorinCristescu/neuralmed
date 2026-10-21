import type { Page } from "@playwright/test";

import type { ShotDef } from "./types";

// Opens one demo patient by name (search, then the row's link) and, if
// given, one tab of the record. Each shot names the patient whose record has
// the documented state; "the first row" changes with the alphabet.
async function openPatient(page: Page, fullName: string, tab?: string) {
  const family = fullName.split(" ").slice(-1)[0];
  await page.getByRole("searchbox", { name: "Căutare pacienți" }).fill(family);
  await page
    .getByRole("row", { name: new RegExp(`^${fullName} `) })
    .getByRole("link")
    .first()
    .click();
  await page.waitForURL(/\/patients\/[^/?]+/, { timeout: 45_000 });
  await page.getByRole("tab").first().waitFor({ timeout: 30_000 });
  if (tab) {
    await page.getByRole("tab", { name: tab }).click();
    await page.getByRole("tabpanel", { name: tab }).waitFor();
  }
}

// Demo patients of Dr. Ioana Marin (the "medic" persona) with the state each
// shot needs (src/lib/demo/blueprint).
const WITH_UNCONFIRMED_ALLERGY = "Carmen Țurcanu";
const WITH_PROPOSAL = "Elisabeta Matei";
const WITH_ISSUED_DOCUMENTS = "Ilinca Zaharia";
const WITH_LABS = "Sofia Pârvu";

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
    setup: (page) => openPatient(page, WITH_UNCONFIRMED_ALLERGY, "Fișa medicală"),
    planned: true,
    note: "Carmen Țurcanu, tabul Fișa medicală: date de identificare, o alergie declarată neconfirmată și antecedente.",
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
    setup: (page) => openPatient(page, WITH_PROPOSAL, "Fișa medicală"),
    planned: true,
    note: "Elisabeta Matei, secțiunea De la pacient: o propunere de modificare a adresei din fișa de preconsultație.",
    targets: {
      "sectiune-de-la-pacient": 'h2:has-text("De la pacient")',
      "camp-motiv": 'role=textbox[name="Motivul deciziei"]',
      "buton-accepta": 'role=button[name="Acceptă"]',
      "buton-respinge": 'role=button[name="Respinge"]',
    },
  },
  {
    id: "pacienti/analize",
    persona: "medic",
    route: "/patients",
    setup: (page) => openPatient(page, WITH_LABS, "Analize"),
    planned: true,
    note: "Sofia Pârvu, tabul Analize: rezultate confirmate și cel puțin unul neconfirmat (butonul Confirmă valoarea).",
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
    setup: (page) => openPatient(page, WITH_ISSUED_DOCUMENTS, "Documente"),
    planned: true,
    note: "Ilinca Zaharia, tabul Documente, cu trei documente emise.",
    targets: {
      "tab-documente": 'role=tab[name="Documente"]',
      "lista-documente": "role=tabpanel",
    },
  },
  {
    id: "pacienti/consimtaminte",
    persona: "medic",
    route: "/patients",
    setup: (page) => openPatient(page, WITH_LABS, "Consimțăminte"),
    planned: true,
    note: "Sofia Pârvu, tabul Consimțăminte: două consimțăminte active și unul Lipsă (butonul Colectează).",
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
      await openPatient(page, WITH_LABS, "Consimțăminte");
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
    setup: (page) => openPatient(page, WITH_LABS, "Istoric vizite"),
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
