import type { Metadata } from "next";

import { HomePage } from "@/components/features/marketing/pages/home";

export const metadata: Metadata = {
  // absolute: the root layout's "%s · NeuralMed" template would double the
  // brand on the homepage.
  title: { absolute: "NeuralMed — mai puțin timp pe documentație, mai mult timp cu pacientul" },
  description:
    "Scrib AI scrie nota consultației pe formularul cabinetului tău, în română, iar tu o confirmi câmp cu câmp. Agenda, fișa pacientului și asistentul medicului, într-o singură platformă.",
  openGraph: {
    title: "NeuralMed — mai puțin timp pe documentație, mai mult timp cu pacientul",
    description:
      "Platforma pentru cabinete medicale private: Scrib AI, asistentul medicului, agenda și fișa pacientului. Decizia clinică rămâne a medicului.",
    type: "website",
    locale: "ro_RO",
  },
};

export default function Page() {
  return <HomePage />;
}
