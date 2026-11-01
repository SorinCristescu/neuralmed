import { notFound } from "next/navigation";

import { ReportBreadcrumbTrail } from "@/components/features/nav/breadcrumb-tabs";
import { ClientDetail } from "@/components/features/platform/ClientDetail";
import { ClientSupportSection } from "@/components/features/support/ClientSupportSection";
import { listTicketsForPlatform } from "@/features/support/server/platform";
import { getClient } from "@/features/platform/server/clients";
import { platformCaps } from "@/lib/auth/platform-capabilities";
import { requirePlatformCap } from "@/lib/auth/platform-context";

export const metadata = { title: "Client" };

export default async function ClientDetailPage({
  params,
}: {
  params: Promise<{ practiceId: string }>;
}) {
  const ctx = await requirePlatformCap("clients");
  const { practiceId } = await params;
  const data = await getClient(practiceId);
  if (!data) notFound();
  const caps = platformCaps(ctx);
  // Suport (#225): this cabinet's sesizări, for those who answer them.
  const tickets = caps.support ? await listTicketsForPlatform({ practiceId }) : null;

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <ReportBreadcrumbTrail labels={[data.practice.name]} />
      <div className="p-8">
        <ClientDetail data={data} canDelete={caps.databases} />
        {tickets && <ClientSupportSection tickets={tickets} />}
      </div>
    </main>
  );
}
