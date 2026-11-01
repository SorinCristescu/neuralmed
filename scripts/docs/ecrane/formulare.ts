import type { Page } from "@playwright/test";

import type { ShotDef } from "./types";

// Opens the demo cabinet's pre-consultation questionnaire in the builder
// (the demo seed keeps one form created from "Chestionar pre-consult (generic)").
async function openIntakeBuilder(page: Page) {
  await page.getByRole("link", { name: /Chestionar pre-consult/ }).first().click();
  await page.getByRole("tab", { name: "Proprietăți" }).waitFor();
}

// Builder with the first plain text question selected, so the property panel
// shows "Se salvează în Fișa medicală".
async function selectIntakeField(page: Page) {
  await openIntakeBuilder(page);
  await page
    .getByRole("list", { name: "Câmpurile formularului" })
    .getByRole("listitem")
    .filter({ hasText: "De când au început simptomele?" })
    .click();
  await page.getByRole("combobox", { name: "Se salvează în Fișa medicală" }).waitFor();
}

export const FORMULARE: ShotDef[] = [
  {
    id: "formulare/lista",
    persona: "medic",
    route: "/forms",
    note: "Lista Formulare a cabinetului demo: câteva formulare active pe tipuri și cel puțin unul arhivat (secțiunea Arhivate închisă).",
    targets: {
      "buton-formular-nou": 'role=button[name="Formular nou"]',
      "buton-actiuni": "role=button[name=/^Acțiuni pentru /]",
      arhivate: "data-doc:formulare-arhivate",
    },
  },
  {
    id: "formulare/formular-nou",
    persona: "medic",
    route: "/forms",
    setup: async (page) => {
      await page.getByRole("button", { name: "Formular nou" }).click();
      await page.getByRole("radio", { name: "Din șablon" }).click();
    },
    clipTo: "role=dialog",
    note: "Dialogul Formular nou cu punctul de pornire Din șablon ales și lista de șabloane vizibilă.",
    targets: {
      "punct-de-pornire": 'role=radiogroup[name="Punct de pornire"]',
      "din-sablon": 'role=radio[name="Din șablon"]',
      sablon: 'role=combobox[name="Șablon"]',
      "buton-creeaza": 'role=button[name="Creează formularul"]',
    },
  },
  {
    id: "formulare/constructor",
    persona: "medic",
    route: "/forms",
    setup: async (page) => {
      await openIntakeBuilder(page);
      await page.getByRole("button", { name: "Adaugă secțiune" }).click();
    },
    note: "Constructorul unui chestionar pre-consult, cu paleta Câmpuri deschisă în dreapta.",
    targets: {
      "buton-adauga-sectiune": 'role=button[name="Adaugă secțiune"]',
      paleta: 'role=complementary[name="Paletă de câmpuri"]',
      sectiuni: 'role=list[name="Câmpurile formularului"]',
      "tab-proprietati": 'role=tab[name="Proprietăți"]',
      "tab-previzualizare": 'role=tab[name="Previzualizare"]',
      "buton-publica": 'role=button[name="Publică"]',
    },
  },
  {
    id: "formulare/camp-in-fisa",
    persona: "medic",
    route: "/forms",
    setup: selectIntakeField,
    note: "Un câmp text selectat în constructor; panoul Proprietăți arată lista Se salvează în Fișa medicală.",
    targets: {
      camp: 'role=list[name="Câmpurile formularului"] >> li[aria-current="true"]',
      eticheta: 'role=textbox[name="Etichetă"]',
      obligatoriu: 'role=checkbox[name="Obligatoriu"]',
      "fisa-medicala": 'role=combobox[name="Se salvează în Fișa medicală"]',
    },
  },
  {
    id: "formulare/publicare",
    persona: "medic",
    route: "/forms",
    setup: async (page) => {
      await openIntakeBuilder(page);
      await page.getByRole("button", { name: "Publică", exact: true }).click();
      await page.getByRole("dialog").waitFor();
    },
    clipTo: "role=dialog",
    note: "Dialogul de confirmare a publicării unei versiuni noi.",
    targets: {
      dialog: "role=dialog",
      "buton-publica-versiunea": "role=button[name=/^Publică v\\d+/]",
      "buton-inchide": 'role=dialog >> [data-slot="nm-dialog-footer"] >> role=button[name="Închide"]',
    },
  },
  {
    id: "formulare/text-juridic",
    persona: "admin",
    route: "/forms",
    setup: async (page) => {
      await page.getByRole("link", { name: /Consimțământ prelucrare date de sănătate/ }).first().click();
      await page.getByRole("tab", { name: "Proprietăți" }).waitFor();
      // The first item is the section title; select the first field that
      // carries reviewed legal text (it shows the unlock button).
      const items = page.getByRole("list", { name: "Câmpurile formularului" }).getByRole("listitem");
      const unlock = page.getByRole("button", { name: "Înțeleg — modific textul juridic" });
      for (let i = 0; i < (await items.count()); i++) {
        await items.nth(i).click();
        if (await unlock.isVisible()) return;
      }
      throw new Error("niciun câmp cu text juridic în consimțământ");
    },
    note: "Un consimțământ din șablon, cu un câmp de text juridic selectat (blocat până la confirmare).",
    targets: {
      "buton-inteleg": 'role=button[name="Înțeleg — modific textul juridic"]',
      eticheta: 'role=textbox[name="Etichetă"]',
    },
  },
  {
    id: "formulare/actualizari",
    persona: "admin",
    route: "/forms",
    note: "Lista Formulare cu secțiunea Actualizări din biblioteca platformei: o actualizare obișnuită și una obligatorie.",
    targets: {
      actualizari: "data-doc:actualizari-biblioteca",
      "buton-pastrez": 'role=button[name="Păstrez versiunea mea"]',
      "buton-preiau": 'role=button[name="Preiau actualizarea"]',
      "buton-aplica": 'role=button[name="Aplică actualizarea"]',
    },
  },
  {
    id: "formulare/arhivare",
    persona: "medic",
    route: "/forms",
    setup: async (page) => {
      await page.getByRole("button", { name: /^Acțiuni pentru / }).first().click();
      await page.getByRole("menuitem", { name: "Arhivează…" }).click();
      await page.getByRole("dialog").waitFor();
    },
    clipTo: "role=dialog",
    note: "Dialogul Arhivați formularul? pentru un formular care nu este folosit de niciun tip de vizită.",
    targets: {
      dialog: "role=dialog",
      "buton-arhiveaza": 'role=dialog >> role=button[name="Arhivează"]',
      "buton-inchide": 'role=dialog >> [data-slot="nm-dialog-footer"] >> role=button[name="Închide"]',
    },
  },
  {
    id: "formulare/trimitere",
    persona: "admin",
    route: "/account",
    setup: async (page) => {
      await page.getByRole("tab", { name: "Recepție" }).click();
      await page.getByRole("tablist", { name: "Secțiunile recepției" }).getByRole("tab", { name: "Trimitere formulare" }).click();
      await page.getByText("Trimiterea formularelor").waitFor();
    },
    note: "Organizație › Recepție › Trimitere formulare, cardul Trimiterea formularelor, cu chestionarul pre-consultație pornit.",
    targets: {
      card: "text=Trimiterea formularelor",
      "comutator-chestionar": 'role=switch[name="Trimite Chestionar pre-consultație"]',
      expirare: 'role=spinbutton[name="Linkul expiră după (zile)"]',
    },
  },
];
