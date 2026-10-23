import { describe, expect, it } from "vitest";

import { proposalRows } from "@/features/patients/proposal-rows";

// What the Medic or the Recepție reads on a pending Propunere de modificare:
// each payload key under the Fișa's own wording.

describe("proposalRows", () => {
  it("labels an identity proposal the way the Fișa does, insurance flattened", () => {
    expect(
      proposalRows("demographics", { source: "intake", idDocNumber: "CJ 712904", insurance: { category: "salariat" } }),
    ).toEqual([
      ["Serie și număr act", "CJ 712904"],
      ["Categorie de asigurat", "salariat"],
    ]);
  });

  it("labels a clinical proposal with the clinical wording, never the insurance one", () => {
    expect(
      proposalRows("history", { category: "surgical", description: "Apendicectomie laparoscopică, 2014" }),
    ).toEqual([
      ["Categorie", "Intervenții chirurgicale"],
      ["Descriere", "Apendicectomie laparoscopică, 2014"],
    ]);
  });

  it("still shows a key it does not know, under its own name", () => {
    expect(proposalRows("supplement", { brand: "X" })).toEqual([["brand", "X"]]);
  });
});
