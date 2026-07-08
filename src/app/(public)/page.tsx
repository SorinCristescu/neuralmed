import type { Metadata } from "next";

import { Landing } from "@/components/features/landing/landing";

// The public landing (TASK-086 scope, built from the approved design
// artifact in docs/NeuralMed-Landing-Page-&-Application): Meddo applies for
// the assistant job at your practice. RO is the primary copy — metadata
// follows it.

export const metadata: Metadata = {
  // absolute: the root layout's "%s · NeuralMed" template would double the
  // brand on the homepage.
  title: { absolute: "NeuralMed — asistentul AI al cabinetului tău" },
  description:
    "Bună — eu sunt Meddo. Recepție 24/7 pe WhatsApp și telefon, documentație clinică schițată în timpul consultației, raportare CNAS pregătită automat. Tu confirmi, tu decizi, tu semnezi — eu mă ocup de restul.",
  openGraph: {
    title: "NeuralMed — asistentul AI al cabinetului tău",
    description:
      "Recepție 24/7, scrib AI și birocrația CNAS — la o fracțiune din costul angajărilor. Decizia clinică rămâne, întotdeauna, a medicului.",
    type: "website",
    locale: "ro_RO",
  },
};

export default function LandingPage() {
  return <Landing />;
}
