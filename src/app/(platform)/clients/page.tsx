import { ClientsTable } from "@/components/features/platform/ClientsTable";
import { listClients } from "@/features/platform/server/clients";
import { requirePlatformCap } from "@/lib/auth/platform-context";

export const metadata = { title: "Clienți" };

export default async function ClientsPage() {
  await requirePlatformCap("clients");
  const clients = await listClients();

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="flex flex-col gap-4 p-8">
        <h1 className="font-mono text-sm font-medium uppercase tracking-[0.04em]">
          Clienți ({clients.length})
        </h1>
        <ClientsTable clients={clients} />
      </div>
    </main>
  );
}
