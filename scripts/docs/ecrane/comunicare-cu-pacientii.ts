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
    planned: true,
    note:
      "Centrul de notificări cu o notificare „Conversație WhatsApp de preluat” (motiv + telefon fictiv) deasupra unei „Următorul pacient peste … min”. Seed-demo: o sarcină reception_handoff deschisă.",
    targets: {
      notificare: "text=Conversație WhatsApp de preluat >> nth=0",
      "buton-inchide": 'role=button[name="Închide"] >> nth=0',
    },
  },
  {
    id: "comunicare-cu-pacientii/receptie-ai",
    persona: "admin",
    route: "/account",
    setup: async (page) => {
      await page.getByRole("tab", { name: "Recepție" }).click();
      await page.getByText("Starea recepției AI").waitFor();
    },
    planned: true,
    note:
      "Organizație › Recepție: starea recepției AI (Activă), numărul NeuralMed, codurile de redirecționare și, în dreapta, cuvintele-cheie de urgență. Număr demo, nu unul real.",
    targets: {
      stare: "text=Starea recepției AI",
      numar: "text=Număr NeuralMed",
      secunde: "#no-answer",
      coduri: "text=Coduri de redirecționare",
      "cuvinte-cheie": "text=Cuvinte-cheie de urgență",
    },
  },
  {
    id: "comunicare-cu-pacientii/follow-up",
    persona: "medic",
    route: "/dashboard",
    setup: async (page) => {
      // The dialog opens only right after a note is confirmed. Seed-demo keeps
      // a visit whose review is complete; open it and confirm.
      await page.locator('a[href^="/visits/"]').first().click();
      await page.getByRole("button", { name: /Confirm/ }).first().click();
      await page.getByRole("dialog", { name: "Programați un follow-up?" }).waitFor();
    },
    clipTo: 'role=dialog[name="Programați un follow-up?"]',
    planned: true,
    note:
      "Fereastra „Programați un follow-up?” după confirmarea notei unei vizite demo; cabinetul demo are un formular de follow-up publicat. Captura confirmă nota — rulați doar pe cabinetul demo, după docs:seed.",
    targets: {
      formular: "#followup-template",
      zile: "#followup-days",
      "buton-programeaza": 'role=button[name="Programează follow-up"]',
      "buton-sari": 'role=button[name="Sări peste"]',
    },
  },
];
