import { notFound } from "next/navigation";

import { ReportBreadcrumbTrail } from "@/components/features/nav/breadcrumb-tabs";
import { AppliesToAllToggle } from "@/components/features/platform/templates/AppliesToAllToggle";
import { PlatformTemplateBuilder } from "@/components/features/platform/templates/PlatformTemplateBuilder";
import { parseFormSchema, type FormSchema } from "@/features/forms/schema";
import { getPlatformTemplate } from "@/features/platform/server/formTemplates";
import { requirePlatformCap } from "@/lib/auth/platform-context";

export const metadata = { title: "Editor șablon" };
export const dynamic = "force-dynamic";

// Platform template builder. Keys of the published version are frozen, as on
// the practice side: practices' copies and every filled form reference them.
export default async function PlatformTemplatePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await requirePlatformCap("databases");
  if (!ctx.isSuperAdmin) notFound();
  const { id } = await params;
  const template = await getPlatformTemplate(id);
  if (!template) notFound();

  const published = parseFormSchema(template.schema);
  const frozenKeys =
    template.active && published.success
      ? published.data.fields.map((f) => f.key)
      : [];

  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <ReportBreadcrumbTrail labels={[template.name]} />
      <div className="flex min-h-0 flex-1 flex-col gap-4 p-8 pb-4">
        <AppliesToAllToggle id={template.id} appliesToAll={template.appliesToAll} published={template.active} />
        <PlatformTemplateBuilder
          id={template.id}
          name={template.name}
          kind={template.kind}
          // A never-published template shows as v0 ("nepublicat").
          version={template.active ? template.version : 0}
          initialSchema={template.workingSchema as FormSchema}
          frozenKeys={frozenKeys}
        />
      </div>
    </main>
  );
}
