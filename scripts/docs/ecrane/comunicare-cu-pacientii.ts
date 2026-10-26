import type { ShotDef } from "./types";

// Patient-facing screens (/portal, /f/<token>, /intake/<token>, the /kiosk
// tablet) have no staff persona to capture them with — those pages describe
// them in text. Only staff screens are shot here.

export const COMUNICARE: ShotDef[] = [
  {
    id: "comunicare-cu-pacientii/conversatie-de-preluat",
    // Handoff tasks go to assistants and admins, never to receptionists.
    persona: "admin",
    route: "/notifications",
    note:
      "Centrul de notificări cu o notificare „Pacient de preluat de la recepția AI” (motiv + telefon fictiv) deasupra unei „Următorul pacient peste … min”. Seed-demo: o sarcină reception_handoff deschisă.",
    targets: {
      notificare: "text=Pacient de preluat de la recepția AI >> nth=0",
      "buton-inchide": 'role=button[name="Închide"] >> nth=0',
    },
  },
  {
    id: "comunicare-cu-pacientii/receptie-ai",
    persona: "admin",
    route: "/account",
    setup: async (page) => {
      await page.getByRole("tab", { name: "Recepție" }).click();
      await page.locator('[data-doc="stare-receptie"]').waitFor();
    },
    note:
      "Organizație › Recepție: starea recepției AI (Activă), numărul NeuralMed, codurile de redirecționare și, în dreapta, cuvintele-cheie de urgență. Număr demo, nu unul real.",
    targets: {
      stare: "data-doc:stare-receptie",
      secunde: "#no-answer",
      coduri: "data-doc:coduri-redirectionare",
      "cuvinte-cheie": "data-doc:sectiune-urgente",
    },
  },
];
