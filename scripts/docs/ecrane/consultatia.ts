import type { Page } from "@playwright/test";

import type { ShotDef } from "./types";

// Opens the first patient in the list. The demo seed must give that patient
// an appointment TODAY with the medic persona, and an active audio-recording
// consent — otherwise "Începe consultația" is not offered.
async function openFirstPatient(page: Page) {
  await page.locator("table tbody tr").first().getByRole("link").click();
  await page.waitForURL(/\/patients\/[^/?]+/);
  await page.getByRole("tab").first().waitFor();
}

async function openStartDialog(page: Page) {
  await openFirstPatient(page);
  await page.getByRole("button", { name: "Începe consultația" }).click();
  await page.getByRole("dialog").waitFor();
}

// Opens the oldest draft in the review queue on the dashboard (Azi). The demo
// seed keeps one visit in draft_ready for the medic persona.
async function openFirstDraft(page: Page) {
  await page.locator('a[href^="/visits/"]').first().click();
  await page.waitForURL(/\/patients\/[^/?]+\?visit=/);
  await page.getByRole("list", { name: "Câmpurile notei clinice" }).waitFor();
}

export const CONSULTATIA: ShotDef[] = [
  {
    id: "consultatia/buton-incepe",
    persona: "medic",
    route: "/patients",
    setup: openFirstPatient,
    planned: true,
    note: "Fișa primului pacient demo, care are programare azi: butonul Începe consultația pe rândul taburilor.",
    targets: {
      "buton-incepe": 'role=button[name="Începe consultația"]',
    },
  },
  {
    id: "consultatia/dialog-incepe",
    persona: "medic",
    route: "/patients",
    setup: openStartDialog,
    clipTo: "role=dialog",
    planned: true,
    note: "Dialogul Începe consultația, pacient cu consimțământ audio activ, cel puțin un tip de vizită.",
    targets: {
      dialog: "role=dialog",
      "tip-vizita": 'role=combobox[name="Tip de vizită"]',
      "buton-porneste-captura": 'role=button[name="Pornește captura"]',
      "buton-fara-inregistrare": 'role=button[name="Consultație fără înregistrare"]',
    },
  },
  {
    id: "consultatia/chestionar",
    persona: "medic",
    route: "/patients",
    setup: async (page) => {
      await openStartDialog(page);
      await page.getByRole("button", { name: "Pornește captura" }).click();
      await page.getByRole("button", { name: "Pornește înregistrarea" }).waitFor();
    },
    planned: true,
    note: "Consultație nou pornită (captură, încă neînregistrată) pentru un pacient cu chestionar pre-consultație completat și cel puțin o notă confirmată anterior. Creează o vizită: rulați pe demo, apoi reseed.",
    targets: {
      "panou-istoric": 'h2:has-text("Pe scurt")',
      "panou-chestionar": 'h2:has-text("Chestionar pre-consultație")',
      "buton-porneste-inregistrarea": 'role=button[name="Pornește înregistrarea"]',
    },
  },
  {
    id: "consultatia/inregistrare",
    persona: "medic",
    route: "/patients",
    setup: async (page) => {
      await openStartDialog(page);
      await page.getByRole("button", { name: "Pornește captura" }).click();
      await page.getByRole("button", { name: "Pornește înregistrarea" }).click();
      await page.getByRole("button", { name: "Pauză" }).waitFor();
    },
    mask: ["text=/^\\d{2}:\\d{2}$/"],
    planned: true,
    note: "Înregistrare activă. Necesită microfon fals în Chromium (--use-fake-device-for-media-stream) și permisiunea de microfon. Creează o vizită: reseed după captură.",
    targets: {
      "status-inregistrare": "text=Înregistrare activă",
      "buton-pauza": 'role=button[name="Pauză"]',
      "buton-incheie": 'role=button[name="Încheie consultația"]',
      "buton-anuleaza": 'role=button[name="Anulează înregistrarea"]',
      "buton-fara-inregistrare": 'role=button[name="Consultație fără înregistrare"]',
    },
  },
  {
    id: "consultatia/schita",
    persona: "medic",
    route: "/dashboard",
    setup: openFirstDraft,
    planned: true,
    note: "Schiță gata (draft_ready) din seed, primul câmp selectat, transcrierea vizibilă.",
    targets: {
      progres: "text=câmpuri revizuite",
      "buton-confirma-camp": 'role=button[name="Confirmă (Enter)"]',
      "buton-editeaza-camp": 'role=button[name="Editează (E)"]',
      "buton-respinge-camp": 'role=button[name="Respinge (R)"]',
      transcriere: 'h2:has-text("Transcriere (anonimizată)")',
      "buton-confirma-nota": 'role=button[name="Confirmă nota"]',
    },
  },
  {
    id: "consultatia/medicamente",
    persona: "medic",
    route: "/dashboard",
    setup: async (page) => {
      await openFirstDraft(page);
      // The medication field shows its per-line buttons only while focused.
      await page
        .getByRole("group")
        .filter({ hasText: /tratament|medica/i })
        .first()
        .click();
      await page.getByRole("button", { name: "+ Adaugă medicament" }).waitFor();
    },
    planned: true,
    note: "Aceeași schiță din seed, cu câmpul de medicamente selectat: două linii, una De confirmat.",
    targets: {
      "buton-confirma-linia": 'role=button[name="Confirmă linia"]',
      "buton-adauga-medicament": 'role=button[name="+ Adaugă medicament"]',
    },
  },
  {
    id: "consultatia/semnare",
    persona: "medic",
    route: "/dashboard",
    setup: openFirstDraft,
    planned: true,
    note: "Schiță din seed cu cel puțin un câmp obligatoriu nerezolvat, ca mesajul de sub bara de sus să fie vizibil.",
    targets: {
      "mesaj-nerezolvate": "text=nota se poate confirma doar după rezolvarea lor",
      "buton-confirma-nota": 'role=button[name="Confirmă nota"]',
    },
  },
  {
    id: "consultatia/follow-up",
    persona: "medic",
    route: "/dashboard",
    setup: async (page) => {
      await openFirstDraft(page);
      await page.getByRole("button", { name: "Confirmă nota" }).click();
      await page.getByRole("dialog").waitFor();
    },
    clipTo: "role=dialog",
    planned: true,
    note: "Necesită o schiță din seed cu toate câmpurile deja rezolvate și un formular de follow-up publicat. Confirmă nota (modifică datele demo): reseed după captură.",
    targets: {
      dialog: "role=dialog",
      formular: "#followup-template",
      zile: "#followup-days",
      "buton-programeaza": 'role=button[name="Programează follow-up"]',
      "buton-sari": 'role=button[name="Sări peste"]',
    },
  },
  {
    id: "consultatia/manuala",
    persona: "medic",
    route: "/patients",
    setup: async (page) => {
      await openStartDialog(page);
      await page.getByRole("button", { name: "Consultație fără înregistrare" }).click();
      await page.getByRole("button", { name: "Salvează nota" }).waitFor();
    },
    planned: true,
    note: "Consultație fără înregistrare nou pornită, formularul notei manuale gol. Creează o vizită: reseed după captură.",
    targets: {
      "titlu-nota-manuala": 'h2:has-text("Notă manuală")',
      "buton-salveaza-nota": 'role=button[name="Salvează nota"]',
      "buton-renunta": 'role=button[name="Renunță la consultație"]',
    },
  },
];
