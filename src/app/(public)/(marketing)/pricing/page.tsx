import type { Metadata } from "next";

import { PricingPage } from "@/components/features/marketing/pages/pricing";

export const metadata: Metadata = {
  title: "Prețuri",
  description:
    "Un singur abonament lunar pentru tot cabinetul, fără contract, cu locul medicului titular inclus. Starter €149, Professional €349 cu Scrib AI, Premium €599 cu Recepția AI la telefon. La plata anuală, două luni sunt gratuite. Prețurile nu includ TVA.",
  openGraph: { title: "Prețuri — NeuralMed", type: "website", locale: "ro_RO" },
};

export default function Page() {
  return <PricingPage />;
}
