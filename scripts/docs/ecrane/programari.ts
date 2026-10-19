import type { Page } from "@playwright/test";

import type { ShotDef } from "./types";

// Opens the first appointment that is still waiting for confirmation (the
// demo seed keeps one, starting within 30 minutes).
async function openUnconfirmedAppointment(page: Page) {
  await page.locator(".nm-confirm-call").first().click();
  await page.locator('[data-doc="dialog-programare"]').waitFor();
}

// Opens the first appointment already marked Neprezentat (no_show) — the demo
// seed keeps one earlier today, so its card carries the still orange border.
async function openNoShowAppointment(page: Page) {
  await page.locator(".nm-confirm-missed").first().click();
  await page.locator('[data-doc="dialog-programare"]').waitFor();
}

export const PROGRAMARI: ShotDef[] = [
  {
    id: "programari/confirmare",
    persona: "receptie",
    route: "/appointments",
    setup: openUnconfirmedAppointment,
    clipTo: "data-doc:dialog-programare",
    mask: ["data-doc:data-programare", "data-doc:interval-programare"],
    planned: true,
    note: "Dialogul unei programări Programat care începe în ~20 min (seed-demo).",
    targets: {
      dialog: "data-doc:dialog-programare",
      "banner-alerta": "data-doc:banner-alerta",
      "telefon-pacient": "data-doc:telefon-pacient",
      "buton-confirma": "data-doc:buton-confirma",
      "buton-anuleaza": "data-doc:buton-anuleaza",
      "buton-muta": "data-doc:buton-muta",
    },
  },
  {
    id: "programari/calendarul",
    persona: "receptie",
    route: "/appointments",
    mask: ['text=/\\d+ (de )?programări/'],
    planned: true,
    note:
      "Calendarul în vederea Săptămână, săptămâna curentă, cu programări ale cel puțin doi medici (ca să apară filtrul) și statusuri diferite.",
    targets: {
      "buton-azi": 'role=button[name="Sari la azi"]',
      contor: 'text=/\\d+ (de )?programări/',
      anterior: 'role=button[name="Anterior"]',
      urmator: 'role=button[name="Următor"]',
      vederi: 'role=button[name="Vezi pe săptămână"]',
      "filtru-medic": 'role=combobox[name="Filtru medic"]',
      preferinte: 'role=button[name="Preferințe calendar"]',
      "programare-noua": 'role=button[name="Programare nouă"]',
    },
  },
  {
    id: "programari/programare-noua",
    persona: "receptie",
    route: "/appointments",
    setup: async (page) => {
      await page.getByRole("button", { name: "Programare nouă" }).click();
      await page.getByRole("dialog", { name: "Programare nouă" }).waitFor();
      await page.locator("#qb-name").fill("Ana Demo");
      await page.locator("#qb-phone").fill("0700 000 000");
    },
    clipTo: 'role=dialog[name="Programare nouă"]',
    mask: ["#qb-date"],
    planned: true,
    note:
      "Fereastra Programare nouă deschisă din butonul din antet, cu un pacient fictiv completat (nume și telefon), înainte de a apăsa Programează.",
    targets: {
      nume: "#qb-name",
      telefon: "#qb-phone",
      "tip-vizita": 'role=combobox[name="Tip de vizită"]',
      medic: 'role=combobox[name="Medic"]',
      data: "#qb-date",
      ora: "#qb-time",
      "buton-programeaza": 'role=button[name="Programează"]',
    },
  },
  {
    id: "programari/mutare",
    persona: "receptie",
    route: "/appointments",
    setup: async (page) => {
      await openUnconfirmedAppointment(page);
      await page.locator('[data-doc="buton-muta"]').click();
      await page.getByRole("dialog", { name: "Mută programarea" }).waitFor();
    },
    clipTo: 'role=dialog[name="Mută programarea"]',
    mask: ["#rs-date", "#rs-time"],
    planned: true,
    note:
      "Fereastra Mută programarea, deschisă din dialogul unei programări. Cabinetul demo are doi medici cu aceeași specialitate, ca să apară câmpul Medic.",
    targets: {
      data: "#rs-date",
      ora: "#rs-time",
      medic: 'role=dialog[name="Mută programarea"] >> role=combobox[name="Medic"]',
      "buton-muta": 'role=dialog[name="Mută programarea"] >> role=button[name="Mută"]',
    },
  },
  {
    id: "programari/anulare",
    persona: "receptie",
    route: "/appointments",
    setup: async (page) => {
      await openUnconfirmedAppointment(page);
      // First press only: the button turns into "Sigur anulați?". Never the
      // second — the shot must not cancel anything.
      await page.locator('[data-doc="buton-anuleaza"]').click();
      await page.getByRole("button", { name: "Sigur anulați?" }).waitFor();
    },
    clipTo: "data-doc:dialog-programare",
    mask: ["data-doc:data-programare", "data-doc:interval-programare"],
    planned: true,
    note:
      "Dialogul unei programări după PRIMA apăsare pe Anulează programarea: butonul arată „Sigur anulați?”. Nu se apasă a doua oară.",
    targets: {
      dialog: "data-doc:dialog-programare",
      "buton-anuleaza": "data-doc:buton-anuleaza",
    },
  },
  {
    id: "programari/neprezentat",
    persona: "receptie",
    route: "/appointments",
    setup: openNoShowAppointment,
    clipTo: "data-doc:dialog-programare",
    mask: ["data-doc:data-programare", "data-doc:interval-programare"],
    planned: true,
    note:
      "Dialogul unei programări Neprezentat (seed-demo: o programare neconfirmată de azi, cu ora trecută): mesajul „Ora programării a trecut…” și fără butoane.",
    targets: {
      dialog: "data-doc:dialog-programare",
      "banner-alerta": "data-doc:banner-alerta",
    },
  },
];
