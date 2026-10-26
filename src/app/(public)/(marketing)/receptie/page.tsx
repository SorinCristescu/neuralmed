import type { Metadata } from "next";

import { ReceptionPage } from "@/components/features/marketing/pages/reception";

export const metadata: Metadata = {
  title: "Recepție virtuală",
  description:
    "Programări, reprogramări și anulări la telefon, 24/7, cu confirmări și remindere pe email. Recepționera primește în aplicație doar ce are nevoie de un om.",
  openGraph: { title: "Recepție — NeuralMed", type: "website", locale: "ro_RO" },
};

export default function Page() {
  return <ReceptionPage />;
}
