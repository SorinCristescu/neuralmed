import type { Metadata } from "next";

import { ScribPage } from "@/components/features/marketing/pages/scrib";

export const metadata: Metadata = {
  title: "Scrib AI",
  description:
    "Înregistrați consultația cu acordul pacientului. După vizită primiți schița notei pe formularul cabinetului, cu sursa fiecărui câmp din transcriere. O confirmați câmp cu câmp.",
  openGraph: { title: "Scrib AI — NeuralMed", type: "website", locale: "ro_RO" },
};

export default function Page() {
  return <ScribPage />;
}
