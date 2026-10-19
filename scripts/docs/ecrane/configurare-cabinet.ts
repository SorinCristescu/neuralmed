import type { Page } from "@playwright/test";

import type { ShotDef } from "./types";

// Opens one tab of Organizație (/account) or Profil (/profile).
function openTab(name: string) {
  return async (page: Page) => {
    await page.getByRole("tab", { name }).click();
  };
}

// Scrolls a section of the open tab into view (the page column scrolls
// internally, so the window itself never moves).
function openTabAt(name: string, section: string) {
  return async (page: Page) => {
    await page.getByRole("tab", { name }).click();
    await page.getByText(section, { exact: true }).first().scrollIntoViewIfNeeded();
  };
}

export const CONFIGURARE_CABINET: ShotDef[] = [
  {
    id: "configurare-cabinet/creare-cabinet",
    persona: "admin",
    route: "/organizations/new",
    planned: true,
    note: "Formularul Organizație nouă, gol.",
    targets: {
      sigla: 'role=button[name="Încărcați sigla"]',
      nume: 'role=textbox[name="Numele cabinetului"]',
      creeaza: 'role=button[name="Creează cabinetul"]',
    },
  },
  {
    id: "configurare-cabinet/asistent-pas-1",
    persona: "admin",
    route: "/onboarding",
    planned: true,
    note: "Asistentul de configurare la pasul Date cabinet. Cere un cabinet demo încă neactivat (cel activ arată doar ecranul final).",
    targets: {
      pasi: 'role=list[name="Pașii configurării"]',
      nume: 'role=textbox[name="Numele cabinetului"]',
      specialitate: 'role=combobox[name="Specialitate"]',
      continua: 'role=button[name="Continuă"]',
    },
  },
  {
    id: "configurare-cabinet/program",
    persona: "admin",
    route: "/onboarding",
    planned: true,
    note: "Pasul Program și servicii: un medic cu program salvat, două tipuri de vizită, CNAS bifat. Cere un cabinet demo neactivat, ajuns la pasul 4.",
    targets: {
      program: "text=Programul fiecărui medic",
      "salveaza-program": 'role=button[name=/Salvează programul|Salvat/] >> nth=0',
      tipuri: "text=Tipuri de vizită",
      cnas: "text=Cabinet în contract cu CNAS",
      creeaza: 'role=button[name="Creează cabinetul"]',
    },
  },
  {
    id: "configurare-cabinet/organizatie",
    persona: "admin",
    route: "/account",
    planned: true,
    note: "Organizație › Date organizație, cu sigla demo și toate câmpurile completate.",
    targets: {
      sigla: 'role=button[name="Schimbă sigla"]',
      nume: 'role=textbox[name="Numele organizației"]',
      salveaza: 'role=button[name="Salvează"]',
    },
  },
  {
    id: "configurare-cabinet/membri",
    persona: "admin",
    route: "/account",
    setup: openTab("Membri"),
    planned: true,
    note: "Organizație › Membri: proprietar, un medic, un asistent, un recepționer și o invitație În așteptare.",
    targets: {
      adauga: 'role=button[name="Adaugă membru"]',
      "rol-clinic": 'role=combobox[name="Rol clinic"] >> nth=0',
      admin: 'role=columnheader[name="Admin"]',
      tabel: "role=table",
    },
  },
  {
    id: "configurare-cabinet/invitatie",
    persona: "admin",
    route: "/account",
    setup: async (page) => {
      await page.getByRole("tab", { name: "Membri" }).click();
      await page.getByRole("button", { name: "Adaugă membru" }).click();
      await page.getByRole("dialog").waitFor();
    },
    clipTo: "role=dialog",
    planned: true,
    note: "Dialogul Invită un coleg, rolul Medic ales (apare și specialitatea).",
    targets: {
      email: 'role=textbox[name="Email"]',
      rol: 'role=combobox[name="Rol"]',
      trimite: 'role=button[name="Trimite invitația"]',
    },
  },
  {
    id: "configurare-cabinet/cnas",
    persona: "admin",
    route: "/account",
    setup: openTab("CNAS și semnătură"),
    planned: true,
    note: "Organizație › CNAS și semnătură, contract completat, un medic fără certificat.",
    targets: {
      pregatire: "text=Pregătire pentru CNAS",
      contract: 'role=switch[name="Cabinet în contract cu CNAS"]',
      salveaza: 'role=button[name="Salvează"]',
      calculatoare: 'role=heading[name="Calculatoare"]',
      certificate: 'role=heading[name="Certificate înregistrate"]',
    },
  },
  {
    id: "configurare-cabinet/calculatoare",
    persona: "admin",
    route: "/account",
    setup: openTabAt("CNAS și semnătură", "Calculatoare"),
    planned: true,
    note: "Secțiunea Calculatoare, cu un calculator demo asociat (pornit).",
    targets: {
      sectiune: 'section:has(h2:text-is("Calculatoare"))',
      adauga: 'role=button[name="Adaugă calculator"]',
    },
  },
  {
    id: "configurare-cabinet/tablete",
    persona: "admin",
    route: "/account",
    setup: openTabAt("Recepție", "Tablete la cabinet"),
    planned: true,
    note: "Organizație › Recepție, secțiunea Tablete la cabinet, cu o tabletă activă.",
    targets: {
      sectiune: 'section:has-text("Tablete la cabinet")',
      nume: 'role=textbox[name="Nume dispozitiv"]',
      inregistreaza: 'role=button[name="Înregistrează"]',
    },
  },
  {
    id: "configurare-cabinet/receptie",
    persona: "admin",
    route: "/account",
    setup: openTab("Recepție"),
    planned: true,
    note: "Organizație › Recepție, coloana stângă: starea recepției, numărul cabinetului, vocea.",
    targets: {
      stare: "text=Starea recepției AI",
      telefon: 'role=textbox[name="Telefon"]',
      operator: 'role=combobox[name="Operator"]',
      voce: 'role=button[name="Ascultă vocea"]',
      salveaza: 'role=button[name="Salvează"]',
    },
  },
  {
    id: "configurare-cabinet/receptie-urgente",
    persona: "admin",
    route: "/account",
    setup: openTab("Recepție"),
    planned: true,
    note: "Organizație › Recepție, coloana dreaptă: cuvinte-cheie de urgență și prețuri (cel puțin un preț).",
    targets: {
      urgente: "text=Cuvinte-cheie de urgență",
      preturi: "text=Prețuri comunicate de asistent",
    },
  },
  {
    id: "configurare-cabinet/trimiterea-formularelor",
    persona: "admin",
    route: "/account",
    setup: openTabAt("Recepție", "Trimiterea formularelor"),
    planned: true,
    note: "Secțiunea Trimiterea formularelor, cu setările implicite.",
    targets: {
      sectiune: 'section:has-text("Trimiterea formularelor")',
      canale: "text=Canale >> nth=0",
      expirare: 'role=spinbutton[name="Linkul expiră după (zile)"]',
    },
  },
  {
    id: "configurare-cabinet/facturi",
    persona: "admin",
    route: "/account",
    setup: openTab("Facturi"),
    planned: true,
    note: "Organizație › Facturi, cu o ciornă, o factură emisă și una plătită.",
    targets: {
      filtre: 'role=button[name="Toate"]',
      emite: 'role=button[name="Emite"] >> nth=0',
      pdf: 'role=link[name="PDF"] >> nth=0',
      tabel: "role=table",
    },
  },
  {
    id: "configurare-cabinet/abonament",
    persona: "admin",
    route: "/profile",
    setup: openTab("Contul meu"),
    planned: true,
    note: "Profil › Contul meu, planul Professional curent, cu abonament existent.",
    targets: {
      plan: "text=Plan curent:",
      alege: 'role=button[name="Alege planul"] >> nth=0',
      gestioneaza: 'role=button[name="Gestionează abonamentul"]',
    },
  },
  {
    id: "configurare-cabinet/stergere-cont",
    persona: "admin",
    route: "/profile",
    setup: openTabAt("Contul meu", "Ștergerea contului"),
    planned: true,
    note: "Profil › Contul meu, partea de jos: exportul datelor (în curând) și ștergerea contului. Nu apăsați Șterge cont.",
    targets: {
      export: 'role=button[name="Descarcă CSV"]',
      sterge: 'role=button[name="Șterge cont"]',
    },
  },
];
