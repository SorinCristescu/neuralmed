import type { Page } from "@playwright/test";

// Documentație screenshots (docs/plans/documentatie.md, "Annotated
// screenshots"). One file per docs section in this folder; shots.ts joins
// them. Each shot is one app screen in a known state, plus the named
// targets the docs point arrows at. Captured by `npm run docs:capture`,
// compared by `npm run docs:check`.
//
// Rules:
//  - Only the DEMO cabinet, only fictional patients. Never a real patient.
//  - Targets: "data-doc:<name>" for an element carrying data-doc="<name>"
//    (preferred, stable), or any Playwright selector.
//  - mask: regions that change on their own (dates, clocks, counters) — they
//    are blanked before comparing, never in the published image.

// Who the screen is captured as. Cabinet personas are the demo cabinet's
// people (src/lib/demo/personas.ts), chosen per shot with the persona cookie;
// "platforma" is NeuralMed staff on the platform plane.
export type Persona = "medic" | "asistent" | "receptie" | "admin" | "platforma";

// Docs persona → demo persona key (nm_demo_persona cookie).
export const DEMO_PERSONA_FOR: Record<Exclude<Persona, "platforma">, string> = {
  admin: "owner",
  medic: "doctor",
  asistent: "assistant",
  receptie: "reception",
};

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
  // Defined, not captured yet: the docs show a placeholder until the demo
  // cabinet exists and `npm run docs:capture <id>` is run. Selectors of a
  // planned shot are best guesses, confirmed on the first capture.
  planned?: boolean;
  // Captured signed out (the sign-in page itself).
  signedOut?: boolean;
  // Keep the floating AI assistant button in the picture (hidden otherwise:
  // it covers the bottom-right corner of every doctor's screen).
  showAssistant?: boolean;
  // What the screen must show, for whoever captures it.
  note?: string;
};

export const DEFAULT_VIEWPORT = { width: 1440, height: 900 };

// Small helpers for setup steps.
export const byDoc = (name: string) => `[data-doc="${name}"]`;
