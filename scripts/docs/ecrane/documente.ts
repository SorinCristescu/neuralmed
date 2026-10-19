import type { Page } from "@playwright/test";

import type { ShotDef } from "./types";

// Opens the first confirmed consultation of the first demo patient. The demo
// seed must give that patient a CONFIRMED (scribe-reviewed, not manual) visit
// owned by the medic persona, with ICD-10 diagnoses and prescription lines.
async function openConfirmedVisit(page: Page) {
  await page.locator("table tbody tr").first().getByRole("link").click();
  await page.waitForURL(/\/patients\/[^/?]+/);
  await page.getByRole("tab", { name: "Istoric vizite" }).click();
  await page.locator('a[href*="?visit="]').first().click();
  await page.getByRole("button", { name: "Emite document" }).waitFor();
}

async function openIssueDialog(page: Page) {
  await openConfirmedVisit(page);
  await page.getByRole("button", { name: "Emite document" }).click();
  await page.getByRole("dialog").waitFor();
}

async function chooseKind(page: Page, name: string) {
  await page.getByRole("combobox", { name: "Tip document" }).click();
  await page.getByRole("option", { name }).click();
}

export const DOCUMENTE: ShotDef[] = [
  {
    id: "documente/buton-emite",
    persona: "medic",
    route: "/patients",
    setup: openConfirmedVisit,
    planned: true,
    note: "Consultație confirmată deschisă în Istoric vizite; pacientul are o alergie, ca alerta Alergii cunoscute să apară lângă buton.",
    targets: {
      "tab-istoric": 'role=tab[name="Istoric vizite"]',
      "buton-emite": 'role=button[name="Emite document"]',
      "alerta-alergii": 'role=alert[name="Alergii cunoscute"]',
    },
  },
  {
    id: "documente/dialog-emite",
    persona: "medic",
    route: "/patients",
    setup: async (page) => {
      await openIssueDialog(page);
      await chooseKind(page, "Adeverință medicală");
    },
    clipTo: "role=dialog",
    planned: true,
    note: "Dialogul Emite document, pasul de alegere, cu „Adeverință medicală” selectată (document cu text).",
    targets: {
      dialog: "role=dialog",
      "tip-document": 'role=combobox[name="Tip document"]',
      intrebare: 'role=textbox[name="Întrebarea / recomandarea dumneavoastră"]',
      "buton-genereaza": 'role=button[name="Generează"]',
    },
  },
  {
    id: "documente/text-document",
    persona: "medic",
    route: "/patients",
    setup: async (page) => {
      await openIssueDialog(page);
      await chooseKind(page, "Adeverință medicală");
      await page
        .getByRole("textbox", { name: "Întrebarea / recomandarea dumneavoastră" })
        .fill("Apt pentru activități sportive.");
      await page.getByRole("button", { name: "Generează" }).click();
      await page.getByRole("textbox", { name: "Text document" }).waitFor();
    },
    clipTo: "role=dialog",
    planned: true,
    note: "Pasul de verificare a textului pentru o Adeverință medicală (nu se emite).",
    targets: {
      dialog: "role=dialog",
      "text-document": 'role=textbox[name="Text document"]',
      "buton-emite-documentul": 'role=button[name="Emite documentul"]',
      "buton-inapoi": 'role=button[name="Înapoi"]',
    },
  },
  {
    id: "documente/scrisoare-medicala",
    persona: "medic",
    route: "/patients",
    setup: async (page) => {
      await openIssueDialog(page);
      await chooseKind(page, "Scrisoare medicală către medicul de familie");
      await page.getByRole("button", { name: "Completează" }).click();
      await page.getByRole("button", { name: "Emite documentul" }).waitFor();
    },
    clipTo: "role=dialog",
    planned: true,
    note: "Cabinetul demo are publicat formularul „Scrisoare medicală (Anexa 43)”. Pasul de formular, precompletat cu diagnosticele și medicamentele consultației.",
    targets: {
      dialog: "role=dialog",
      "camp-diagnostic": '[aria-label="Căutare ICD-10"]',
      "camp-tratament": 'role=button[name="+ Adaugă medicament"]',
      "buton-emite-documentul": 'role=button[name="Emite documentul"]',
    },
  },
  {
    id: "documente/scrisoare-trimitere",
    persona: "medic",
    route: "/patients",
    setup: openConfirmedVisit,
    planned: true,
    note: "Consultație confirmată, secțiunea Scrisoare de trimitere, cu o scrisoare deja confirmată în listă (link Descarcă PDF).",
    targets: {
      sectiune: 'section:has(h2:has-text("Scrisoare de trimitere"))',
      "camp-destinatar": 'role=textbox[name="Către (specialitate / medic / clinică)"]',
      "buton-genereaza-schita": 'role=button[name="Generează schița"]',
      "link-pdf": 'role=link[name="Descarcă PDF"]',
    },
  },
  {
    id: "documente/trimitere-text",
    persona: "medic",
    route: "/patients",
    setup: async (page) => {
      await openConfirmedVisit(page);
      await page
        .getByRole("textbox", { name: "Către (specialitate / medic / clinică)" })
        .fill("Cardiologie — Spitalul Județean");
      await page.getByRole("button", { name: "Generează schița" }).click();
      await page.getByRole("button", { name: "Confirm scrisoarea" }).waitFor({ timeout: 60_000 });
    },
    planned: true,
    note: "Schița scrisorii de trimitere generată de AI (apel real la model; creează o schiță în demo). Nu se confirmă.",
    targets: {
      "text-scrisoare": 'role=textbox[name="Textul scrisorii — editați înainte de confirmare"]',
      "buton-confirm-scrisoarea": 'role=button[name="Confirm scrisoarea"]',
      "buton-renunta": 'role=button[name="Renunță"]',
    },
  },
];
