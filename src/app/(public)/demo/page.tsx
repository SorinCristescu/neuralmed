import type { Metadata } from "next";

import { DemoRequestForm } from "@/components/features/platform/DemoRequestForm";

export const metadata: Metadata = {
  title: "Programează o demonstrație",
  description:
    "Vedeți NeuralMed pe formularele cabinetului dumneavoastră — o demonstrație de 30 de minute, fără obligații.",
};

// Public demo-request page (W5 — TASK-116). B2B contact under legitimate
// interest; plain copy per Voice & Tone (concrete, no hype).
export default function DemoPage() {
  return (
    <main className="mx-auto grid w-full max-w-xl gap-6 p-8">
      <header className="grid gap-2">
        <h1 className="font-sans text-2xl font-bold tracking-tight">
          Programează o demonstrație
        </h1>
        <p className="text-sm text-muted-foreground">
          30 de minute, pe formularele cabinetului dumneavoastră: nota
          consultației redactată automat, recepția pe WhatsApp și raportarea.
          Vă răspundem în aceeași zi lucrătoare pentru confirmarea orei.
        </p>
      </header>
      <DemoRequestForm />
      <p className="text-[11px] text-faint">
        Datele din formular sunt folosite exclusiv pentru programarea
        demonstrației (interes legitim). Nu trimitem newslettere; puteți cere
        oricând ștergerea scriind la contact@neuralmed.ro.
      </p>
    </main>
  );
}
