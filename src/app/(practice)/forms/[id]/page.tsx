import { notFound } from "next/navigation";

import { BuilderShell } from "@/components/features/form-builder/BuilderShell";
import type { FormSchema } from "@/features/forms/schema";
import { getVersion } from "@/features/forms/server/actions";

export const metadata = { title: "Editor formular" };

// Builder page (TASK-018): loads the template's working state (latest draft,
// published snapshot, or the empty form for a fresh template) and hands it
// to the client builder. getVersion enforces practice scoping.
export default async function FormBuilderPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const result = await getVersion({ templateId: id });
  if (!result.ok) notFound();

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="p-8">
        <BuilderShell
          templateId={result.data.meta.templateId}
          templateName={result.data.meta.name}
          initialSchema={result.data.schema as FormSchema}
        />
      </div>
    </main>
  );
}
