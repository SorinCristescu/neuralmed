"use client";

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

import { Canvas } from "@/components/features/form-builder/Canvas";
import { Palette } from "@/components/features/form-builder/Palette";
import { PreviewPane } from "@/components/features/form-builder/PreviewPane";
import { PropertyPanel } from "@/components/features/form-builder/PropertyPanel";
import { PublishDialog } from "@/components/features/form-builder/PublishDialog";
import { newField, PALETTE } from "@/features/forms/builder";
import type { FormField, FormSchema } from "@/features/forms/schema";
import { publish, saveDraft } from "@/features/forms/server/actions";
import {
  NMTabs,
  NMTabsContent,
  NMTabsList,
  NMTabsTrigger,
} from "@/components/nm/tabs";
import { notify } from "@/lib/toast";

// Builder shell (TASK-018/019): palette → canvas dnd with debounced
// autosave; selecting a row opens its property editor; the right rail
// carries Proprietăți / Previzualizare; publish validates the draft and
// maps contract errors back onto the offending fields.

type SaveState = "idle" | "dirty" | "saving" | "saved" | "error";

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
}: {
  templateId: string;
  templateName: string;
  currentVersion: number;
  frozenKeys: string[];
  initialSchema: FormSchema;
  draftError?: string | null;
  aiDraftPending?: boolean;
}) {
  const [fields, setFields] = React.useState<FormField[]>(initialSchema.fields);
  const [version, setVersion] = React.useState(currentVersion);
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

  const schema: FormSchema = React.useMemo(
    () => ({ title: initialSchema.title, locale: "ro", fields }),
    [initialSchema.title, fields],
  );

  // One save path for both the debounced autosave and the pre-publish flush.
  const saveNow = React.useCallback(async () => {
    setSaveState("saving");
    try {
      const result = await saveDraft({ templateId, schema });
      if (result.ok) {
        setSaveState("saved");
        return true;
      }
      setSaveState("error");
      notify.error(result.error.message);
      return false;
    } catch {
      setSaveState("error");
      notify.error("Salvarea automată a eșuat — verificați conexiunea.");
      return false;
    }
  }, [templateId, schema]);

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
      const result = await publish({ templateId });
      if (result.ok) {
        setVersion(result.data.version);
        notify.success(`Versiunea ${result.data.version} a fost publicată.`);
        return true;
      }

      const perField: Record<string, string[]> = {};
      const general: string[] = [];
      for (const issue of result.error.issues ?? []) {
        const match = /^fields\.(\d+)(?:\.|$)/.exec(issue.path);
        const key = match ? fields[Number(match[1])]?.key : undefined;
        if (key) (perField[key] ??= []).push(issue.message);
        else general.push(issue.message);
      }
      setFieldIssues(perField);
      setFormIssues(general.length ? general : [result.error.message]);
      notify.error(result.error.message);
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
    <div className="grid gap-4">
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
          <PublishDialog
            nextVersion={version + 1}
            pending={publishing}
            onConfirm={handlePublish}
          />
        </div>
      </header>

      {aiDraftPending && (
        <p className="border border-border-muted bg-primary-soft p-3 font-mono text-xs uppercase tracking-[0.04em] text-foreground">
          Schița AI se pregătește din documentul încărcat (~1 minut) —
          reîncărcați pagina pentru a o vedea. Puteți începe și manual: orice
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
        {/* Fits the window at every width — never horizontal page scroll:
            wide → palette | canvas | rail; narrow → the rail drops below. */}
        <div className="flex flex-col items-stretch gap-6 xl:flex-row xl:items-start">
          <div className="flex min-w-0 flex-1 items-start gap-4 lg:gap-6">
            <Palette />
            <Canvas
              fields={fields}
              selectedKey={selectedKey}
              issues={fieldIssues}
              onSelect={selectField}
              onDelete={handleDelete}
            />
          </div>
          <aside className="w-full min-w-0 shrink-0 xl:w-96">
            <NMTabs defaultValue="proprietati">
              <NMTabsList>
                <NMTabsTrigger value="proprietati">Proprietăți</NMTabsTrigger>
                <NMTabsTrigger value="previzualizare">
                  Previzualizare
                </NMTabsTrigger>
              </NMTabsList>
              <NMTabsContent value="proprietati" className="pt-4">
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
                    Selectați un câmp din canvas pentru a-l edita.
                  </p>
                )}
              </NMTabsContent>
              <NMTabsContent value="previzualizare" className="pt-4">
                <PreviewPane schema={schema} />
              </NMTabsContent>
            </NMTabs>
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
