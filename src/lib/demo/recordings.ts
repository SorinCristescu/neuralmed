// The four demo consultations (docs/plans/cabinet-demo.md §Step 7). Scripts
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
  { slug: "01", title: "Cardiologie: control hipertensiune, ajustare tratament", persona: "owner", file: "01-cardiologie-hta" },
  { slug: "02", title: "Cardiologie: palpitații, trimitere Holter", persona: "owner", file: "02-cardiologie-palpitatii" },
  { slug: "03", title: "Medicină de familie: infecție respiratorie, concediu medical", persona: "doctor", file: "03-mf-infectie-respiratorie" },
  { slug: "04", title: "Medicină de familie: diabet zaharat tip 2, rețetă compensată", persona: "doctor", file: "04-mf-diabet" },
];
