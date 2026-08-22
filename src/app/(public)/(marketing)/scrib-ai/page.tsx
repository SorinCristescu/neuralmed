import type { Metadata } from "next";

import { ScribPage } from "@/components/features/marketing/pages/scrib";

export const metadata: Metadata = {
  title: "Scrib AI",
  description:
    "Scrib AI ascultă consultația și schițează nota direct pe formularul tău — anamneză, examen, diagnostic ICD-10, plan. Tu confirmi câmp cu câmp și semnezi.",
  openGraph: { title: "Scrib AI — NeuralMed", type: "website", locale: "ro_RO" },
};

export default function Page() {
  return <ScribPage />;
}
