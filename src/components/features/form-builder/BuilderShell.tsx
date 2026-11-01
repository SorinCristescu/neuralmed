"use client";

import dynamic from "next/dynamic";

import * as React from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { arrayMove } from "@dnd-kit/sortable";
import { Plus, X } from "lucide-react";

import { Canvas } from "@/components/features/form-builder/Canvas";
import { Palette } from "@/components/features/form-builder/Palette";
import { PropertyPanel } from "@/components/features/form-builder/PropertyPanel";
import { PublishDialog } from "@/components/features/form-builder/PublishDialog";
import { newField, PALETTE } from "@/features/forms/builder";
import { DOCUMENT_CATALOGUE } from "@/features/documents/catalogue";
import type { FormKind } from "@/features/forms/guard";
import type {
  FormField,
  FormSchema,
  FormSchemaIssue,
} from "@/features/forms/schema";
import { publish, saveDraft } from "@/features/forms/server/actions";
import {
  NMTabs,
  NMTabsContent,
  NMTabsList,
  NMTabsTrigger,
} from "@/components/nm/tabs";
import { NMButton } from "@/components/nm/button";
import { Hint } from "@/components/ui/hint";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

// The preview renders the form (FormRenderer + its zod value schema): loaded
// when the Previzualizare tab is opened, not with the builder (TASK-080).
const PreviewPane = dynamic(
  () => import("@/components/features/form-builder/PreviewPane").then((m) => m.PreviewPane),
  { ssr: false },
);

// Builder shell (TASK-018/019): palette → canvas dnd with debounced
// autosave; selecting a row opens its property editor; the right rail
// carries Proprietăți / Previzualizare; publish validates the draft and
// maps contract errors back onto the offending fields.

type SaveState = "idle" | "dirty" | "saving" | "saved" | "error";

/**
 * Where the builder saves and publishes. Defaults to the practice's own
 * template (saveDraft / publish); the platform library passes its own pair so
 * the same builder edits the templates every practice copies.
 */
export type BuilderPersistence = {
  save: (schema: FormSchema) => Promise<{ ok: true } | { ok: false; message: string }>;
  publish: () => Promise<
    | { ok: true; version: number }
    | { ok: false; message: string; issues?: FormSchemaIssue[] }
  >;
};

function practicePersistence(templateId: string): BuilderPersistence {
  return {
    save: async (schema) => {
      const r = await saveDraft({ templateId, schema });
      return r.ok ? { ok: true } : { ok: false, message: r.error.message };
    },
    publish: async () => {
      const r = await publish({ templateId });
      return r.ok
        ? { ok: true, version: r.data.version }
        : { ok: false, message: r.error.message, issues: r.error.issues };
    },
  };
}

const SAVE_LABEL: Record<SaveState, string> = {
  idle: "",
  dirty: "Modificări nesalvate…",
  saving: "Se salvează…",
  saved: "✓ Salvat",
  error: "Eroare la salvare — reîncercăm",
};

export function BuilderShell({
  templateId,
  templateName,
  currentVersion,
  frozenKeys,
  initialSchema,
  draftError = null,
  aiDraftPending = false,
  kind,
  persistence: persistenceProp,
  publishExtras,
}: {
  templateId: string;
  templateName: string;
  currentVersion: number;
  frozenKeys: string[];
  initialSchema: FormSchema;
  draftError?: string | null;
  aiDraftPending?: boolean;
  /** The template's kind; a medical document also picks which document it is. */
  kind?: FormKind;
  persistence?: BuilderPersistence;
  /** Extra inputs inside the publish dialog (the platform's change note). */
  publishExtras?: React.ReactNode;
}) {
  const persistence = React.useMemo(
    () => persistenceProp ?? practicePersistence(templateId),
    [persistenceProp, templateId],
  );
  const [documentKind, setDocumentKind] = React.useState(initialSchema.documentKind);
  const [fields, setFields] = React.useState<FormField[]>(initialSchema.fields);
  const [version, setVersion] = React.useState(currentVersion);
  const [paletteOpen, setPaletteOpen] = React.useState(false);
  // The nonce keys the PropertyPanel per *selection*, not per field key —
  // editing the key must not remount the panel mid-typing.
  const [selection, setSelection] = React.useState<{
    key: string | null;
    nonce: number;
  }>({ key: null, nonce: 0 });
  const selectedKey = selection.key;
  const selectField = React.useCallback((key: string | null) => {
    setSelection((s) => ({ key, nonce: s.nonce + 1 }));
  }, []);
  const [activeDrag, setActiveDrag] = React.useState<string | null>(null);
  const [saveState, setSaveState] = React.useState<SaveState>("idle");
  const [publishing, setPublishing] = React.useState(false);
  const [fieldIssues, setFieldIssues] = React.useState<Record<string, string[]>>({});
  const [formIssues, setFormIssues] = React.useState<string[]>([]);

  const frozen = React.useMemo(() => new Set(frozenKeys), [frozenKeys]);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );

  // Every top-level property is carried through, not just title + fields —
  // rebuilding from those two silently dropped documentKind on first edit.
  const schema: FormSchema = React.useMemo(
    () => ({
      title: initialSchema.title,
      locale: "ro",
      ...(documentKind ? { documentKind } : {}),
      fields,
    }),
    [initialSchema.title, documentKind, fields],
  );

  // One save path for both the debounced autosave and the pre-publish flush.
  const saveNow = React.useCallback(async () => {
    setSaveState("saving");
    try {
      const result = await persistence.save(schema);
      if (result.ok) {
        setSaveState("saved");
        return true;
      }
      setSaveState("error");
      notify.error(result.message);
      return false;
    } catch {
      setSaveState("error");
      notify.error("Salvarea automată a eșuat — verificați conexiunea.");
      return false;
    }
  }, [persistence, schema]);

  const mounted = React.useRef(false);
  React.useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    setSaveState("dirty");
    const timer = setTimeout(() => void saveNow(), 800);
    return () => clearTimeout(timer);
  }, [saveNow]);

  function handleDragStart(event: DragStartEvent) {
    setActiveDrag(String(event.active.id));
  }

  function handleDragEnd(event: DragEndEvent) {
    setActiveDrag(null);
    const { active, over } = event;
    if (!over) return;

    if (active.data.current?.source === "palette") {
      const item = PALETTE.find((p) => p.id === active.data.current?.paletteId);
      if (!item) return;
      const field = newField(item, new Set(fields.map((f) => f.key)));
      setFields((current) => {
        const overIndex = current.findIndex((f) => f.key === over.id);
        if (overIndex === -1) return [...current, field];
        return [...current.slice(0, overIndex), field, ...current.slice(overIndex)];
      });
      selectField(field.key);
      return;
    }

    if (active.id !== over.id) {
      setFields((current) => {
        const from = current.findIndex((f) => f.key === active.id);
        const to = current.findIndex((f) => f.key === over.id);
        if (from === -1 || to === -1) return current;
        return arrayMove(current, from, to);
      });
    }
  }

  function handleDelete(key: string) {
    setFields((current) => current.filter((f) => f.key !== key));
    setSelection((s) => (s.key === key ? { key: null, nonce: s.nonce + 1 } : s));
  }

  function handleFieldChange(next: FormField) {
    setFields((current) =>
      current.map((f) => (f.key === selectedKey ? next : f)),
    );
    // Track a key rename without bumping the nonce — no panel remount.
    setSelection((s) => ({ ...s, key: next.key }));
  }

  // Publish: flush the draft, run the server-side contract validation, and
  // map "fields.N.prop" issues back to the field at N.
  async function handlePublish(): Promise<boolean> {
    setPublishing(true);
    setFieldIssues({});
    setFormIssues([]);
    try {
      if (!(await saveNow())) return false;
      const result = await persistence.publish();
      if (result.ok) {
        setVersion(result.version);
        notify.success(`Versiunea ${result.version} a fost publicată.`);
        return true;
      }

      const perField: Record<string, string[]> = {};
      const general: string[] = [];
      for (const issue of result.issues ?? []) {
        const match = /^fields\.(\d+)(?:\.|$)/.exec(issue.path);
        const key = match ? fields[Number(match[1])]?.key : undefined;
        if (key) (perField[key] ??= []).push(issue.message);
        else general.push(issue.message);
      }
      setFieldIssues(perField);
      setFormIssues(general.length ? general : [result.message]);
      notify.error(result.message);
      return false;
    } finally {
      setPublishing(false);
    }
  }

  const selectedField = fields.find((f) => f.key === selectedKey) ?? null;
  const draggedPaletteItem = activeDrag?.startsWith("palette:")
    ? PALETTE.find((p) => `palette:${p.id}` === activeDrag)
    : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <header className="flex flex-wrap items-baseline justify-between gap-4">
        <div className="flex items-baseline gap-3">
          <h1 className="font-sans text-2xl font-bold tracking-tight">
            {templateName}
          </h1>
          <span className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">
            {version > 0 ? `v${version} publicată` : "nepublicat"}
          </span>
        </div>
        <div className="flex items-center gap-4">
          <p
            aria-live="polite"
            className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground"
          >
            {SAVE_LABEL[saveState]}
          </p>
          <NMButton
            type="button"
            variant="ghost"
            size="sm"
            aria-expanded={paletteOpen}
            onClick={() => setPaletteOpen((open) => !open)}
            hint={
              paletteOpen
                ? "Închideți paleta de câmpuri"
                : "Deschideți paleta; trageți câmpurile pe formular"
            }
            hintSide="bottom"
          >
            <Plus aria-hidden /> Adaugă secțiune
          </NMButton>
          <PublishDialog
            nextVersion={version + 1}
            pending={publishing}
            onConfirm={handlePublish}
          >
            {publishExtras}
          </PublishDialog>
        </div>
      </header>

      {kind === "medical_document" && (
        <label className="flex flex-wrap items-center gap-3 border border-border-muted bg-surface-card p-3 font-mono text-xs uppercase tracking-[0.04em]">
          <span className="text-muted-foreground">Documentul produs</span>
          <select
            value={documentKind ?? ""}
            onChange={(e) =>
              setDocumentKind(
                (e.target.value || undefined) as FormSchema["documentKind"],
              )
            }
            className="border border-border bg-card px-2 py-1 text-foreground"
          >
            <option value="">— alegeți —</option>
            {DOCUMENT_CATALOGUE.map((d) => (
              <option key={d.kind} value={d.kind}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
      )}

      {aiDraftPending && (
        <p className="border border-border-muted bg-primary-soft p-3 font-mono text-xs uppercase tracking-[0.04em] text-foreground">
          Schița AI se pregătește din documentul încărcat (~1 minut; un PDF
          scanat poate dura câteva minute) — reîncărcați pagina pentru a o
          vedea. Puteți începe și manual: orice
          salvare are prioritate.
        </p>
      )}

      {draftError && (
        <p
          role="alert"
          className="border border-destructive bg-danger-soft p-3 font-mono text-xs uppercase tracking-[0.04em] text-foreground"
        >
          Schița AI a eșuat: {draftError} Continuați manual construind câmpurile
          din paletă sau creați un formular nou dintr-un șablon.
        </p>
      )}

      {formIssues.length > 0 && (
        <ul className="grid gap-1 border border-destructive bg-danger-soft p-3">
          {formIssues.map((message) => (
            <li
              key={message}
              className="font-mono text-xs uppercase tracking-[0.04em] text-foreground"
            >
              {message}
            </li>
          ))}
        </ul>
      )}

      <DndContext
        // Stable id: dnd-kit otherwise numbers its a11y elements
        // (DndDescribedBy-N) from a global counter, which drifts between the
        // server render and hydration → hydration mismatch.
        id="form-builder-dnd"
        sensors={sensors}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onDragCancel={() => setActiveDrag(null)}
      >
        {/* Two viewport-locked columns — Secțiuni formular | Proprietăți/
            Previzualizare — each with a fixed header and its own vertical
            scroll; the Câmpuri palette is a collapsible drawer on the right. */}
        <div className="flex min-h-0 flex-1 items-stretch gap-12">
          {/* Hard 50/50 split: identical basis + grow/shrink on both columns
              (the drawer, when open, takes its width from both equally). */}
          <section className="flex min-w-0 flex-1 basis-1/2 flex-col">
            <div className="flex h-11 shrink-0 items-center border-b border-border-muted">
              <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-foreground">
                Secțiuni formular
              </h2>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto pt-4 pr-2">
              <Canvas
                fields={fields}
                selectedKey={selectedKey}
                issues={fieldIssues}
                onSelect={selectField}
                onDelete={handleDelete}
              />
            </div>
          </section>

          <aside className="flex min-w-0 flex-1 basis-1/2 flex-col">
            <NMTabs
              defaultValue="proprietati"
              className="flex min-h-0 flex-1 flex-col"
            >
              <div className="flex h-11 shrink-0 items-center border-b border-border-muted">
                <NMTabsList className="border-b-0">
                  <NMTabsTrigger value="proprietati" hint="Setările câmpului ales pe formular">
                    Proprietăți
                  </NMTabsTrigger>
                  <NMTabsTrigger
                    value="previzualizare"
                    hint="Formularul așa cum îl vede cine îl completează"
                  >
                    Previzualizare
                  </NMTabsTrigger>
                </NMTabsList>
              </div>
              <NMTabsContent
                value="proprietati"
                className="min-h-0 flex-1 overflow-y-auto pt-4 pr-2"
              >
                {selectedField ? (
                  <PropertyPanel
                    key={selection.nonce}
                    field={selectedField}
                    otherKeys={
                      new Set(
                        fields
                          .filter((f) => f.key !== selectedField.key)
                          .map((f) => f.key),
                      )
                    }
                    keyFrozen={frozen.has(selectedField.key)}
                    issues={fieldIssues[selectedField.key] ?? []}
                    onChange={handleFieldChange}
                  />
                ) : (
                  <p className="font-mono text-xs uppercase tracking-[0.04em] text-faint">
                    Selectați un câmp din listă pentru a-l edita.
                  </p>
                )}
              </NMTabsContent>
              <NMTabsContent
                value="previzualizare"
                className="min-h-0 flex-1 overflow-y-auto pt-4 pr-2"
              >
                <PreviewPane schema={schema} />
              </NMTabsContent>
            </NMTabs>
          </aside>

          {/* Câmpuri drawer: slides in from the right; stays open for
              drag-and-drop onto Secțiuni formular; X collapses it away. */}
          <aside
            aria-label="Paletă de câmpuri"
            aria-hidden={!paletteOpen}
            className={cn(
              "flex shrink-0 flex-col overflow-hidden transition-[width,opacity] duration-200 ease-out",
              paletteOpen ? "w-60 opacity-100" : "w-0 opacity-0",
            )}
          >
            <div className="flex h-11 shrink-0 items-center justify-between border-b border-border-muted">
              <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-foreground">
                Câmpuri
              </h2>
              <Hint text="Închideți paleta de câmpuri" side="left">
                <button
                  type="button"
                  aria-label="Închide paleta de câmpuri"
                  onClick={() => setPaletteOpen(false)}
                  className="text-muted-foreground outline-none transition-colors duration-150 ease-out hover:text-foreground focus-visible:text-foreground"
                  tabIndex={paletteOpen ? 0 : -1}
                >
                  <X className="size-4" />
                </button>
              </Hint>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto pt-4 pr-1">
              <Palette />
            </div>
          </aside>
        </div>
        <DragOverlay>
          {draggedPaletteItem && (
            <div className="border border-primary bg-card p-3 font-mono text-xs font-medium uppercase tracking-[0.04em] shadow-lg">
              {draggedPaletteItem.label}
            </div>
          )}
        </DragOverlay>
      </DndContext>
    </div>
  );
}
