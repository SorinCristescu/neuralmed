import Link from "next/link";
import { notFound } from "next/navigation";

import { getVoiceForwardingSettings } from "@/features/voice/server/actions";
import { ForwardingCard } from "@/components/features/voice/ForwardingCard";

export const metadata = { title: "Operațional" };

// Operational settings (TASK-075, FR-020). Admin-only. Surfaces the Phone AI
// Fallback setup — the practice's voice number + carrier forwarding codes —
// only when Premium; otherwise an upgrade prompt (never an error).
export default async function OperationalSettingsPage() {
  const forwarding = await getVoiceForwardingSettings();
  if (!forwarding) notFound();

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid max-w-3xl gap-6 p-8">
        <header className="grid gap-1">
          <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
            Setări · Operațional
          </p>
          <h1 className="font-sans text-2xl font-bold tracking-tight">
            Asistent vocal telefonic
          </h1>
          <p className="text-sm text-muted-foreground">
            Apelurile la care cabinetul nu răspunde pot fi preluate automat de
            asistentul vocal NeuralMed, în limba română.
          </p>
        </header>

        {forwarding.premium ? (
          <ForwardingCard
            voiceNumber={forwarding.voiceNumber}
            codes={forwarding.codes}
          />
        ) : (
          <div className="grid gap-2 border border-border-muted bg-card p-6">
            <p className="text-sm text-foreground">
              Asistentul vocal telefonic este disponibil pe planul{" "}
              <span className="font-medium">Premium</span>.
            </p>
            <Link
              href="/settings/billing"
              className="w-fit border border-border px-4 py-2 text-sm font-medium hover:bg-primary hover:text-white"
            >
              Vezi planurile
            </Link>
          </div>
        )}
      </div>
    </main>
  );
}
