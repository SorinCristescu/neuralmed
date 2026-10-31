// The demo consultations (docs/plans/scrib-audio-cardiologie.md). Scripts
// live in scripts/demo/consultations/*.md; the generated mp3 files are
// uploaded to DEMO_BUCKET under demo-blueprint/audio/ (never committed).

import type { DemoPersonaKey } from "@/lib/demo/personas";

export type DemoRecording = {
  slug: string;
  title: string;
  persona: DemoPersonaKey;
  /** File name in demo-blueprint/audio/ and basename of the script. */
  file: string;
};

export const DEMO_RECORDINGS: readonly DemoRecording[] = [
  { slug: "05", title: "Cardiologie: prima consultație, angină pectorală de efort", persona: "owner", file: "05-cardiologie-angina" },
  { slug: "06", title: "Cardiologie: fibrilație atrială, pregătire pentru cardioversie", persona: "owner", file: "06-cardiologie-fa" },
  { slug: "07", title: "Cardiologie: insuficiență cardiacă decompensată, internare", persona: "owner", file: "07-cardiologie-ic" },
  { slug: "08", title: "Cardiologie: fibrilație atrială nou descoperită, începerea anticoagulării", persona: "owner", file: "08-cardiologie-fa-noua" },
];

/** The recordings a persona gets on the Demo page: its own scribe patients only. */
export function recordingsFor(persona: DemoPersonaKey): DemoRecording[] {
  return DEMO_RECORDINGS.filter((r) => r.persona === persona);
}
