import type { Metadata } from "next";

import { DPA } from "@/components/features/marketing/legal-content";
import { LegalPage } from "@/components/features/marketing/pages/legal";

export const metadata: Metadata = {
  title: "Acordul de prelucrare a datelor (DPA)",
  description:
    "Cum prelucrează NeuralMed datele pacienților și ale personalului în numele cabinetului (art. 28 GDPR): securitate, subprocesatori, breșe, ștergere.",
  openGraph: { title: "Acordul de prelucrare a datelor — NeuralMed", type: "website", locale: "ro_RO" },
};

export default function Page() {
  return <LegalPage doc={DPA} />;
}
