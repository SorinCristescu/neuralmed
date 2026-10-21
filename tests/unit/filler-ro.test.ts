import { describe, expect, it } from "vitest";

import {
  FILLER_BOOKING,
  FILLER_CANCEL,
  FILLER_CHECKING,
  FILLER_HANDOFF,
  FILLER_RESCHEDULE,
  fillerForTurn,
  settlesWithin,
  STILL_WAITING_AFTER_MS,
} from "@/lib/voice/filler-ro";

// The relay speaks these BEFORE the agent has decided anything, so the rules
// that matter are about what they must never promise.

describe("fillerForTurn — what the caller hears while the agent works", () => {
  const readBack = "Deci: Ion Popescu, consultație cardiologie, cu Dr. Ionescu, marți 25 august 10:30. Confirmați?";

  it("covers the calendar lookup when the caller asks about times", () => {
    for (const said of [
      "Aș vrea o programare la cardiologie",
      "Mai aveți ceva liber mâine?",
      "La ce oră puteți marți?",
    ]) {
      expect(fillerForTurn({ transcript: said, lastReply: null })).toBe(FILLER_CHECKING);
    }
  });

  it("names the write only when confirming the matching read-back", () => {
    expect(fillerForTurn({ transcript: "da", lastReply: readBack })).toBe(FILLER_BOOKING);
    expect(
      fillerForTurn({
        transcript: "confirm",
        lastReply: "Mut programarea de la luni 10:00 la marți 11:00. Confirmați?",
      }),
    ).toBe(FILLER_RESCHEDULE);
    expect(
      fillerForTurn({
        transcript: "da, sigur",
        lastReply: "Anulez programarea cu Dr. Ionescu de marți 10:30. Confirmați?",
      }),
    ).toBe(FILLER_CANCEL);
  });

  it("never promises a booking on a refusal or a change of mind", () => {
    // "Un moment să vă fac programarea" after "no" would be the agent
    // announcing the exact thing the caller just refused.
    expect(fillerForTurn({ transcript: "nu", lastReply: readBack })).toBeNull();
    expect(fillerForTurn({ transcript: "nu, de fapt nu pot", lastReply: readBack })).toBeNull();
    // A substitution re-stages; it is not a commit.
    expect(
      fillerForTurn({ transcript: "de fapt vreau ora 11", lastReply: readBack }),
    ).toBe(FILLER_CHECKING);
  });

  it("does not read 'dar' or 'nu, da-mi altceva' as consent", () => {
    expect(fillerForTurn({ transcript: "dar aveți și joi?", lastReply: readBack })).not.toBe(
      FILLER_BOOKING,
    );
    expect(
      fillerForTurn({ transcript: "nu, dați-mi altă oră", lastReply: readBack }),
    ).toBeNull();
  });

  it("stays silent on turns that do not wait", () => {
    expect(fillerForTurn({ transcript: "bună ziua", lastReply: null })).toBeNull();
    expect(fillerForTurn({ transcript: "mulțumesc", lastReply: null })).toBeNull();
    expect(fillerForTurn({ transcript: "", lastReply: readBack })).toBeNull();
  });

  it("recognises the read-back in its SPOKEN form", () => {
    // The relay never sees the raw sentence: /api/voice/turn runs speakableRo
    // over every reply first, so "Dr." became "doctor" and "10:30" became
    // words. The markers these rules key on must survive that transform.
    const spoken =
      "Deci: Ion Popescu, consultație cardiologie, cu doctor Ionescu, marți 25 august zece și treizeci. Confirmați?";
    expect(fillerForTurn({ transcript: "da", lastReply: spoken })).toBe(FILLER_BOOKING);
  });

  it("promises a note to a colleague, never a transfer", () => {
    // handoff writes a staff task; the call is not transferred. "Vă fac
    // legătura" would be a promise the system cannot keep.
    for (const said of [
      "Aș vrea să vorbesc cu cineva",
      "Dați-mi vă rog un operator",
      "Pot vorbi cu recepția?",
    ]) {
      expect(fillerForTurn({ transcript: said, lastReply: null })).toBe(FILLER_HANDOFF);
    }
    expect(FILLER_HANDOFF).not.toContain("legătura");
  });

  it("treats 'vorbesc cu cineva despre o programare' as a handoff, not a lookup", () => {
    expect(
      fillerForTurn({ transcript: "vreau să vorbesc cu cineva despre programare", lastReply: null }),
    ).toBe(FILLER_HANDOFF);
  });

  it("works without diacritics, as the transcript often arrives", () => {
    expect(fillerForTurn({ transcript: "as vrea o programare", lastReply: null })).toBe(
      FILLER_CHECKING,
    );
  });
});

describe("the «Un moment, vă rog» wait", () => {
  it("waits for a slow turn instead of speaking at once", async () => {
    expect(STILL_WAITING_AFTER_MS).toBeGreaterThanOrEqual(2000);
    expect(await settlesWithin(new Promise((r) => setTimeout(r, 5)), 200)).toBe(true);
    expect(await settlesWithin(new Promise((r) => setTimeout(r, 300)), 20)).toBe(false);
    expect(await settlesWithin(Promise.reject(new Error("x")), 50)).toBe(true);
    expect(await settlesWithin(new Promise(() => undefined), 0)).toBe(false);
  });
});
