import type { Metadata } from "next";

import { TERMS } from "@/components/features/marketing/legal-content";
import { LegalPage } from "@/components/features/marketing/pages/legal";

export const metadata: Metadata = {
  title: "Termeni și condiții",
  description:
    "Regulile de folosire a platformei NeuralMed de către cabinete și clinici, inclusiv acordul de prelucrare a datelor.",
  openGraph: { title: "Termeni și condiții — NeuralMed", type: "website", locale: "ro_RO" },
};

export default function Page() {
  return <LegalPage doc={TERMS} />;
}
