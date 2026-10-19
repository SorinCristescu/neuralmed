"use client";

import * as React from "react";

import {
  importStarterTemplates,
  saveDefaultTemplate,
  setDefaultTemplateActive,
} from "@/features/platform/server/formTemplateActions";
import type { PlatformTemplateRow } from "@/features/platform/server/formTemplates";
import { NMButton } from "@/components/nm/button";
import {
  NMDialog,
  NMDialogContent,
  NMDialogDescription,
  NMDialogFooter,
  NMDialogHeader,
  NMDialogTitle,
} from "@/components/nm/dialog";
import { NMInput, NMLabel, NMTextarea } from "@/components/nm/input";
import { notify } from "@/lib/toast";

// Operator UI for platform-default form templates (W2). Deliberately
// JSON-first: this is an internal curation surface — the practice-side
// visual builder stays the place forms are *designed*; here they are
// *published as defaults*. Every save passes the same publish validation
// practice forms do.

const KIND_LABEL: Record<string, string> = {
  clinical_note: "Notă clinică",
  previsit_intake: "Chestionar pre-vizită",
  followup: "Follow-up",
  consent: "Consimțământ",
  admin_doc: "Document administrativ",
  medical_document: "Document medical",
};

type EditorState = {
  key: string;
  kind: string;
  name: string;
  schemaJson: string;
  /**
   * 🔴 W8 / spec §5.5. Ticking this makes the save AUTO-MERGE into every
   * practice that forked this key — the only thing in the product that
   * rewrites a practice's active template without asking.
   *
   * It is an operator CLAIM about the law, not something a diff can detect,
   * which is why it is a checkbox and not an inference. It resets on every
   * save (server side) so a version marked mandated does not leave the
   * authority set for the next editorial tweak.
   */
  mandatedChange: boolean;
  changeNote: string;
} | null;

export function DefaultTemplatesTable({
  templates,
  canEdit,
}: {
  templates: PlatformTemplateRow[];
  canEdit: boolean;
}) {
  const [editor, setEditor] = React.useState<EditorState>(null);
  const [busy, setBusy] = React.useState(false);

  async function handleImport() {
    if (busy) return;
    setBusy(true);
    try {
      const result = await importStarterTemplates();
      if (!result.ok) return void notify.error(result.message);
      notify.success(`Importate: ${result.imported} șabloane standard.`);
    } finally {
      setBusy(false);
    }
  }

  async function handleToggle(row: PlatformTemplateRow) {
    if (busy) return;
    setBusy(true);
    try {
      const result = await setDefaultTemplateActive({
        id: row.id,
        active: !row.active,
      });
      if (!result.ok) notify.error(result.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!editor || busy) return;
    setBusy(true);
    try {
      const result = await saveDefaultTemplate({
        key: editor.key,
        kind: editor.kind as never,
        name: editor.name,
        schemaJson: editor.schemaJson,
        mandatedChange: editor.mandatedChange,
        changeNote: editor.changeNote || undefined,
      });
      if (!result.ok) return void notify.error(result.message);
      notify.success("Șablonul implicit a fost salvat.");
      setEditor(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 pt-4">
      <section className="flex shrink-0 flex-wrap items-center justify-between gap-2 border bg-card px-4 py-3">
        <div>
          <h2 className="font-mono text-sm font-medium uppercase tracking-[0.04em]">
            Formulare implicite
          </h2>
          <p className="text-xs text-muted-foreground">
            Biblioteca de șabloane pe care cabinetele o copiază la
            configurare. Cabinetele existente păstrează versiunile lor —
            edițiile de aici afectează doar copierile viitoare.
          </p>
        </div>
        {canEdit && (
          <div className="flex gap-2">
            <NMButton size="sm" variant="ghost" onClick={handleImport} disabled={busy}>
              Importă șabloanele standard
            </NMButton>
            <NMButton
              size="sm"
              onClick={() =>
                setEditor({
                  key: "",
                  kind: "clinical_note",
                  name: "",
                  schemaJson: '{\n  "title": "",\n  "locale": "ro",\n  "fields": []\n}',
                  mandatedChange: false,
                  changeNote: "",
                })
              }
            >
              Șablon nou
            </NMButton>
          </div>
        )}
      </section>

      {templates.length === 0 ? (
        <p className="p-8 text-center font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
          Niciun șablon implicit — importați setul standard pentru a începe.
        </p>
      ) : (
        <div className="grid gap-px overflow-y-auto border border-border-muted bg-border-muted">
          {templates.map((row) => (
            <div
              key={row.id}
              className="flex flex-wrap items-center justify-between gap-2 bg-card p-3"
            >
              <div className="grid gap-0.5">
                <p className={`text-sm ${row.active ? "" : "text-faint line-through"}`}>
                  {row.name}
                </p>
                <p className="font-mono text-[11px] text-faint">
                  {row.key} · {KIND_LABEL[row.kind] ?? row.kind}
                </p>
              </div>
              {canEdit && (
                <div className="flex gap-2">
                  <NMButton
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setEditor({
                        key: row.key,
                        kind: row.kind,
                        name: row.name,
                        schemaJson: JSON.stringify(row.schema, null, 2),
                        // Never pre-ticked from the previous version: each
                        // save states its own claim.
                        mandatedChange: false,
                        changeNote: "",
                      })
                    }
                  >
                    Editează
                  </NMButton>
                  <NMButton
                    size="sm"
                    variant="ghost"
                    onClick={() => handleToggle(row)}
                    disabled={busy}
                  >
                    {row.active ? "Dezactivează" : "Reactivează"}
                  </NMButton>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <NMDialog open={editor !== null} onOpenChange={(o) => !o && setEditor(null)}>
        <NMDialogContent className="sm:w-full sm:max-w-2xl">
          <NMDialogHeader>
            <NMDialogTitle>Șablon implicit</NMDialogTitle>
            <NMDialogDescription>
              Schema trece aceeași validare de publicare ca formularele
              cabinetelor.
            </NMDialogDescription>
          </NMDialogHeader>
          {editor && (
            <form onSubmit={handleSave} className="grid gap-3">
              <div className="grid gap-1">
                <NMLabel htmlFor="tpl-key">Cheie (unică, slug)</NMLabel>
                <NMInput
                  id="tpl-key"
                  value={editor.key}
                  onChange={(e) => setEditor({ ...editor, key: e.target.value })}
                  placeholder="cardiology_clinical_note"
                />
              </div>
              <div className="grid gap-1">
                <NMLabel htmlFor="tpl-name">Nume</NMLabel>
                <NMInput
                  id="tpl-name"
                  value={editor.name}
                  onChange={(e) => setEditor({ ...editor, name: e.target.value })}
                />
              </div>
              <div className="grid gap-1">
                <NMLabel htmlFor="tpl-kind">Tip</NMLabel>
                <select
                  id="tpl-kind"
                  value={editor.kind}
                  onChange={(e) => setEditor({ ...editor, kind: e.target.value })}
                  className="h-9 border border-border bg-background px-2 text-sm"
                >
                  {Object.entries(KIND_LABEL).map(([kind, label]) => (
                    <option key={kind} value={kind}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid gap-1">
                <NMLabel htmlFor="tpl-schema">Schema (JSON)</NMLabel>
                <NMTextarea
                  id="tpl-schema"
                  rows={14}
                  value={editor.schemaJson}
                  onChange={(e) =>
                    setEditor({ ...editor, schemaJson: e.target.value })
                  }
                  className="font-mono text-xs"
                />
              </div>
              {/* What changed, for the practice to read before choosing. */}
              <div className="grid gap-2">
                <NMLabel htmlFor="tpl-note">Ce s-a schimbat</NMLabel>
                <NMInput
                  id="tpl-note"
                  value={editor.changeNote}
                  onChange={(e) =>
                    setEditor({ ...editor, changeNote: e.target.value })
                  }
                  placeholder="ex. Textul consimțământului actualizat conform Legii …"
                />
              </div>

              {/* 🔴 The auto-merge switch. The copy says outright what it does,
                  because the alternative is an operator discovering it by
                  rewriting 200 practices' consent forms. */}
              <label className="flex items-start gap-3 border border-warning bg-warning/10 p-3">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={editor.mandatedChange}
                  onChange={(e) =>
                    setEditor({ ...editor, mandatedChange: e.target.checked })
                  }
                />
                <span className="grid gap-1">
                  <span className="font-mono text-xs font-medium uppercase tracking-[0.04em]">
                    Actualizare impusă de lege
                  </span>
                  <span className="text-xs leading-relaxed">
                    Se aplică automat în TOATE cabinetele care au preluat acest
                    șablon, fără să fie întrebate, și se consemnează în jurnalul
                    lor de modificări. Bifați doar pentru modificări obligatorii
                    legal.
                  </span>
                </span>
              </label>

              <NMDialogFooter>
                <NMButton variant="ghost" type="button" onClick={() => setEditor(null)}>
                  Renunță
                </NMButton>
                <NMButton type="submit" disabled={busy}>
                  {busy ? "Se salvează…" : "Salvează"}
                </NMButton>
              </NMDialogFooter>
            </form>
          )}
        </NMDialogContent>
      </NMDialog>
    </div>
  );
}
