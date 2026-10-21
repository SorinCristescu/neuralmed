import { ClientsTable } from "@/components/features/platform/ClientsTable";
import { listClients } from "@/features/platform/server/clients";
import { requirePlatformCap } from "@/lib/auth/platform-context";

export const metadata = { title: "Clienți" };

export default async function ClientsPage() {
  await requirePlatformCap("clients");
  const clients = await listClients();

  return (
    // The page never scrolls: title and filters stay, the rows scroll.
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex min-h-0 flex-1 flex-col gap-4 p-8">
        <h1 className="shrink-0 font-mono text-sm font-medium uppercase tracking-[0.04em]">
          Clienți ({clients.length})
        </h1>
        <ClientsTable clients={clients} />
      </div>
    </main>
  );
}
