import type { Metadata } from "next";

import { ReceptionPage } from "@/components/features/marketing/pages/reception";

export const metadata: Metadata = {
  title: "Recepție virtuală",
  description:
    "Programări, reprogramări, anulări, remindere și follow-up pe WhatsApp și telefon, 24/7. Recepționera vede totul într-un singur inbox și intervine când vrea.",
  openGraph: { title: "Recepție — NeuralMed", type: "website", locale: "ro_RO" },
};

export default function Page() {
  return <ReceptionPage />;
}
