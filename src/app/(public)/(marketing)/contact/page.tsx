import type { Metadata } from "next";

import { ContactPage } from "@/components/features/marketing/pages/contact";

export const metadata: Metadata = {
  title: "Contact",
  description:
    "Programează o demonstrație NeuralMed pe formularele cabinetului tău, scrie-ne pentru vânzări și suport sau abonează-te la newsletter.",
  openGraph: { title: "Contact — NeuralMed", type: "website", locale: "ro_RO" },
};

export default function Page() {
  return <ContactPage />;
}
