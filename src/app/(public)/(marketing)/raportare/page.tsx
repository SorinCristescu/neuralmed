import type { Metadata } from "next";

import { ReportingPage } from "@/components/features/marketing/pages/reporting";

export const metadata: Metadata = {
  title: "Rapoarte",
  description:
    "Vizite, anulări, neprezentări, canale de programare, Recepția AI, activitatea clinică și exporturi, plus jurnalul de acces pentru GDPR.",
  openGraph: { title: "Rapoarte — NeuralMed", type: "website", locale: "ro_RO" },
};

export default function Page() {
  return <ReportingPage />;
}
