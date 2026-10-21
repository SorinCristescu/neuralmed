import { describe, expect, it } from "vitest";

import { extractWalkthroughs, plainStepText, routeMatches } from "@/lib/docs/walkthrough";

// Tours come from the docs pages' own steps: a <Pasi> block whose steps name
// their on-screen target (tinta) becomes a tour; the step text is the MDX as
// plain text.

const page = `---
title: Confirmarea unei programări
---

## Pași

<Pasi ecran="appointments">
  <Pas titlu="Deschideți programarea" tinta="programare-neconfirmata">
    Apăsați pe cardul care **clipește** în calendar.
  </Pas>
  <Pas titlu="Sunați pacientul">
    Numărul apare la [Telefon pacient](/documentatie/x).
  </Pas>
  <Pas titlu="Confirmați" tinta="buton-confirma">
    Apăsați <Buton>Confirmă</Buton>, jos în stânga. {/* nota autorului */}
  </Pas>
</Pasi>

<Pasi>
  <Pas titlu="Fără ținte">Nimic de arătat pe ecran.</Pas>
</Pasi>

<Pasi ecran="account" tab="cnas">
  <Pas titlu="Salvați" tinta="salveaza-cnas" />
</Pasi>
`;

describe("extractWalkthroughs", () => {
  it("turns targeted <Pasi> blocks into tours, in order", () => {
    expect(extractWalkthroughs(page)).toEqual([
      {
        screen: "appointments",
        steps: [
          {
            title: "Deschideți programarea",
            text: "Deschideți programarea. Apăsați pe cardul care clipește în calendar.",
            target: "programare-neconfirmata",
          },
          { title: "Sunați pacientul", text: "Sunați pacientul. Numărul apare la Telefon pacient." },
          { title: "Confirmați", text: "Confirmați. Apăsați Confirmă, jos în stânga.", target: "buton-confirma" },
        ],
      },
      { screen: "account", tab: "cnas", steps: [{ title: "Salvați", text: "Salvați", target: "salveaza-cnas" }] },
    ]);
  });

  it("finds nothing on a page without targets", () => {
    expect(extractWalkthroughs("<Pasi><Pas titlu=\"A\">a</Pas></Pasi>")).toEqual([]);
  });
});

describe("plainStepText", () => {
  it("caps a long step", () => {
    expect(plainStepText("a ".repeat(400), 20)).toHaveLength(20);
  });
});

describe("routeMatches", () => {
  it("matches a docs route pattern to an app path", () => {
    expect(routeMatches("/patients/[id]", "/patients/6f1c?tab=analize")).toBe(true);
    expect(routeMatches("/patients/[id]", "/patients")).toBe(false);
    expect(routeMatches("/appointments", "/appointments/")).toBe(true);
    expect(routeMatches("/reports/export/*", "/reports/export/cnas")).toBe(true);
    expect(routeMatches("/reports/export/*", "/reports")).toBe(false);
    expect(routeMatches("/account", "/accounts")).toBe(false);
  });
});
