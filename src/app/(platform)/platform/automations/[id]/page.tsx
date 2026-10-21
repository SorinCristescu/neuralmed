import { notFound } from "next/navigation";

import { EditorLoader } from "@/components/features/platform/automations/EditorLoader";
import { getWorkflow } from "@/features/workflows/server/workflows";
import { getNodeCatalog } from "@/features/workflows/server/workflowActions";
import { requirePlatformCap } from "@/lib/auth/platform-context";

export const metadata = { title: "Editor workflow" };
export const dynamic = "force-dynamic";

export default async function WorkflowEditorPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePlatformCap("workflows");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [workflow, catalog] = await Promise.all([getWorkflow(id), getNodeCatalog()]);
  if (!workflow || !catalog) notFound();

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col">
      <EditorLoader
        catalog={catalog}
        workflow={{
          id: workflow.id,
          name: workflow.name,
          status: workflow.status,
          activeVersionId: workflow.activeVersionId,
          draftGraph: workflow.draftGraph,
        }}
      />
    </main>
  );
}
