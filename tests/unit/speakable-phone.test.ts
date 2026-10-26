import { describe, expect, it } from "vitest";

import { cardinalWordsRo, speakablePhoneRo } from "../../src/lib/voice/speakable";

// The phone voice (ElevenLabs Flash v2.5) does NOT turn digits into words, so
// every number in a Recepția AI reply has to arrive as Romanian words. Live
// call, 26 Oct 2026: "la 15 și 30, 13 și 30 sau 13" reached the voice as
// digits and the caller heard mumbling.

const noDigits = (s: string) => expect(s).not.toMatch(/\d/);

describe("cardinalWordsRo", () => {
  it("reads any whole number up to the hundreds of thousands", () => {
    expect(cardinalWordsRo(0)).toBe("zero");
    expect(cardinalWordsRo(13)).toBe("treisprezece");
    expect(cardinalWordsRo(60)).toBe("șaizeci");
    expect(cardinalWordsRo(99)).toBe("nouăzeci și nouă");
    expect(cardinalWordsRo(100)).toBe("o sută");
    expect(cardinalWordsRo(150)).toBe("o sută cincizeci");
    expect(cardinalWordsRo(200)).toBe("două sute");
    expect(cardinalWordsRo(1000)).toBe("o mie");
    expect(cardinalWordsRo(2026)).toBe("două mii douăzeci și șase");
    expect(cardinalWordsRo(21000)).toBe("douăzeci și una de mii");
  });
});

describe("speakablePhoneRo", () => {
  it("reads the hours the model writes with «și» (the live bug)", () => {
    const out = speakablePhoneRo("Marți după-amiază avem la 15 și 30, 13 și 30 sau 13. Care v-ar conveni?");
    expect(out).toBe(
      "Marți după-amiază avem la cincisprezece și treizeci, treisprezece și treizeci sau ora treisprezece. Care v-ar conveni?",
    );
  });

  it("reads a bare hour after «la» as a clock hour", () => {
    expect(speakablePhoneRo("Vă convine la 9?")).toBe("Vă convine la ora nouă?");
  });

  it("keeps what speakableRo already does: clock times, days of the month", () => {
    const out = speakablePhoneRo("marți, 27 octombrie la 15:30");
    expect(out).toBe("marți, douăzeci și șapte octombrie la cincisprezece și treizeci");
  });

  it("leaves no digit at all for the voice", () => {
    noDigits(speakablePhoneRo("Consultația costă 150 de lei și durează 30 min."));
    noDigits(speakablePhoneRo("Avem 2 locuri libere, la 10 și la 11 și 45."));
    noDigits(speakablePhoneRo("Sunați la 0721 123 456."));
  });

  it("does not touch a reply without numbers", () => {
    expect(speakablePhoneRo("Vă mai pot ajuta cu ceva?")).toBe("Vă mai pot ajuta cu ceva?");
  });
});
