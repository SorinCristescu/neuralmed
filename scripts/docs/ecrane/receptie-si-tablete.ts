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
    // A non-physician admin (the demo assistant, made admin by
    // scripts/docs/prepare-cabinet.ts): the only role with this list.
    persona: "asistent",
    route: "/dashboard",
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
    // A non-physician admin (the demo assistant, made admin by
    // scripts/docs/prepare-cabinet.ts): the only role with this list.
    persona: "asistent",
    route: "/dashboard",
    setup: async (page) => {
      await openReadinessDialog(page);
      await page.locator('[data-doc="formulare-pacient"]').waitFor({ timeout: 30_000 });
      // Open the device list so the tablet names load; close it again so the
      // picture shows the closed select with its placeholder.
      await page.getByRole("combobox", { name: "Tabletă" }).click();
      await page.keyboard.press("Escape");
    },
    clipTo: "role=dialog",
    note:
      "Fereastra „Formulare — <pacient>” cu un consimțământ „Doar la cabinet” și unul „În așteptare”; jos, lista Predă o tabletă și butonul Predă. Cabinetul demo are o tabletă înregistrată.",
    targets: {
      lista: "data-doc:formulare-pacient",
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
      await page.getByRole("tablist", { name: "Secțiunile recepției" }).getByRole("tab", { name: "Tablete" }).click();
      const card = page.locator('[data-doc="sectiune-tablete"]');
      await card.waitFor();
      // The device list loads after the card renders.
      await card.getByText("Se încarcă…").waitFor({ state: "detached" });
      await card.scrollIntoViewIfNeeded();
    },
    clipTo: "data-doc:sectiune-tablete",
    note:
      "Organizație › Recepție › Tablete, cardul Tablete la cabinet: numele dispozitivului și Înregistrează. Nu se apasă Înregistrează (codul de asociere nu trebuie fotografiat).",
    targets: {
      sectiune: "data-doc:sectiune-tablete",
      nume: "#kiosk-label",
      "buton-inregistreaza": 'role=button[name="Înregistrează"]',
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
    note:
      "Fișa unui pacient fictiv, fila Consimțăminte, cu cel puțin un consimțământ Lipsă (butonul Colectează vizibil).",
    targets: {
      fila: 'role=tab[name="Consimțăminte"]',
      "buton-colecteaza": 'role=button[name="Colectează"] >> nth=0',
    },
  },
];
