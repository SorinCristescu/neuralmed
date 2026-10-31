import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { DEMO_RECORDINGS, recordingsFor } from "@/lib/demo/recordings";
import { SCRIBE_CASES } from "@/lib/demo/blueprint";

import { parseScript } from "../../scripts/demo/generate-consultations";

// The demo consultation scripts (scripts/demo/consultations/*.md) become the
// recordings on the Demo page: one ElevenLabs voice per speaker.

const DIR = join(process.cwd(), "scripts", "demo", "consultations");

describe("parseScript", () => {
  it("reads any upper-case speaker and its voce_<speaker> line", () => {
    const { lines, voices } = parseScript(
      [
        "voce_medic: doc123",
        "voce_pacientă: pat456",
        "voce_soția: wife789",
        "MEDIC: Bună ziua.",
        "PACIENTĂ: Bună ziua, doamna doctor.",
        "SOȚIA: Am venit și eu.",
      ].join("\n"),
    );
    expect(lines).toEqual([
      { speaker: "MEDIC", text: "Bună ziua." },
      { speaker: "PACIENTĂ", text: "Bună ziua, doamna doctor." },
      { speaker: "SOȚIA", text: "Am venit și eu." },
    ]);
    expect(voices).toEqual({ MEDIC: "doc123", PACIENTĂ: "pat456", SOȚIA: "wife789" });
  });

  it("skips timestamps, stage notes and the markdown header", () => {
    const { lines } = parseScript(
      [
        "# Consultația 5",
        "- **Pacient:** Mihai Ionescu",
        "[00:00]",
        "MEDIC: Facem EKG-ul.",
        "[NOTĂ: înregistrare ECG]",
        "",
        "[02:10]",
        "PACIENT: Bine.",
      ].join("\n"),
    );
    expect(lines.map((l) => l.text)).toEqual(["Facem EKG-ul.", "Bine."]);
  });

  it("drops bracketed directions inside a line", () => {
    const { lines } = parseScript("PACIENT: [râde jenat] Nu, doamna doctor.");
    expect(lines).toEqual([{ speaker: "PACIENT", text: "Nu, doamna doctor." }]);
  });

  it("still reads the bold **MEDIC:** form", () => {
    const { lines } = parseScript("**MEDIC:** Luați loc.");
    expect(lines).toEqual([{ speaker: "MEDIC", text: "Luați loc." }]);
  });
});

describe("demo consultation scripts", () => {
  const scripts = readdirSync(DIR).filter((f) => f.endsWith(".md"));

  it("every recording on the Demo page has its script", () => {
    expect(DEMO_RECORDINGS.map((r) => `${r.file}.md`).sort()).toEqual([...scripts].sort());
  });

  it("every scribe case points at an existing script", () => {
    for (const c of SCRIBE_CASES) expect(scripts).toContain(c.script.replace(/^.*\//, ""));
  });

  it.each(scripts)("%s: has lines and a voice for every speaker", (file) => {
    const { lines, voices } = parseScript(readFileSync(join(DIR, file), "utf8"));
    expect(lines.length).toBeGreaterThan(10);
    const missing = [...new Set(lines.map((l) => l.speaker))].filter((s) => !voices[s]);
    expect(missing).toEqual([]);
  });

  // The chart moves by whole weeks every week (blueprint/dates.ts); the audio
  // never moves, so it may only say "two weeks ago", never "on 5 October" or
  // "in April". ("mai" is left out: it is also the adverb "more".)
  it.each(scripts)("%s: speaks no month names (the demo re-dates every week)", (file) => {
    const { lines } = parseScript(readFileSync(join(DIR, file), "utf8"));
    const months = /(?<![\p{L}])(ianuarie|februarie|martie|aprilie|iunie|iulie|august|septembrie|octombrie|noiembrie|decembrie)(?![\p{L}])/iu;
    expect(lines.filter((l) => months.test(l.text))).toEqual([]);
  });
});

describe("recordingsFor", () => {
  // A physician only sees the recordings of their own scribe patients: the
  // doctor persona cannot open the owner's patients.
  it("gives each persona only its own recordings", () => {
    expect(recordingsFor("owner").map((r) => r.slug)).toEqual(["05", "06", "07", "08"]);
    expect(recordingsFor("doctor")).toEqual([]);
    expect(recordingsFor("assistant")).toEqual([]);
  });

  it("matches the physician of each scribe case", () => {
    for (const r of DEMO_RECORDINGS) {
      const c = SCRIBE_CASES.find((s) => s.script.endsWith(`/${r.file}.md`));
      expect(c?.physician, r.file).toBe(r.persona);
    }
  });
});
