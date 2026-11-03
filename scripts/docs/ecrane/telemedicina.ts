import type { Page } from "@playwright/test";

import { byDoc, type ShotDef } from "./types";

// Telemedicina (#257). The demo cabinet has telemedicine on for Dr. Ana Pop
// (persona admin): today's Teleconsultație with Vlad Munteanu sits in an open
// call whenever Azi opens between 08:00 and 19:00 (src/lib/demo/teleconsult.ts),
// and Corina Ene's from yesterday has its journal. The call shots receive the
// simulated patient (they change the demo data): capture them last, then
// reset the capture cabinet.

/** Azi → the call panel → in the call with the patient received. */
async function enterCall(page: Page) {
  await page.locator(byDoc("azi-intra-in-apel")).first().click();
  await page.waitForURL(/\?teleconsult=/, { timeout: 60_000 });
  await page.locator(byDoc("panou-teleconsultatie")).getByRole("button", { name: "Intră în apel" }).click({ timeout: 60_000 });
  const admit = page.getByRole("button", { name: "Primește" });
  const inCall = page.locator(byDoc("confirmare-identitate"));
  await admit.or(inCall).first().waitFor({ timeout: 60_000 });
  if (await admit.isVisible()) await admit.click();
  await inCall.waitFor({ timeout: 30_000 });
  // The Fișă beside the call and the messages under it have loaded.
  await page.getByRole("tab").first().waitFor({ timeout: 60_000 });
  await page.getByText("Se încarcă mesajele…").waitFor({ state: "hidden", timeout: 60_000 });
  // The simulated patient's video starts playing.
  await page.waitForTimeout(1_500);
}

export const TELEMEDICINA: ShotDef[] = [
  {
    id: "telemedicina/pornirea",
    persona: "admin",
    route: "/account?tab=telemedicina",
    note: "Organizație › Teleconsultații, telemedicina pornită: toți pașii Gata, Plata online în Faza B.",
    setup: async (page) => {
      await page.locator(byDoc("pas-pornire")).waitFor({ timeout: 60_000 });
    },
    targets: {
      "pas-pornire": byDoc("pas-pornire"),
      "pas-medici": byDoc("pas-medici"),
      "pas-tipuri": byDoc("pas-tipuri"),
    },
    mask: ["text=/^Pornită de .* pe .*\\.$/"],
  },
  {
    id: "telemedicina/calendar",
    persona: "receptie",
    route: "/appointments",
    note: "Calendarul filtrat pe Video, cu dialogul teleconsultației de azi (Vlad Munteanu) deschis.",
    setup: async (page) => {
      await page.locator(byDoc("filtru-video")).click({ timeout: 60_000 });
      await page.getByRole("option", { name: "Video" }).click({ timeout: 30_000 });
      // Today's, with Vlad Munteanu: below the fold of the week view.
      const event = page.getByRole("button", { name: /Vlad Munteanu/ }).first();
      await event.waitFor({ timeout: 60_000 });
      await event.scrollIntoViewIfNeeded();
      await event.click();
      await page.getByRole("dialog").waitFor({ timeout: 30_000 });
      await page.getByRole("dialog").getByText(/^Se încarcă/).waitFor({ state: "hidden", timeout: 60_000 });
      // No tooltip from the focused button over the dialog.
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.mouse.move(5, 5);
      await page.waitForTimeout(500);
    },
    targets: {
      "filtru-video": "data-doc:filtru-video",
      "marcaj-teleconsultatie": "data-doc:marcaj-teleconsultatie",
    },
    mask: ["data-doc:data-programare", "data-doc:interval-programare"],
  },
  {
    id: "telemedicina/azi",
    persona: "admin",
    route: "/dashboard",
    note: "Azi pentru Dr. Ana Pop, cu teleconsultația lui Vlad Munteanu și butonul Intră în apel.",
    setup: async (page) => {
      await page.locator(byDoc("azi-intra-in-apel")).first().waitFor({ timeout: 60_000 });
    },
    targets: {
      "intra-in-apel": "data-doc:azi-intra-in-apel",
    },
    mask: ["text=/^\\d{2}:\\d{2}$/"],
  },
  {
    id: "telemedicina/inchidere",
    persona: "admin",
    route: "/dashboard",
    note: "Închiderea, după ce pacientul simulat a fost primit: jurnalul și variantele. Primește pacientul (schimbă datele demo).",
    setup: async (page) => {
      await enterCall(page);
      await page.locator(byDoc("apel-medic")).getByRole("button", { name: "Închide teleconsultația" }).first().click();
      await page.locator(byDoc("jurnal-previzualizare")).waitFor({ timeout: 60_000 });
    },
    targets: {
      jurnal: "data-doc:jurnal-previzualizare",
      "incheiata-normal": 'role=button[name="Încheiată normal"]',
    },
    mask: ["data-doc:jurnal-previzualizare"],
  },
  {
    id: "telemedicina/apel",
    persona: "admin",
    route: "/dashboard",
    note: "În apel cu pacientul simulat, identitatea neconfirmată încă. Primește pacientul (schimbă datele demo).",
    setup: enterCall,
    targets: {
      apel: "data-doc:apel-medic",
      "confirmare-identitate": "data-doc:confirmare-identitate",
      mesaje: "data-doc:chat-teleconsultatie",
    },
    mask: [`${byDoc("apel-medic")} video`],
  },
  {
    id: "telemedicina/scribe",
    persona: "admin",
    route: "/dashboard",
    note: "În apel: butonul Pornește scribe-ul, cu acordul dat de pacient în portal. Primește pacientul (schimbă datele demo).",
    setup: enterCall,
    targets: {
      "scribe-apel": "data-doc:scribe-apel",
    },
    mask: [`${byDoc("apel-medic")} video`],
  },
  {
    id: "telemedicina/jurnal",
    persona: "admin",
    route: "/patients",
    note: "Fișa Corinei Ene, Istoric vizite: teleconsultația de ieri, Încheiată normal.",
    setup: async (page) => {
      await page.getByRole("searchbox", { name: "Căutare pacienți" }).fill("Corina Ene");
      const row = page.getByRole("row", { name: /^Corina Ene / }).getByRole("link").first();
      await row.waitFor({ timeout: 60_000 });
      await row.click();
      await page.waitForURL(/\/patients\/[^/?]+/, { timeout: 60_000 });
      await page.getByRole("tab", { name: /Istoric vizite/ }).click({ timeout: 60_000 });
      await page.locator(byDoc("jurnale-teleconsultatie")).waitFor({ timeout: 60_000 });
    },
    targets: {
      jurnale: "data-doc:jurnale-teleconsultatie",
    },
    mask: [byDoc("jurnale-teleconsultatie")],
  },
];
