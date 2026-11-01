import type { Metadata } from "next";

import { PatientsPage } from "@/components/features/marketing/pages/patients";

export const metadata: Metadata = {
  title: "Aplicația pacientului",
  description:
    "Pacienții dumneavoastră primesc un cont NeuralMed: își confirmă, mută și fac programări, completează formularele, scriu recepției și își văd fișa, de pe telefon, cu notificări.",
  openGraph: { title: "Aplicația pacientului — NeuralMed", type: "website", locale: "ro_RO" },
};

export default function Page() {
  return <PatientsPage />;
}
