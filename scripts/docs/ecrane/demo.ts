import { byDoc, type ShotDef } from "./types";

// Configurator demo (#294): the Teleconsultație from both sides. The shot
// receives the simulated patient (it changes the demo data): capture it last,
// then reset the capture cabinet.

export const DEMO: ShotDef[] = [
  {
    id: "demo/teleconsultatie-ambele-parti",
    persona: "admin",
    route: "/demo-cabinet/teleconsultatie",
    viewport: { width: 1600, height: 1000 },
    note: "Dr. Ana Pop în stânga și Vlad Munteanu în dreapta, în apel. Vlad intră în sala de așteptare, medicul îl primește.",
    setup: async (page) => {
      const split = page.locator(byDoc("ecran-impartit"));
      const now = page.getByRole("button", { name: "Pregătește o teleconsultație acum" });
      await split.or(now).first().waitFor({ timeout: 120_000 });
      if (await now.isVisible()) await now.click();
      await split.waitFor({ timeout: 120_000 });
      const doctor = page.frameLocator('iframe[title^="Dr. Ana Pop"]');
      const patient = page.frameLocator('iframe[title^="Vlad Munteanu"]');
      await patient.getByRole("button", { name: "Intră în sala de așteptare" }).click({ timeout: 180_000 });
      await doctor.locator(byDoc("panou-teleconsultatie")).getByRole("button", { name: "Intră în apel" }).click({ timeout: 180_000 });
      await doctor.getByRole("button", { name: "Primește" }).click({ timeout: 60_000 });
      await patient.locator(byDoc("apel-pacient")).waitFor({ timeout: 60_000 });
      // The capture hides Next's development badge on the page, not in its frames.
      for (const frame of page.frames()) {
        if (frame !== page.mainFrame()) await frame.addStyleTag({ content: "nextjs-portal { display: none !important; }" }).catch(() => undefined);
      }
      await page.waitForTimeout(2_000);
    },
    targets: {
      "ecran-impartit": "data-doc:ecran-impartit",
      "deschide-pe-telefon": "data-doc:deschide-pe-telefon",
    },
    mask: ["iframe"],
  },
];
