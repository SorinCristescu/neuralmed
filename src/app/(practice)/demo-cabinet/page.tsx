import { notFound } from "next/navigation";

import { DemoPanel } from "@/components/features/demo/DemoPanel";
import { isDemo } from "@/lib/demo/mode";

// Demo deployment only (docs/plans/cabinet-demo.md): switch persona, the
// scribe recordings, and "Resetează acum". Every persona can open it, so the
// presenter can always switch back.
export const metadata = { title: "Configurator demo" };
export const dynamic = "force-dynamic";

export default function DemoPage() {
  if (!isDemo()) notFound();
  return (
    <main className="flex flex-1 flex-col overflow-y-auto p-8">
      <DemoPanel />
    </main>
  );
}
