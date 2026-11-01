import type { Metadata } from "next";

import { HomePage } from "@/components/features/marketing/pages/home";

export const metadata: Metadata = {
  // absolute: the root layout's "%s · NeuralMed" template would double the
  // brand on the homepage.
  title: { absolute: "NeuralMed — mai puțin timp pe documentație, mai mult timp cu pacientul" },
  description:
    "Scrib AI scrie nota consultației pe formularul cabinetului dumneavoastră, în limba română, iar dumneavoastră o confirmați câmp cu câmp. Agenda, fișa pacientului, aplicația pacienților și Recepția AI, într-o singură platformă.",
  openGraph: {
    title: "NeuralMed — mai puțin timp pe documentație, mai mult timp cu pacientul",
    description:
      "Platforma pentru cabinete medicale private: Scrib AI, asistentul medicului, aplicația pacientului și Recepția AI la telefon. Decizia clinică rămâne a medicului.",
    type: "website",
    locale: "ro_RO",
  },
};

export default function Page() {
  return <HomePage />;
}
