import type { Metadata } from "next";

import { ContactPage } from "@/components/features/marketing/pages/contact";

export const metadata: Metadata = {
  title: "Contact",
  description:
    "Programați o demonstrație NeuralMed pe formularele cabinetului dumneavoastră, scrieți-ne pentru vânzări și suport sau abonați-vă la newsletter.",
  openGraph: { title: "Contact — NeuralMed", type: "website", locale: "ro_RO" },
};

export default function Page() {
  return <ContactPage />;
}
