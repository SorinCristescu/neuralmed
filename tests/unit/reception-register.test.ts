import { describe, expect, it } from "vitest";

import { usesInformalAddress } from "@/features/reception/register";

// The phone receptionist speaks to patients with the Romanian polite form
// ("dumneavoastră": doriți, puteți, vă rog), never "tu".

describe("usesInformalAddress", () => {
  it("flags informal second-person forms", () => {
    for (const t of [
      "Ce zi vrei?",
      "Poți să-mi spui numele?",
      "Te rog să aștepți.",
      "Îți trimit confirmarea.",
      "Ți-am găsit o oră liberă.",
      "Dorești o programare?",
      "Spune-mi ce zi îți convine.",
      "Te programez joi.",
      "Ai nevoie de altceva?",
    ]) {
      expect(usesInformalAddress(t), t).toBe(true);
    }
  });

  it("passes the polite form and ordinary third-person sentences", () => {
    for (const t of [
      "Ce zi v-ar conveni?",
      "Vă rog să așteptați un moment.",
      "Doriți o programare?",
      "Domnule Popescu, programarea este joi la ora zece.",
      "Doctorul are liber la nouă.",
      "Cabinetul este închis acum.",
      "Mulțumesc, doamnă Ionescu.",
      "Pot să vă las un mesaj?",
    ]) {
      expect(usesInformalAddress(t), t).toBe(false);
    }
  });
});
