import type { Metadata } from "next";

import { HomePage } from "@/components/features/marketing/pages/home";

export const metadata: Metadata = {
  // absolute: the root layout's "%s · NeuralMed" template would double the
  // brand on the homepage.
  title: { absolute: "NeuralMed — mai puțin timp pe documentație, mai mult timp cu pacientul" },
  description:
    "Scrib AI schițează nota consultației pe formularul cabinetului tău. Asistentul îți răspunde despre pacienți și agendă. Pacienții au aplicația lor pentru programări, formulare și fișă. Tu confirmi, tu decizi.",
  openGraph: {
    title: "NeuralMed — mai puțin timp pe documentație, mai mult timp cu pacientul",
    description:
      "Scrib AI, asistentul medicului, aplicația pacientului și Recepția AI la telefon, într-o singură fișă. Decizia clinică rămâne a medicului.",
    type: "website",
    locale: "ro_RO",
  },
};

export default function Page() {
  return <HomePage />;
}
