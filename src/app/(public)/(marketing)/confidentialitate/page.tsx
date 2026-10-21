import type { Metadata } from "next";

import { PRIVACY } from "@/components/features/marketing/legal-content";
import { LegalPage } from "@/components/features/marketing/pages/legal";

export const metadata: Metadata = {
  title: "Politica de confidențialitate",
  description:
    "Ce date personale prelucrează NeuralMed, de ce, cât timp le păstrează, ce cookie-uri folosește și ce drepturi ai.",
  openGraph: { title: "Politica de confidențialitate — NeuralMed", type: "website", locale: "ro_RO" },
};

export default function Page() {
  return <LegalPage doc={PRIVACY} />;
}
