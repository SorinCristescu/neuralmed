import { notFound } from "next/navigation";

import { DemoTeleconsultSplit } from "@/components/features/demo/DemoTeleconsultSplit";
import { isDemo } from "@/lib/demo/mode";

// Configurator demo › Teleconsultația, din ambele părți (#294, Q-F1).
export const metadata = { title: "Teleconsultația, din ambele părți" };
export const dynamic = "force-dynamic";

export default function DemoTeleconsultPage() {
  if (!isDemo()) notFound();
  return (
    <main className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden p-4 lg:p-6">
      <DemoTeleconsultSplit />
    </main>
  );
}
