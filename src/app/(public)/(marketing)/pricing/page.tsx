import type { Metadata } from "next";

import { PricingPage } from "@/components/features/marketing/pages/pricing";

export const metadata: Metadata = {
  title: "Prețuri",
  description:
    "Un abonament lunar pe cabinet, fără contract, cu locul medicului titular inclus. Starter €149, Professional €349 cu Scrib AI, Premium €599 cu Recepția AI la telefon. Plata anuală: 2 luni gratuite. Prețuri fără TVA.",
  openGraph: { title: "Prețuri — NeuralMed", type: "website", locale: "ro_RO" },
};

export default function Page() {
  return <PricingPage />;
}
