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

// Resolves a draft the way a doctor would: walks the fields (the focused one
// shows its buttons), confirms what can be confirmed, fills a field that
// cannot be confirmed as proposed (an ICD-10 diagnostic gets I10, an empty
// text a short note), and confirms every medication line. Never rejects: a
// rejected required field blocks the note. Only for the follow-up shot, which
// must confirm the note (it changes the demo data: reset the capture cabinet
// afterwards).
async function resolveDraft(page: Page) {
  const note = page.getByRole("button", { name: "Confirmă nota" });
  const list = page.locator('[aria-label="Câmpurile notei clinice"]');
  const rows = list.locator(":scope > div > div");
  const visible = (l: ReturnType<Page["locator"]>) => l.isVisible().catch(() => false);
  const n = await rows.count();
  // A pass can leave a field behind (focus moves on after each action):
  // walk the list again until the note can be confirmed.
  for (let pass = 0; pass < 3 && (await note.isDisabled()); pass++)
  for (let i = 0; i < n && (await note.isDisabled()); i++) {
    const row = rows.nth(i);
    try {
      // Section headings carry no buttons; a click focuses a field row.
      await row.click({ position: { x: 8, y: 8 }, timeout: 5_000 });
      await page.waitForTimeout(200);
      const inRow = (name: string) => row.getByRole("button", { name, exact: true }).first();
      const icd = row.getByRole("combobox", { name: "Căutare ICD-10" });
      if ((await visible(icd)) && !(await visible(row.locator('button[aria-label^="Elimină "]')))) {
        await icd.fill("I10");
        await page.getByRole("option").first().waitFor({ timeout: 10_000 });
        await icd.press("Enter");
        const save = inRow("Salvează diagnosticul");
        if (await visible(save)) await save.click({ timeout: 5_000 });
        continue;
      }
      for (let k = 0; k < 10 && (await visible(inRow("Confirmă linia"))); k++) {
        await inRow("Confirmă linia").click({ timeout: 5_000 });
        await page.waitForTimeout(300);
      }
      const confirm = inRow("Confirmă (Enter)");
      if ((await visible(confirm)) && (await confirm.isEnabled())) await confirm.click({ timeout: 5_000 });
      await page.waitForTimeout(200);
    } catch (err) {
      console.log(`  resolveDraft: rândul ${i}: ${(err as Error).message.split("\n")[0]}`);
    }
  }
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
      // Confirming consumes the draft, and the demo keeps one per doctor:
      // the light picture uses Dr. Ioana Marin's, the dark one Dr. Andrei
      // Pop's (same dialog).
      const dark = await page.evaluate(() => localStorage.getItem("nm-theme") === "dark");
      if (dark) {
        await page.context().addCookies([{ name: "nm_demo_persona", value: "owner", url: page.url() }]);
        await page.reload({ waitUntil: "domcontentloaded" });
      }
      await openFirstDraft(page);
      await resolveDraft(page);
      await page.getByRole("button", { name: "Confirmă nota" }).click();
      await page.getByRole("dialog", { name: "Programați un follow-up?" }).waitFor({ timeout: 30_000 });
      // The dialog loads the cabinet's follow-up forms after it opens.
      await page.locator("#followup-template").waitFor({ timeout: 30_000 });
    },
    clipTo: "role=dialog",
    note: "Fereastra Programați un follow-up? după confirmarea unei schițe demo (setup-ul rezolvă câmpurile). Confirmă nota: se rulează ultima, apoi se resetează cabinetul de capturi. Folosită și de Comunicare › Follow-up.",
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
    note: "Consultație fără înregistrare nou pornită, formularul notei manuale gol. Creează o vizită: reseed după captură.",
    targets: {
      "titlu-nota-manuala": 'h2:has-text("Notă manuală")',
      "buton-salveaza-nota": 'role=button[name="Salvează nota"]',
      "buton-renunta": 'role=button[name="Renunță la consultație"]',
    },
  },
];
