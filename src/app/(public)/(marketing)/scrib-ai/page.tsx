import type { Metadata } from "next";

import { ScribPage } from "@/components/features/marketing/pages/scrib";

export const metadata: Metadata = {
  title: "Scrib AI",
  description:
    "Înregistrezi consultația cu acordul pacientului. După vizită primești schița notei pe formularul cabinetului, cu sursa fiecărui câmp din transcriere. O confirmi câmp cu câmp.",
  openGraph: { title: "Scrib AI — NeuralMed", type: "website", locale: "ro_RO" },
};

export default function Page() {
  return <ScribPage />;
}
