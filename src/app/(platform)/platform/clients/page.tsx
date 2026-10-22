import { ClientsTable } from "@/components/features/platform/ClientsTable";
import { listClients } from "@/features/platform/server/clients";
import { readDemoSwitches } from "@/features/platform/serviceSwitches";
import { platformCaps } from "@/lib/auth/platform-capabilities";
import { requirePlatformCap } from "@/lib/auth/platform-context";

export const metadata = { title: "Clienți" };

export default async function ClientsPage() {
  const ctx = await requirePlatformCap("clients");
  const [clients, demo] = await Promise.all([listClients(), readDemoSwitches()]);
  // Twilio spend: everyone with the list sees the switches, superAdmin flips them.
  const canEditServices = platformCaps(ctx).databases;

  return (
    // The page never scrolls: title and filters stay, the rows scroll.
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex min-h-0 flex-1 flex-col gap-4 p-8">
        <h1 className="shrink-0 font-mono text-sm font-medium uppercase tracking-[0.04em]">
          Clienți ({clients.length})
        </h1>
        <ClientsTable clients={clients} demo={demo} canEditServices={canEditServices} />
      </div>
    </main>
  );
}
