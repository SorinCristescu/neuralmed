import type { Metadata } from "next";

import { HomePage } from "@/components/features/marketing/pages/home";

export const metadata: Metadata = {
  // absolute: the root layout's "%s · NeuralMed" template would double the
  // brand on the homepage.
  title: { absolute: "NeuralMed — un asistent AI, tot cabinetul" },
  description:
    "Recepție 24/7 la telefon, confirmări și remindere pe email, documentație scrisă în timpul consultației, asistent virtual pentru medic și raportare CNAS pregătită automat. Tu confirmi, tu decizi, tu semnezi.",
  openGraph: {
    title: "NeuralMed — un asistent AI, tot cabinetul",
    description:
      "Recepție 24/7, Scrib AI, asistent virtual și raportare — la o fracțiune din costul angajărilor. Decizia clinică rămâne a medicului.",
    type: "website",
    locale: "ro_RO",
  },
};

export default function Page() {
  return <HomePage />;
}
