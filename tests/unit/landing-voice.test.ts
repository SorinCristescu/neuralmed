import { describe, expect, it } from "vitest";

import {
  CLIP_IDS,
  clipUrl,
  GREETING,
  nameSentence,
  NARRATOR,
  sanitizeName,
} from "@/components/features/landing/voice-lines";

// The landing voice's single source of truth. These guard the invariant the
// whole feature relies on: every narrated section has a clip, and the typed
// name is neutralized before it reaches ElevenLabs.

// Narrated clip ids in declaration order. Usually equal to a section DOM id;
// "s-cta" is the exception — the closing "s-hire" section opts into it via
// data-narr-clip.
const NARRATED_IDS = [
  "s-not",
  "s-journey",
  "s-always",
  "s-scribe",
  "s-paper",
  "s-ask",
  "s-act",
  "s-cost",
  "s-refs",
  "s-pricing",
  "s-cta",
];

describe("voice-lines map", () => {
  it("NARRATOR covers exactly the narrated clip ids", () => {
    expect(Object.keys(NARRATOR).sort()).toEqual([...NARRATED_IDS].sort());
  });

  it("every narrated line has non-empty ro + en", () => {
    for (const line of Object.values(NARRATOR)) {
      expect(line.ro.trim().length).toBeGreaterThan(0);
      expect(line.en.trim().length).toBeGreaterThan(0);
    }
  });

  it("CLIP_IDS = greeting followed by one clip per narrated line", () => {
    expect(CLIP_IDS).toEqual([GREETING.id, ...NARRATED_IDS]);
    expect(CLIP_IDS).toHaveLength(12);
  });

  it("clipUrl maps an id to its public mp3 path", () => {
    expect(clipUrl("s-ask")).toBe("/assets/audio/s-ask.mp3");
    expect(clipUrl(GREETING.id)).toBe("/assets/audio/greeting.mp3");
  });
});

describe("sanitizeName", () => {
  it("keeps Romanian letters, single spaces and hyphens", () => {
    expect(sanitizeName("Ștefan-Ioan")).toBe("Ștefan-Ioan");
    expect(sanitizeName("  Ana   Maria ")).toBe("Ana Maria");
  });

  it("strips digits, punctuation and markup characters", () => {
    expect(sanitizeName("Ava123!")).toBe("Ava");
    const cleaned = sanitizeName("<b>Sofia</b>");
    expect(cleaned).not.toMatch(/[<>/]/);
  });

  it("caps the length", () => {
    expect(sanitizeName("a".repeat(50))).toHaveLength(24);
  });
});

describe("nameSentence", () => {
  it("builds the closing line around the name", () => {
    expect(nameSentence("Sofia")).toBe(
      "Ne-am înțeles. De azi, îmi spui Sofia.",
    );
  });
});
