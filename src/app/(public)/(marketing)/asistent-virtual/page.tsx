import type { Metadata } from "next";

import { Landing } from "@/components/features/landing/landing";

// The assistant's "job application" story (TASK-086 artifact) — now the
// product page for the physician's in-app assistant.
export const metadata: Metadata = {
  title: "Asistent virtual",
  description:
    "Asistentul AI al medicului: întreabă-l orice despre pacienți și agendă, scris sau cu voce — și execută, după confirmarea ta. Decizia clinică rămâne a medicului.",
  openGraph: {
    title: "Asistent virtual — NeuralMed",
    description:
      "Întreabă, cere, confirmă. Asistentul virtual al cabinetului tău răspunde pe loc și acționează doar cu aprobarea ta.",
    type: "website",
    locale: "ro_RO",
  },
};

export default function AssistantPage() {
  return <Landing />;
}
