import { describe, expect, it } from "vitest";

import { splitSpeech, UlawFramer } from "@/lib/messaging/tts";

// Long phone replies (26 Oct 2026: the closing line of a booking, ~60 words,
// was hard to understand). Two changes: a long reply is synthesized sentence
// by sentence, and the audio reaches Twilio in whole 20 ms frames, never in a
// short frame in the middle of a line.

describe("UlawFramer", () => {
  it("cuts the stream into whole 160-byte frames across chunk boundaries", () => {
    const framer = new UlawFramer();
    const sizes = [...framer.push(Buffer.alloc(250)), ...framer.push(Buffer.alloc(250))].map((f) => f.length);
    expect(sizes).toEqual([160, 160, 160]);
    // 500 bytes in, 480 out: the 20 left wait for the next chunk or the end.
    expect(framer.flush().map((f) => f.length)).toEqual([20]);
    expect(framer.flush()).toEqual([]);
  });

  it("keeps the bytes in order", () => {
    const framer = new UlawFramer();
    const a = Buffer.from(Array.from({ length: 100 }, (_, i) => i));
    const b = Buffer.from(Array.from({ length: 100 }, (_, i) => 100 + i));
    const out = Buffer.concat([...framer.push(a), ...framer.push(b), ...framer.flush()]);
    expect([...out]).toEqual(Array.from({ length: 200 }, (_, i) => i));
  });
});

describe("splitSpeech", () => {
  it("keeps a short reply whole", () => {
    expect(splitSpeech("Vă mai pot ajuta cu ceva?")).toEqual(["Vă mai pot ajuta cu ceva?"]);
  });

  it("splits a long reply on sentence ends, without losing a word", () => {
    const text =
      "Gata, v-am programat: Sorin Cristescu, consultație cardiologie, cu doctor Andrei Pop, marți, douăzeci și șapte octombrie la cincisprezece și treizeci. Primiți confirmarea pe email. Fiind prima consultație la noi, avem un formular de pre-consultație care trebuie completat înainte de vizită. Vă trimitem linkul către formular pe email. Vă rog să-l completați înainte de consultație. Vă mai pot ajuta cu ceva?";
    const parts = splitSpeech(text);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.join(" ")).toBe(text);
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(200);
  });

  it("does not leave a tiny fragment on its own", () => {
    const parts = splitSpeech(
      "Primiți confirmarea pe email. Da. Fiind prima consultație la noi, avem un formular de pre-consultație care trebuie completat înainte de vizită, iar linkul vine tot pe email.",
    );
    for (const p of parts) expect(p.length).toBeGreaterThanOrEqual(25);
  });
});
