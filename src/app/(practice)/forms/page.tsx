import {
  TemplateList,
  type TemplateListRow,
} from "@/components/features/form-builder/TemplateList";
import { getPracticeContext } from "@/lib/auth/context";
import { canManageKind } from "@/features/forms/guard";
import { listStarters, listTemplates } from "@/features/forms/server/actions";

export const metadata = { title: "Formulare" };

// Forms list page (TASK-020). The create button shows for anyone who can
// manage at least one kind (physician: all; admin: consent/admin_doc);
// the server actions re-check per kind regardless.
export default async function FormsPage() {
  const [ctx, result, starters] = await Promise.all([
    getPracticeContext(),
    listTemplates(),
    listStarters(),
  ]);
  const templates: TemplateListRow[] = result.ok ? result.data.templates : [];
  const canManage =
    canManageKind(ctx, "clinical_note") || canManageKind(ctx, "consent");

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="p-8">
        <TemplateList
          templates={templates}
          canManage={canManage}
          starters={starters}
        />
      </div>
    </main>
  );
}
