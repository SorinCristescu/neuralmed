import { notFound } from "next/navigation";

import { getMyAssistantConfig } from "@/features/assistant/server/configActions";
import { AssistantConfigForm } from "@/features/assistant/components/AssistantConfigForm";

export const metadata = { title: "Asistent" };

// Assistant settings (TASK-099). Physician-only — non-physicians 404.
export default async function AssistantSettingsPage() {
  const config = await getMyAssistantConfig();
  if (!config) notFound();

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid max-w-3xl gap-6 p-8">
        <header className="grid gap-1">
          <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
            Setări · Asistent
          </p>
          <h1 className="font-sans text-2xl font-bold tracking-tight">
            Asistentul dumneavoastră
          </h1>
          <p className="text-sm text-muted-foreground">
            Întrebați-vă asistentul despre programul, pacienții și facturile
            dumneavoastră — prin text sau voce. Configurarea este personală.
          </p>
        </header>
        <AssistantConfigForm initial={config} />
      </div>
    </main>
  );
}
