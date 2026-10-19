import { MergeLog } from "@/components/features/form-builder/MergeLog";
import {
  TemplateList,
  type TemplateListRow,
} from "@/components/features/form-builder/TemplateList";
import { UpstreamUpdates } from "@/components/features/form-builder/UpstreamUpdates";
import { getPracticeContext } from "@/lib/auth/context";
import { canManageKind, FORM_KINDS } from "@/features/forms/guard";
import { listStarters, listTemplates } from "@/features/forms/server/actions";
import {
  getMergeLog,
  getUpstreamUpdates,
} from "@/features/forms/server/upstream-actions";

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

  // W8 — upstream library updates and the record of what was merged without
  // asking. Admin-only (the actions enforce it); best-effort so a library
  // lookup failure never blanks the forms list itself.
  const [updates, mergeLog] = await Promise.all([
    getUpstreamUpdates().catch(() => null),
    getMergeLog().catch(() => null),
  ]);
  const templates: TemplateListRow[] = result.ok ? result.data.templates : [];
  const canManage =
    canManageKind(ctx, "clinical_note") || canManageKind(ctx, "consent");
  const manageableKinds = FORM_KINDS.filter((k) => canManageKind(ctx, k));

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid gap-8 p-8">
        {/* Updates lead: an unread mandated consent change is the one thing on
            this page with a deadline attached. */}
        {updates?.ok && updates.updates.length > 0 && (
          <UpstreamUpdates updates={updates.updates} />
        )}

        <TemplateList
          templates={templates}
          canManage={canManage}
          manageableKinds={manageableKinds}
          starters={starters}
        />

        {/* 🔴 The auto-merge is only defensible while it is visible after the
            fact — see MergeLog's header. Shown whenever anything has been
            merged unasked, never hidden behind a toggle. */}
        {mergeLog?.ok && mergeLog.entries.length > 0 && (
          <section className="grid gap-2">
            <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
              Actualizări aplicate automat
            </h2>
            <MergeLog entries={mergeLog.entries} />
          </section>
        )}
      </div>
    </main>
  );
}
