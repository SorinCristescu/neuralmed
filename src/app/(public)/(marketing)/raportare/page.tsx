import type { Metadata } from "next";

import { ReportingPage } from "@/components/features/marketing/pages/reporting";

export const metadata: Metadata = {
  title: "Raportare",
  description:
    "Raportare CNAS/SIUI, facturare și bilete de trimitere pregătite automat din consultațiile semnate, trimise cu confirmarea medicului.",
  openGraph: { title: "Raportare — NeuralMed", type: "website", locale: "ro_RO" },
};

export default function Page() {
  return <ReportingPage />;
}
