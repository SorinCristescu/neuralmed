import type { Page } from "@playwright/test";

import type { ShotDef } from "./types";

// The launcher's accessible name is "Deschide o conversație cu <nume>" (the
// name the member gave the assistant), so match the fixed prefix. The role
// engine does not see this tooltip trigger; a CSS attribute prefix does.
const LAUNCHER = 'button[aria-label^="Deschide o conversație cu"]';

// Opens the assistant panel and waits for the greeting to replace "Se încarcă…".
async function openPanel(page: Page) {
  await page.locator(LAUNCHER).click();
  await page.locator("text=asistentul dumneavoastră automat").waitFor();
}

// Asks for a booking so the agent answers with a confirmation card. Needs the
// live assistant (Anthropic key) and a demo patient of the medic persona.
async function askForBooking(page: Page) {
  await openPanel(page);
  await page
    .locator('role=textbox[name="Întrebare pentru asistent"]')
    .fill("Programează-l pe pacientul demo Andrei Ionescu mâine la ora 10.");
  await page.locator('role=button[name="Trimite"]').click();
  await page
    .locator("text=necesită confirmarea dumneavoastră")
    .waitFor({ timeout: 60_000 });
}

export const ASISTENT_AI: ShotDef[] = [
  {
    id: "asistent-ai/panou",
    persona: "medic",
    route: "/dashboard",
    setup: openPanel,
    planned: true,
    note: "Panoul asistentului deschis peste tabloul de bord, cu salutul inițial (vocea oprită).",
    targets: {
      // The floating button (the panel header has its own close button).
      lansator: 'button.fixed[aria-label="Închide asistentul"]',
      "camp-intrebare": 'role=textbox[name="Întrebare pentru asistent"]',
      "buton-trimite": 'role=button[name="Trimite"]',
      "buton-voce": 'role=button[name="Țineți apăsat pentru a vorbi"]',
      "buton-difuzor": 'role=button[name="Citește răspunsurile cu voce tare"]',
    },
  },
  {
    id: "asistent-ai/card-confirmare",
    persona: "medic",
    route: "/dashboard",
    setup: askForBooking,
    planned: true,
    note: "Răspunsul asistentului la o cerere de programare: cardul „Programare propusă”, încă neconfirmat. Pacient fictiv din cabinetul demo; necesită asistentul activ.",
    targets: {
      card: "text=necesită confirmarea dumneavoastră",
      "buton-confirma": 'role=button[name="Confirmă"]',
      "buton-renunta": 'role=button[name="Renunță"]',
    },
  },
  {
    id: "asistent-ai/setari",
    persona: "medic",
    route: "/profile",
    // Tall enough for Salvează under the spoken-replies checkbox.
    viewport: { width: 1440, height: 1020 },
    setup: async (page) => {
      await page.locator('role=tab[name="Asistent AI"]').click();
      // The form and the voice list load after the click.
      await page.locator('role=button[name="Ascultă vocea"]').waitFor({ timeout: 30_000 });
    },
    planned: true,
    note: "Profil › fila Asistent AI, cu setările implicite și lista de voci încărcată.",
    targets: {
      "fila-asistent": 'role=tab[name="Asistent AI"]',
      "nume-asistent": 'role=textbox[name="Numele asistentului"]',
      adresare: 'role=combobox[name="Cum vi se adresează"]',
      "asculta-vocea": 'role=button[name="Ascultă vocea"]',
      "mod-activare": 'role=combobox[name="Mod de activare"]',
      // The checkbox's accessible name also carries its hint, so target the label.
      "raspunsuri-rostite": 'label:has(input[type="checkbox"]):has-text("Permite răspunsuri clinice rostite")',
      "buton-salveaza": 'role=button[name="Salvează"]',
    },
  },
];
