import type { Page } from "@playwright/test";

// Documentație screenshots (docs/plans/documentatie.md, "Annotated
// screenshots"). Each shot is one app screen in a known state, plus the named
// targets the docs point arrows at. Captured by `npm run docs:capture`,
// compared by `npm run docs:check`.
//
// Rules:
//  - Only the DEMO cabinet, only fictional patients. Never a real patient.
//  - Targets: "data-doc:<name>" for an element carrying data-doc="<name>"
//    (preferred, stable), or any Playwright selector.
//  - mask: regions that change on their own (dates, clocks, counters) — they
//    are blanked before comparing, never in the published image.

export type Persona = "medic" | "receptie" | "admin" | "platforma";

export type ShotDef = {
  id: string;
  persona: Persona;
  route: string;
  viewport?: { width: number; height: number };
  themes?: ("light" | "dark")[];
  // Bring the screen into the documented state (open a dialog, pick a tab…).
  // A throw here is a UX change: the documented flow no longer works.
  setup?: (page: Page) => Promise<void>;
  targets: Record<string, string>;
  mask?: string[];
  // Crop the picture to this element (plus a margin) instead of the whole
  // window — for dialogs, so the calendar behind them stays out of the docs.
  clipTo?: string;
};

export const DEFAULT_VIEWPORT = { width: 1440, height: 900 };

// Opens the first appointment that is still waiting for confirmation (the
// demo seed keeps one, starting within 30 minutes).
async function openUnconfirmedAppointment(page: Page) {
  await page.locator(".nm-confirm-call").first().click();
  await page.locator('[data-doc="dialog-programare"]').waitFor();
}

export const SHOTS: ShotDef[] = [
  {
    id: "programari/confirmare",
    persona: "receptie",
    route: "/appointments",
    setup: openUnconfirmedAppointment,
    clipTo: "data-doc:dialog-programare",
    mask: ["data-doc:data-programare", "data-doc:interval-programare"],
    targets: {
      dialog: "data-doc:dialog-programare",
      "banner-alerta": "data-doc:banner-alerta",
      "telefon-pacient": "data-doc:telefon-pacient",
      "buton-confirma": "data-doc:buton-confirma",
      "buton-anuleaza": "data-doc:buton-anuleaza",
      "buton-muta": "data-doc:buton-muta",
    },
  },
];

export function shotById(id: string): ShotDef | undefined {
  return SHOTS.find((s) => s.id === id);
}
