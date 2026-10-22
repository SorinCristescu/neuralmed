import { notFound } from "next/navigation";

import { ReportBreadcrumbTrail } from "@/components/features/nav/breadcrumb-tabs";
import { ClientDetail } from "@/components/features/platform/ClientDetail";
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

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <ReportBreadcrumbTrail labels={[data.practice.name]} />
      <div className="p-8">
        <ClientDetail data={data} canDelete={platformCaps(ctx).databases} />
      </div>
    </main>
  );
}
