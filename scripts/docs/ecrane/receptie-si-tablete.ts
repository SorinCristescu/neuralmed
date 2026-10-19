import type { Page } from "@playwright/test";

import type { ShotDef } from "./types";

// Azi › Formulare de completat › Vezi formularele for the first patient who
// still owes forms (the demo seed keeps one with a missing consent today).
async function openReadinessDialog(page: Page) {
  await page.getByRole("button", { name: "Vezi formularele" }).first().click();
  await page.getByRole("dialog").waitFor();
}

export const RECEPTIE_SI_TABLETE: ShotDef[] = [
  {
    id: "receptie-si-tablete/formulare-de-completat",
    persona: "receptie",
    route: "/dashboard",
    planned: true,
    note:
      "Pagina Azi a recepției: lista Formulare de completat cu cel puțin un pacient În așteptare și unul La cabinet (consimțământ de înregistrare lipsă).",
    targets: {
      sectiune: "text=Formulare de completat",
      eticheta: "text=/În așteptare|La cabinet/ >> nth=0",
      "buton-vezi": 'role=button[name="Vezi formularele"] >> nth=0',
    },
  },
  {
    id: "receptie-si-tablete/predare-tableta",
    persona: "receptie",
    route: "/dashboard",
    setup: async (page) => {
      await openReadinessDialog(page);
      // Open the device list so the tablet names load; close it again so the
      // picture shows the closed select with its placeholder.
      await page.getByRole("combobox", { name: "Tabletă" }).click();
      await page.keyboard.press("Escape");
    },
    clipTo: "role=dialog",
    planned: true,
    note:
      "Fereastra „Formulare — <pacient>” cu un consimțământ „Doar la cabinet” și unul „În așteptare”; jos, lista Predă o tabletă și butonul Predă. Cabinetul demo are o tabletă înregistrată.",
    targets: {
      lista: "role=dialog >> role=list",
      "selector-tableta": 'role=combobox[name="Tabletă"]',
      "buton-preda": 'role=button[name="Predă"]',
      "buton-recalculeaza": 'role=button[name="Recalculează formularele"]',
    },
  },
  {
    id: "receptie-si-tablete/inregistrare-tableta",
    persona: "admin",
    route: "/account",
    setup: async (page) => {
      await page.getByRole("tab", { name: "Recepție" }).click();
      await page.getByText("Tablete la cabinet").waitFor();
      await page.getByText("Tablete la cabinet").scrollIntoViewIfNeeded();
    },
    clipTo: 'section:has-text("Tablete la cabinet")',
    planned: true,
    note:
      "Organizație › Recepție, cardul Tablete la cabinet, cu o tabletă activă în listă. Nu se apasă Înregistrează (codul de asociere nu trebuie fotografiat).",
    targets: {
      sectiune: "text=Tablete la cabinet",
      nume: "#kiosk-label",
      "buton-inregistreaza": 'role=button[name="Înregistrează"]',
      "buton-revoca": 'role=button[name="Revocă"] >> nth=0',
    },
  },
  {
    id: "receptie-si-tablete/colectare-in-fisa",
    persona: "medic",
    route: "/patients",
    setup: async (page) => {
      await page.locator('a[href^="/patients/"]').first().click();
      await page.getByRole("tab", { name: "Consimțăminte" }).click();
      await page.getByRole("button", { name: "Colectează" }).first().waitFor();
    },
    planned: true,
    note:
      "Fișa unui pacient fictiv, fila Consimțăminte, cu cel puțin un consimțământ Lipsă (butonul Colectează vizibil).",
    targets: {
      fila: 'role=tab[name="Consimțăminte"]',
      "buton-colecteaza": 'role=button[name="Colectează"] >> nth=0',
    },
  },
];
