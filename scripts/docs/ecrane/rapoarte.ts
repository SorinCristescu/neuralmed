import type { ShotDef } from "./types";

export const RAPOARTE: ShotDef[] = [
  {
    id: "rapoarte/activitate",
    persona: "admin",
    route: "/reports",
    planned: true,
    note: "Rapoarte › Operațional, perioada 1 lună, cu programări în demo (cel puțin doi medici).",
    targets: {
      perioada: 'role=button[name="1 lună"]',
      medic: "text=Toți medicii",
      taburi: "role=tablist",
    },
  },
  {
    id: "rapoarte/export",
    persona: "admin",
    route: "/reports",
    setup: async (page) => {
      await page.getByRole("tab", { name: "Export" }).click();
    },
    planned: true,
    note: "Rapoarte › Export pentru un administrator (vede și Activitate echipă și Consimțăminte).",
    targets: {
      "tab-export": 'role=tab[name="Export"]',
      programari: 'role=link[name="Programări (xlsx)"]',
      lista: 'role=tabpanel[name="Export"]',
    },
  },
  {
    id: "rapoarte/tendinte",
    persona: "admin",
    route: "/reports/dashboard",
    planned: true,
    note: "Tendințe pe ultimele 6 luni, cu programări și facturi emise în demo.",
    targets: {
      programari: "text=Programări (bare pline) și neprezentări (bare galbene)",
      venituri: "text=Venituri facturate pe lună",
      ore: "text=Ore rezervate per medic (perioada curentă)",
    },
  },
];
