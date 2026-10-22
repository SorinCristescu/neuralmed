import type { Metadata } from "next";

import { PricingPage } from "@/components/features/marketing/pages/pricing";

export const metadata: Metadata = {
  title: "Prețuri",
  description:
    "Un preț pe cabinet, transparent. Start, Cabinet și Clinică — 7 zile gratuit pe orice plan.",
  openGraph: { title: "Prețuri — NeuralMed", type: "website", locale: "ro_RO" },
};

export default function Page() {
  return <PricingPage />;
}
