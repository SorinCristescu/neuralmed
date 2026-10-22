import Link from "next/link";

import { NewPlatformTemplateDialog } from "@/components/features/platform/templates/NewPlatformTemplateDialog";
import { DOCUMENT_CATALOGUE } from "@/features/documents/catalogue";
import { FORM_KINDS, type FormKind } from "@/features/forms/guard";
import { listPlatformTemplates } from "@/features/platform/server/formTemplates";
import { requirePlatformCap } from "@/lib/auth/platform-context";

export const metadata = { title: "Șabloane" };
export const dynamic = "force-dynamic";

// The platform template library: every template a practice can start from —
// clinical notes, consents, questionnaires and medical documents — edited in
// the same visual builder practices use. A practice adopts one from
// Formulare → Formular nou → Din șablon, and a published new version reaches
// every practice that adopted it as an update (template lineage, W8).

const KIND_LABEL: Record<FormKind, string> = {
  clinical_note: "Note medicale",
  consent: "Consimțăminte",
  medical_document: "Documente medicale",
  previsit_intake: "Chestionare pre-consultație",
  followup: "Follow-up",
  admin_doc: "Documente administrative",
};

const ORDER: FormKind[] = [
  "clinical_note",
  "consent",
  "medical_document",
  "previsit_intake",
  "followup",
  "admin_doc",
];

const DOC_NAME = new Map(DOCUMENT_CATALOGUE.map((d) => [d.kind, d.name]));

export default async function PlatformTemplatesPage() {
  const ctx = await requirePlatformCap("databases");
  const templates = await listPlatformTemplates();
  const kinds = ORDER.filter((k) => FORM_KINDS.includes(k));

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid max-w-4xl gap-8 p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="grid gap-1">
            <h1 className="font-sans text-2xl font-bold tracking-tight">Șabloane</h1>
            <p className="text-sm text-muted-foreground">
              Ce publicați aici apare la toate cabinetele în Formulare → Din șablon.
              O versiune nouă ajunge ca actualizare la cabinetele care l-au preluat.
            </p>
          </div>
          {ctx.isSuperAdmin && <NewPlatformTemplateDialog />}
        </div>

        {kinds.map((kind) => {
          const rows = templates.filter((t) => t.kind === kind);
          return (
            <section key={kind} className="grid gap-2">
              <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
                {KIND_LABEL[kind]} ({rows.length})
              </h2>
              {rows.length === 0 ? (
                <p className="border border-dashed border-border-muted p-4 font-mono text-xs uppercase tracking-[0.04em] text-faint">
                  Niciun șablon.
                </p>
              ) : (
                <ul className="grid gap-px border border-border-muted bg-border-muted">
                  {rows.map((t) => {
                    const docKind = (t.schema as { documentKind?: string })?.documentKind;
                    return (
                      <li key={t.id} className="bg-card">
                        <Link
                          href={`/platform/templates/${t.id}`}
                          className="flex items-center justify-between gap-4 p-4 transition-colors duration-150 ease-out hover:bg-surface-card"
                        >
                          <span className="min-w-0">
                            <span className="block truncate font-mono text-sm text-foreground">
                              {t.name}
                            </span>
                            <span className="block truncate font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                              {t.key}
                              {docKind && ` · ${DOC_NAME.get(docKind as never) ?? docKind}`}
                              {t.specialty && ` · ${t.specialty}`}
                            </span>
                          </span>
                          <span className="flex shrink-0 gap-1">
                          {t.appliesToAll && (
                            <span className="bg-primary-soft px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.04em] text-foreground">
                              Toate cabinetele
                            </span>
                          )}
                          <span
                            className={
                              t.active
                                ? "shrink-0 bg-success-soft px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.04em] text-foreground"
                                : "shrink-0 bg-surface-deep px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground"
                            }
                          >
                            {t.active ? "Publicat" : "Nepublicat"}
                          </span>
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </main>
  );
}
