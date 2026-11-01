import type { Page } from "@playwright/test";

import type { ShotDef } from "./types";

// The confirmation alert is drawn by the browser from its own clock
// (calendar/helpers.ts confirmationAlert): orange↔red from 30 min before a
// booked appointment, a still orange border once its start has passed. The
// demo data keeps booked appointments only in the future, so the shot sets
// the browser clock around the first upcoming one and reloads.
async function clockAroundBooked(page: Page, offsetMin: number) {
  // Cards render after hydration.
  await page.locator("[data-doc-status]").first().waitFor({ timeout: 30_000 });
  const starts = await page
    .locator('[data-doc-status="booked"]')
    .evaluateAll((els) => els.map((e) => e.getAttribute("data-doc-start") ?? ""));
  const now = Date.now();
  const next = starts
    .map((s) => new Date(s).getTime())
    .filter((t) => Number.isFinite(t) && t > now)
    .sort((a, b) => a - b)[0];
  if (!next) throw new Error("nicio programare neconfirmată (Programat) în săptămâna afișată");
  await page.clock.setFixedTime(new Date(next + offsetMin * 60_000));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.locator("[data-doc-status]").first().waitFor({ timeout: 30_000 });
}

// Opens an appointment still waiting for confirmation, 20 minutes before it
// starts: the calendar shows the confirmation alert on it.
async function openUnconfirmedAppointment(page: Page) {
  await clockAroundBooked(page, -20);
  await page.locator(".nm-confirm-call").first().waitFor({ timeout: 30_000 });
  await page.locator(".nm-confirm-call").first().click();
  await page.locator('[data-doc="dialog-programare"]').waitFor();
}

// Opens an appointment that was never confirmed and whose time has passed:
// the still orange border and "Ora programării a trecut…".
async function openNoShowAppointment(page: Page) {
  await clockAroundBooked(page, 30);
  await page.locator(".nm-confirm-missed").first().waitFor({ timeout: 30_000 });
  // Past cards cannot be dragged, so the drag wrapper marks them
  // aria-disabled; a person can still open them with a click.
  await page.locator(".nm-confirm-missed").first().click({ force: true });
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
    note: "Dialogul unei programări Programat care începe în ~20 min (seed-ul demo).",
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
    note:
      "Fereastra Mută programarea, deschisă din dialogul unei programări. Medicii cabinetului demo au specialități diferite, deci câmpul Medic nu apare (pagina o spune în legendă).",
    targets: {
      data: "#rs-date",
      ora: "#rs-time",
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
    note:
      "Dialogul unei programări Neprezentat (seed-ul demo: o programare neconfirmată de azi, cu ora trecută): mesajul „Ora programării a trecut…” și fără butoane.",
    targets: {
      dialog: "data-doc:dialog-programare",
      "banner-alerta": "data-doc:banner-alerta",
    },
  },
];
