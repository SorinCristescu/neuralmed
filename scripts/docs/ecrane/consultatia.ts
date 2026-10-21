import type { Page } from "@playwright/test";

import type { ShotDef } from "./types";

// Opens the demo patient used for the consultation shots: Gheorghe Neagoe has
// an appointment TODAY with the medic persona (Dr. Ioana Marin), an active
// audio-recording consent and a submitted pre-consultation questionnaire —
// without those, "Începe consultația" or the questionnaire panel is missing.
const CONSULTATION_PATIENT = "Gheorghe Neagoe";

async function openFirstPatient(page: Page) {
  await page.getByRole("searchbox", { name: "Căutare pacienți" }).fill("Neagoe");
  await page
    .getByRole("row", { name: new RegExp(`^${CONSULTATION_PATIENT} `) })
    .getByRole("link")
    .first()
    .click();
  await page.waitForURL(/\/patients\/[^/?]+/, { timeout: 45_000 });
  await page.getByRole("tab").first().waitFor({ timeout: 30_000 });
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

// The review screen focuses (and scrolls to) the first field on load, which
// cuts the patient header in half. Back to the top before the picture.
async function scrollToTop(page: Page) {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    for (const el of document.querySelectorAll("main")) el.scrollTo(0, 0);
  });
  await page.waitForTimeout(200);
}

export const CONSULTATIA: ShotDef[] = [
  {
    id: "consultatia/buton-incepe",
    persona: "medic",
    route: "/patients",
    setup: openFirstPatient,
    planned: true,
    note: "Fișa lui Gheorghe Neagoe, care are programare azi: butonul Începe consultația pe rândul taburilor.",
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
    setup: async (page) => {
      await openFirstDraft(page);
      await scrollToTop(page);
    },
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
      // "Plan terapeutic" also mentions "tratamentul": match the field name.
      const field = page.getByRole("group", { name: "Tratament", exact: true });
      await field.click();
      await page.getByRole("button", { name: "+ Adaugă medicament" }).waitFor();
      await field.scrollIntoViewIfNeeded();
    },
    clipTo: 'role=group[name="Tratament"]',
    planned: true,
    note: "Aceeași schiță din seed, cu câmpul Tratament selectat: liniile de medicamente cu Confirmă linia și + Adaugă medicament.",
    targets: {
      "buton-confirma-linia": 'role=button[name="Confirmă linia"]',
      "buton-adauga-medicament": 'role=button[name="+ Adaugă medicament"]',
    },
  },
  {
    id: "consultatia/semnare",
    persona: "medic",
    route: "/dashboard",
    setup: async (page) => {
      await openFirstDraft(page);
      await scrollToTop(page);
    },
    // Only the bar above the fields: progress, the unresolved message and
    // Confirmă nota — what this page is about (consultatia/schita shows the
    // whole screen).
    clipTo: "data-doc:bara-revizuire",
    planned: true,
    note: "Bara de sus a revizuirii, pe o schiță din seed cu câmpuri obligatorii nerezolvate (mesajul vizibil).",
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
