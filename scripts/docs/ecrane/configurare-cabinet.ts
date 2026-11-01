import type { Page } from "@playwright/test";

import type { ShotDef } from "./types";

// Opens one tab of Organizație (/account) or Profil (/profile).
function openTab(name: string) {
  return async (page: Page) => {
    await page.getByRole("tab", { name }).click();
  };
}

// Opens a tab whose content loads after the click (server actions) and waits
// until `ready` shows, so the picture never catches "Se încarcă…".
function openTabReady(name: string, ready: string) {
  return async (page: Page) => {
    await page.getByRole("tab", { name }).click();
    await page.locator(ready).first().waitFor({ timeout: 30_000 });
  };
}

// Organizație › Recepție › <subtab> (7.8): opens the tab, then the subtab,
// and waits until `ready` shows.
function openReceptionSection(name: string, ready: string) {
  return async (page: Page) => {
    await openTabReady("Recepție", '[data-doc="receptie-stare"]')(page);
    await page.getByRole("tablist", { name: "Secțiunile recepției" }).getByRole("tab", { name }).click();
    await page.locator(ready).first().waitFor({ timeout: 30_000 });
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
    // The demo app never creates organizations: captured in platform mode
    // (npm run docs:dev:platform) as the capture user, who has no cabinet,
    // so /dashboard shows the first-cabinet form. Nothing is submitted.
    persona: "platforma",
    route: "/dashboard",
    setup: async (page) => {
      await page.locator("#org-name").fill("Cabinet Dr. Popescu");
    },
    clipTo: "data-doc:cabinet-nou",
    note: "Ecranul Cabinetul dumneavoastră al unui cont fără cabinet, cu numele completat (fără a apăsa Creează).",
    targets: {
      sigla: 'button[aria-label="Încărcați sigla"]',
      nume: "#org-name",
      creeaza: 'button[type="submit"]',
    },
  },
  {
    id: "configurare-cabinet/organizatie",
    persona: "admin",
    route: "/account",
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
    // The whole tab in one picture: readiness, contract, computers, certificates.
    viewport: { width: 1440, height: 1740 },
    setup: async (page) => {
      await openTabReady("CNAS și semnătură", 'role=heading[name="Certificate înregistrate"]')(page);
      // Calculatoare renders once its device list has loaded.
      await page.locator('role=heading[name="Calculatoare"]').waitFor({ timeout: 30_000 });
    },
    note: "Organizație › CNAS și semnătură, contract completat, un medic fără certificat.",
    targets: {
      pregatire: 'role=heading[name="Pregătire pentru CNAS"]',
      contract: 'role=switch[name="Cabinet în contract cu CNAS"]',
      salveaza: 'role=tabpanel >> role=button[name="Salvează"]',
      calculatoare: 'role=heading[name="Calculatoare"]',
      certificate: 'role=heading[name="Certificate înregistrate"]',
    },
  },
  {
    id: "configurare-cabinet/calculatoare",
    persona: "admin",
    route: "/account",
    setup: openTabAt("CNAS și semnătură", "Calculatoare"),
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
    setup: async (page) => {
      await openReceptionSection("Tablete", '[data-doc="sectiune-tablete"]')(page);
      await page.locator('[data-doc="sectiune-tablete"] >> text=Se încarcă…').waitFor({ state: "detached", timeout: 30_000 });
    },
    clipTo: "data-doc:sectiune-tablete",
    note: "Organizație › Recepție › Tablete, secțiunea Tablete la cabinet, cu o tabletă activă.",
    targets: {
      sectiune: "data-doc:sectiune-tablete",
      nume: 'role=textbox[name="Nume dispozitiv"]',
      inregistreaza: 'role=button[name="Înregistrează"]',
    },
  },
  {
    id: "configurare-cabinet/receptie",
    persona: "admin",
    route: "/account",
    viewport: { width: 1440, height: 1080 },
    setup: openReceptionSection("Număr", '[data-doc="telefon-cabinet"]'),
    note: "Organizație › Recepție › Număr: subtab-urile în stânga, numărul cabinetului și operatorul (blocate în demo).",
    targets: {
      subtaburi: 'role=tablist[name="Secțiunile recepției"]',
      telefon: "data-doc:telefon-cabinet",
      operator: "data-doc:operator-receptie",
    },
  },
  {
    id: "configurare-cabinet/receptie-voce",
    persona: "admin",
    route: "/account",
    viewport: { width: 1440, height: 1080 },
    setup: openReceptionSection("Voce", '[data-doc="asculta-vocea-receptie"]'),
    note: "Organizație › Recepție › Voce: cum se prezintă asistentul, genul vocal, vocea și mostra.",
    targets: {
      prezentare: "#greeting",
      voce: "data-doc:asculta-vocea-receptie",
      salveaza: "data-doc:salveaza-receptie",
    },
  },
  {
    id: "configurare-cabinet/receptie-urgente",
    persona: "admin",
    route: "/account",
    setup: openReceptionSection("Cuvinte-cheie", '[data-doc="sectiune-urgente"]'),
    note: "Organizație › Recepție › Cuvinte-cheie: cuvintele-cheie de urgență (câmpul de adăugare și lista implicită).",
    targets: {
      urgente: "data-doc:sectiune-urgente",
      "cuvant-nou": 'role=textbox[name="Cuvânt sau expresie nouă"]',
    },
  },
  {
    id: "configurare-cabinet/preturi",
    persona: "admin",
    route: "/account",
    setup: openTabReady("Prețuri", '[data-doc="sectiune-tipuri-vizita"]'),
    note: "Organizație › Prețuri: comutatorul Recepției AI și lista tipurilor de vizită ale cabinetului demo.",
    targets: {
      comutator: 'role=switch[name="Recepția AI poate comunica prețurile"]',
      "tip-nou": 'role=button[name="Tip de vizită nou"]',
      modifica: "role=button[name=/^Modifică /]",
    },
  },
  {
    id: "configurare-cabinet/tip-de-vizita",
    persona: "admin",
    route: "/account",
    setup: async (page) => {
      await openTabReady("Prețuri", '[data-doc="sectiune-tipuri-vizita"]')(page);
      await page.getByRole("button", { name: /^Modifică / }).first().click();
      await page.getByRole("dialog").waitFor();
    },
    clipTo: "role=dialog",
    note: "Dialogul Modifică tipul de vizită pentru primul tip de vizită din listă (nesalvat).",
    targets: {
      dialog: "role=dialog",
      pret: "#vt-price",
      online: 'role=switch[name="Se poate programa online"]',
      activ: 'role=switch[name="Activ"]',
    },
  },
  {
    id: "configurare-cabinet/trimiterea-formularelor",
    persona: "admin",
    route: "/account",
    setup: openReceptionSection("Trimitere formulare", 'h2:text-is("Trimiterea formularelor")'),
    note: "Organizație › Recepție › Trimitere formulare, cu setările implicite.",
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
    note: "Profil › Contul meu, planul Professional curent, cu abonament existent.",
    targets: {
      plan: "text=Plan curent:",
      alege: 'role=button[name="Alege planul"] >> nth=0',
      gestioneaza: 'role=button[name="Gestionează abonamentul"]',
    },
  },
  {
    id: "configurare-cabinet/export-date",
    persona: "admin",
    route: "/profile",
    setup: openTabAt("Contul meu", "Exportă datele organizației"),
    note: "Profil › Contul meu al titularului: exportul datelor cabinetului (în curând).",
    targets: {
      export: 'role=button[name="Descarcă CSV"]',
    },
  },
  {
    id: "configurare-cabinet/stergere-cont",
    persona: "medic",
    route: "/profile",
    setup: openTabAt("Date personale", "Ștergerea contului"),
    note: "Profil › Date personale al unui medic care nu e titular, partea de jos: ștergerea contului. Nu apăsați Șterge cont.",
    targets: {
      sterge: 'role=button[name="Șterge cont"]',
    },
  },
];
