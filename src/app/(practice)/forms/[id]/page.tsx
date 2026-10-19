import { notFound } from "next/navigation";

import dynamic from "next/dynamic";

// Performance budget (TASK-080): the builder (dnd-kit, palette, canvas,
// property panel) is the heaviest client surface — its own chunk.
const BuilderShell = dynamic(() =>
  import("@/components/features/form-builder/BuilderShell").then(
    (m) => m.BuilderShell,
  ),
);
import type { FormSchema } from "@/features/forms/schema";
import { getVersion } from "@/features/forms/server/actions";

export const metadata = { title: "Editor formular" };

// Builder page (TASK-018/019): loads the template's working state (latest
// draft, published snapshot, or the empty form for a fresh template) and
// hands it to the client builder. Keys that exist in the last PUBLISHED
// version are frozen — stable across versions per the FormSchema contract.
// getVersion enforces practice scoping.
export default async function FormBuilderPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const result = await getVersion({ templateId: id });
  if (!result.ok) notFound();

  const { meta } = result.data;

  let frozenKeys: string[] = [];
  if (meta.currentVersion > 0) {
    const published = await getVersion({
      templateId: id,
      version: meta.currentVersion,
    });
    if (published.ok) {
      frozenKeys = (published.data.schema as FormSchema).fields.map((f) => f.key);
    }
  }

  // AI drafting still running: ai_upload template with no version rows yet
  // and no recorded failure (TASK-023).
  const aiDraftPending =
    meta.source === "ai_upload" && meta.version === 0 && !meta.draftError;

  return (
    // Viewport-locked: the two builder columns (and the palette drawer)
    // scroll internally under fixed headers — the page itself never scrolls.
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex min-h-0 flex-1 flex-col p-8 pb-4">
        <BuilderShell
          templateId={meta.templateId}
          templateName={meta.name}
          kind={meta.kind}
          currentVersion={meta.currentVersion}
          frozenKeys={frozenKeys}
          initialSchema={result.data.schema as FormSchema}
          draftError={meta.draftError}
          aiDraftPending={aiDraftPending}
        />
      </div>
    </main>
  );
}
