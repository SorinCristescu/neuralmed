"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import type { FormField, FormSchema } from "@/features/forms/schema";
import { isCodedField } from "@/features/scribe/coded-fields";
import { manualNote } from "@/features/scribe/server/actions";
import type { Icd10Selection, MedicationLine } from "@/lib/ai/extraction/extract";
import { FormRenderer } from "@/components/features/form-renderer/FormRenderer";
import { Icd10Picker } from "@/components/features/scribe/Icd10Picker";
import { ManualMedicationLines } from "@/components/features/scribe/ManualMedicationLines";
import { NMField } from "@/components/nm/input";
import {
  indexedDbDraftStore,
  syncPendingManualNote,
  type DraftStore,
  type SyncResult,
} from "@/lib/capture/offlineDrafts";
import { notify } from "@/lib/toast";

// Manual note fallback (TASK-044, FR-015). Renders the practice's own schema
// via the shared FormRenderer. Every submit is persisted to IndexedDB FIRST,
// then replayed to the server; a replay that succeeds writes an immutable
// note, a transient (offline) failure keeps the record to retry, and a
// permanent rejection (the visit already has a note) is surfaced and cleared.
// So a manual note filled in airplane mode survives a reload and is never
// silently lost — nor retried forever behind a false "will sync" banner.
//
// ICD-10 and medication fields render the nomenclature pickers instead of a
// text box; their values live beside the form state and travel in the same
// `fields` object, so the offline draft and the server API stay unchanged.

type SubmitState = "idle" | "saving" | "saved" | "offline";

export function ManualNote({
  visitId,
  schema,
  store = indexedDbDraftStore,
}: {
  visitId: string;
  schema: FormSchema;
  store?: DraftStore;
}) {
  const router = useRouter();
  const [state, setState] = React.useState<SubmitState>("idle");
  // null = still loading any offline draft; then the (possibly empty) values.
  const [initial, setInitial] = React.useState<Record<string, unknown> | null>(
    null,
  );
  // Serializes replays: mount, the 'online' event, and a submit must not all
  // fire manualNote() for the same visit at once (the losers would see a
  // spurious CONFLICT for a note that actually saved).
  const inflight = React.useRef<Promise<SyncResult | null> | null>(null);
  // Picker values per coded field key: Icd10Selection[] or MedicationLine[].
  const [coded, setCoded] = React.useState<Record<string, unknown[]>>({});
  const codedFields = React.useMemo(
    () => schema.fields.filter(isCodedField),
    [schema],
  );
  // The form validates only the plain fields — a coded field's requiredness is
  // checked against the picker value on submit (and again on the server).
  const formSchema = React.useMemo<FormSchema>(
    () => ({
      ...schema,
      fields: schema.fields.map((f) =>
        isCodedField(f) ? { ...f, required: false } : f,
      ),
    }),
    [schema],
  );

  const send = React.useCallback(
    async (fields: Record<string, unknown>): Promise<SyncResult> => {
      try {
        const result = await manualNote({ visitId, fields });
        return result.ok
          ? { ok: true }
          : { ok: false, permanent: true, message: result.error.message };
      } catch {
        // Network/offline — transient, keep the record and retry later.
        return { ok: false, permanent: false, message: "offline" };
      }
    },
    [visitId],
  );

  // Apply a replay outcome. `fromSubmit` distinguishes a user-initiated save
  // (a record was just queued, so null means the global sweep grabbed it →
  // pending) from a background attempt (null means nothing was queued → leave
  // the state alone).
  const handleOutcome = React.useCallback(
    (result: SyncResult | null, fromSubmit: boolean) => {
      if (!result) {
        if (fromSubmit) setState("offline");
        return;
      }
      if (result.ok) {
        setState("saved");
        notify.success("Nota a fost salvată.");
        router.refresh();
      } else if (result.permanent) {
        // Will never be accepted (e.g. the visit already has a note): the
        // record is already cleared — tell the physician, don't retry.
        setState("idle");
        notify.error(`Nota nu a putut fi salvată: ${result.message}`);
        router.refresh();
      } else {
        // Transient (offline / network) — keep the banner and the record.
        setState("offline");
        if (fromSubmit) {
          notify.warning(
            "Sunteți offline — nota este salvată și se va sincroniza automat.",
          );
        }
      }
    },
    [router],
  );

  // De-duplicates concurrent replays WITHIN this component; the module-level
  // guard in syncPendingManualNote de-duplicates ACROSS components.
  const runSync = React.useCallback((): Promise<SyncResult | null> => {
    if (inflight.current) return inflight.current;
    const p = syncPendingManualNote(visitId, send, store).finally(() => {
      inflight.current = null;
    });
    inflight.current = p;
    return p;
  }, [visitId, send, store]);

  // On mount: restore any pending offline draft, then try to sync it.
  React.useEffect(() => {
    let cancelled = false;
    void store
      .get(visitId)
      .then((pending) => {
        if (cancelled) return;
        const restored = pending?.fields ?? {};
        setCoded(
          Object.fromEntries(
            codedFields
              .filter((f) => Array.isArray(restored[f.key]))
              .map((f) => [f.key, restored[f.key] as unknown[]]),
          ),
        );
        // Coded values live in `coded`; the form only seeds the plain fields.
        setInitial(
          Object.fromEntries(
            Object.entries(restored).filter(
              ([key]) => !codedFields.some((f) => f.key === key),
            ),
          ),
        );
        if (pending) {
          setState("offline");
          if (navigator.onLine) {
            void runSync().then((r) => !cancelled && handleOutcome(r, false));
          }
        }
      })
      .catch(() => {
        if (!cancelled) setInitial({});
      });
    return () => {
      cancelled = true;
    };
  }, [visitId, store, runSync, handleOutcome, codedFields]);

  // Sync the queued draft when connectivity returns.
  React.useEffect(() => {
    const onOnline = () => void runSync().then((r) => handleOutcome(r, false));
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [runSync, handleOutcome]);

  const onSubmit = async (formValues: Record<string, unknown>) => {
    const missing = codedFields.find(
      (f) => f.required && (coded[f.key]?.length ?? 0) === 0,
    );
    if (missing) {
      notify.error(`Câmpul „${missing.label}” este obligatoriu.`);
      return;
    }
    const plain = Object.fromEntries(
      Object.entries(formValues).filter(
        ([key]) => !codedFields.some((f) => f.key === key),
      ),
    );
    const values: Record<string, unknown> = { ...plain, ...coded };
    setState("saving");
    // Persist FIRST (durable), so nothing is lost if the request or the tab
    // dies before the server responds.
    await store.put({ visitId, fields: values, savedAt: Date.now() });

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setState("offline");
      notify.warning(
        "Sunteți offline — nota este salvată și se va sincroniza automat.",
      );
      return;
    }
    handleOutcome(await runSync(), true);
  };

  const renderCoded = (field: FormField) => {
    const original = schema.fields.find((f) => f.key === field.key) ?? field;
    const label = original.required ? `${original.label} *` : original.label;
    const id = `manual-${visitId}-${field.key}`;
    const disabled = state === "saving";
    return (
      <NMField label={label} htmlFor={id}>
        {field.safetyType === "icd10" ? (
          <Icd10Picker
            id={id}
            value={(coded[field.key] as Icd10Selection[] | undefined) ?? []}
            onChange={(next) => setCoded((prev) => ({ ...prev, [field.key]: next }))}
            readOnly={disabled}
          />
        ) : (
          <ManualMedicationLines
            value={(coded[field.key] as MedicationLine[] | undefined) ?? []}
            onChange={(next) => setCoded((prev) => ({ ...prev, [field.key]: next }))}
            disabled={disabled}
          />
        )}
      </NMField>
    );
  };

  if (initial === null) {
    return (
      <p className="font-mono text-xs uppercase tracking-[0.04em] text-faint">
        Se încarcă formularul…
      </p>
    );
  }

  if (state === "saved") {
    return (
      <div className="border border-success/40 bg-success/10 p-4 text-sm text-foreground">
        Nota a fost salvată în fișa pacientului.
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      {state === "offline" && (
        <div className="border border-warning bg-warning/10 p-3 text-sm text-foreground">
          Nota este salvată pe acest dispozitiv și se va sincroniza automat
          când reveniți online.
        </div>
      )}
      {/* Physician-authenticated: safety types resolve under the cabinet
          policy (safety-types.ts), not the stricter patient one. */}
      <FormRenderer
        surface="cabinet"
        schema={formSchema}
        initialValues={initial}
        renderField={(field) =>
          isCodedField(field) ? renderCoded(field) : undefined
        }
        onSubmit={onSubmit}
        submitLabel={state === "saving" ? "Se salvează…" : "Salvează nota"}
        submitHint="Nota se salvează în fișă; fără internet, rămâne pe dispozitiv și se sincronizează"
        disabled={state === "saving"}
        idPrefix={`manual-${visitId}`}
      />
    </div>
  );
}
