import type { Metadata } from "next";

import { Landing } from "@/components/features/landing/landing";

// The assistant's "job application" story (TASK-086 artifact) — now the
// product page for the physician's in-app assistant.
export const metadata: Metadata = {
  title: "Asistentul medicului",
  description:
    "Întrebați, în scris sau cu voce, despre programul și pacienții dumneavoastră. Asistentul răspunde din fișă și programează, mută sau anulează doar după ce confirmați.",
  openGraph: {
    title: "Asistentul medicului — NeuralMed",
    description:
      "Întrebați despre pacienți și agendă. Asistentul răspunde din fișă și acționează doar după confirmarea dumneavoastră.",
    type: "website",
    locale: "ro_RO",
  },
};

export default function AssistantPage() {
  return <Landing />;
}
