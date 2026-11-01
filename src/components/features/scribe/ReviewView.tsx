"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import type { FormField, FormSchema } from "@/features/forms/schema";
import { confirmNote, reviewField } from "@/features/scribe/server/actions";
import { checkFieldAction, evaluateReviewGate } from "@/features/scribe/review-gate";
import type { ReviewFieldEntry } from "@/features/scribe/server/review";
import { FieldReview } from "@/components/features/scribe/FieldReview";
import { FollowupDialog } from "@/components/features/scribe/FollowupDialog";
import { TranscriptPane } from "@/components/features/scribe/TranscriptPane";
import { NMButton } from "@/components/nm/button";
import { notify } from "@/lib/toast";

// Review surface (TASK-040, PRD § UI/UX Visit — Capture & Review, review
// mode): left = fields in schema order, right = redacted transcript with
// highlight sync to the focused field's evidence. Keyboard-first:
//   Tab/↓ next · Shift+Tab/↑ previous · Enter confirm · E edit · R reject
// Every action persists immediately (optimistic, rolled back on failure) —
// closing the browser mid-review loses nothing (PRD edge).
//
// "Confirmă nota" (TASK-042) enables once every required field is resolved and
// no medication line is pending, then writes the immutable note; the server
// re-checks the same gate. A confirmed visit renders read-only (readOnly).

export function ReviewView({
  visitId,
  schema,
  initialFields,
  redactedText,
  readOnly,
}: {
  visitId: string;
  schema: FormSchema;
  initialFields: Record<string, ReviewFieldEntry>;
  redactedText: string;
  readOnly: boolean;
}) {
  const router = useRouter();
  const [fields, setFields] = React.useState(initialFields);
  const [focusIndex, setFocusIndex] = React.useState(0);
  const [editingKey, setEditingKey] = React.useState<string | null>(null);
  const [confirming, setConfirming] = React.useState(false);
  // After a successful confirm, offer to schedule a follow-up (TASK-060,
  // answered in the portal since #93) before dropping into the read-only view.
  const [followupOpen, setFollowupOpen] = React.useState(false);

  const reviewable = React.useMemo(
    () => schema.fields.filter((f) => f.type !== "section"),
    [schema],
  );
  // key → roving-focus index, so the render map below is O(n), not O(n²).
  const indexByKey = React.useMemo(() => {
    const m = new Map<string, number>();
    reviewable.forEach((f, i) => m.set(f.key, i));
    return m;
  }, [reviewable]);
  const rowRefs = React.useRef<(HTMLDivElement | null)[]>([]);

  // Roving focus: the focused row is the only tab stop.
  React.useEffect(() => {
    if (!editingKey) rowRefs.current[focusIndex]?.focus();
  }, [focusIndex, editingKey]);

  const focusedField: FormField | undefined = reviewable[focusIndex];
  const focusedEntry = focusedField ? fields[focusedField.key] : undefined;

  const persist = React.useCallback(
    (
      field: FormField,
      action:
        | { kind: "confirm" }
        | { kind: "reject" }
        | { kind: "edit"; value: unknown },
    ) => {
      const previous = fields[field.key];
      if (!previous) return;

      // Optimistic apply; the server response (or a rollback) reconciles.
      const optimistic: ReviewFieldEntry =
        action.kind === "edit"
          ? {
              ...previous,
              value: action.value as ReviewFieldEntry["value"],
              aiValue:
                previous.aiValue === undefined
                  ? previous.value
                  : previous.aiValue,
              status: "edited",
            }
          : {
              ...previous,
              status: action.kind === "confirm" ? "confirmed" : "rejected",
            };
      setFields((prev) => ({ ...prev, [field.key]: optimistic }));

      void reviewField({ visitId, fieldKey: field.key, action })
        .then((result) => {
          if (!result.ok) {
            setFields((prev) => ({ ...prev, [field.key]: previous }));
            notify.error(result.error.message);
            return;
          }
          setFields((prev) => ({ ...prev, [field.key]: result.data.entry }));
        })
        .catch(() => {
          setFields((prev) => ({ ...prev, [field.key]: previous }));
          notify.error(
            "Acțiunea nu a fost salvată — verificați conexiunea și reîncercați.",
          );
        });
    },
    [fields, visitId],
  );

  const advance = React.useCallback(() => {
    setFocusIndex((i) => Math.min(i + 1, reviewable.length - 1));
  }, [reviewable.length]);

  // FR-012/FR-013 come from the ONE shared predicate (audit R-2). The server
  // calls the same function and still refuses regardless of what happens here;
  // this exists to skip a pointless round-trip and to show the physician the
  // same sentence whichever button they pressed — the three former copies had
  // already drifted into two different wordings.
  const guardedAction = (field: FormField, action: "confirm" | "reject") => {
    if (readOnly) return;
    const guard = checkFieldAction(field, fields[field.key]?.value, action);
    if (guard.blocked) {
      notify.warning(guard.message);
      return;
    }
    persist(field, { kind: action });
    advance();
  };

  const confirmField = (field: FormField) => guardedAction(field, "confirm");
  const rejectField = (field: FormField) => guardedAction(field, "reject");

  const startEdit = (field: FormField) => {
    if (readOnly) return;
    // Safety-typed fields edit through their dedicated components, already
    // visible while the row is focused — the predicate says which those are.
    if (checkFieldAction(field, fields[field.key]?.value, "edit").blocked) return;
    setEditingKey(field.key);
  };

  const onListKeyDown = (e: React.KeyboardEvent) => {
    if (editingKey) return; // the editor owns the keyboard while open
    const field = focusedField;
    if (!field) return;
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        advance();
        break;
      case "ArrowUp":
        e.preventDefault();
        setFocusIndex((i) => Math.max(i - 1, 0));
        break;
      case "Tab":
        e.preventDefault();
        if (e.shiftKey) setFocusIndex((i) => Math.max(i - 1, 0));
        else advance();
        break;
      case "Enter":
        e.preventDefault();
        confirmField(field);
        break;
      case "e":
      case "E":
        e.preventDefault();
        startEdit(field);
        break;
      case "r":
      case "R":
        e.preventDefault();
        rejectField(field);
        break;
    }
  };

  // The confirmNote gate, from the ONE shared pure function the server also
  // uses (confirm.ts) — so the button and the server never disagree.
  const gate = evaluateReviewGate(schema, fields);
  const requiredUnresolved = gate.requiredUnresolved;
  const pendingMedicationLines = gate.pendingMedicationLines;
  const resolved = reviewable.filter((f) => {
    const e = fields[f.key];
    return e && e.status !== "pending";
  }).length;
  const canConfirm = !readOnly && !confirming && gate.ok;

  // Confirm the note → immutable tier2.notes (TASK-042). The server re-checks
  // every gate; on success the visit flips to 'confirmed' and a refresh brings
  // back the read-only view.
  const submitNote = () => {
    if (readOnly || confirming) return;
    setConfirming(true);
    void confirmNote({ visitId })
      .then((result) => {
        if (!result.ok) {
          notify.error(result.error.message);
          setConfirming(false);
          return;
        }
        notify.success("Nota a fost confirmată și semnată.");
        // Keep `confirming` true (button stays disabled) while the
        // follow-up dialog is up; closing/scheduling refreshes to read-only.
        setFollowupOpen(true);
      })
      .catch(() => {
        notify.error("Nota nu a fost confirmată — reîncercați.");
        setConfirming(false);
      });
  };

  return (
    <div className="grid gap-4">
      <FollowupDialog
        visitId={visitId}
        open={followupOpen}
        onDone={() => {
          setFollowupOpen(false);
          router.refresh();
        }}
      />
      {/* data-doc: the review bar, cropped by the Documentație capture
          (scripts/docs/ecrane/consultatia.ts). Same gap as the parent grid. */}
      <div className="grid gap-4" data-doc="bara-revizuire">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">
            {resolved}/{reviewable.length} câmpuri revizuite
            <span className="ml-3 text-faint">
              Tab/↓ următorul · Enter confirmă · E editează · R respinge
            </span>
          </p>
          {!readOnly && (
            <NMButton
              size="sm"
              disabled={!canConfirm}
              onClick={submitNote}
              hint="Semnează și blochează nota; după confirmare nu se mai poate modifica"
              disabledHint={
                confirming
                  ? "Se confirmă…"
                  : "Rezolvați câmpurile obligatorii și medicamentele înainte de confirmare"
              }
            >
              {confirming ? "Se confirmă…" : "Confirmă nota"}
            </NMButton>
          )}
        </div>

        {(requiredUnresolved.length > 0 || pendingMedicationLines > 0) &&
          !readOnly && (
            <p className="border border-border-muted bg-surface-card p-3 font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">
              {requiredUnresolved.length > 0 && (
                <>
                  {requiredUnresolved.length}{" "}
                  {requiredUnresolved.length === 1
                    ? "câmp obligatoriu nerezolvat"
                    : "câmpuri obligatorii nerezolvate"}
                </>
              )}
              {requiredUnresolved.length > 0 && pendingMedicationLines > 0 && " · "}
              {pendingMedicationLines > 0 && (
                <>
                  {pendingMedicationLines}{" "}
                  {pendingMedicationLines === 1
                    ? "medicament neconfirmat"
                    : "medicamente neconfirmate"}
                </>
              )}{" "}
              — nota se poate confirma doar după rezolvarea lor.
            </p>
          )}
      </div>

      <div className="grid gap-4 lg:h-[calc(100vh-16rem)] lg:grid-cols-2">
        <div
          className="min-h-0 overflow-y-auto border border-border-muted"
          onKeyDown={onListKeyDown}
          role="list"
          aria-label="Câmpurile notei clinice"
        >
          <div className="grid gap-px bg-border-muted">
            {schema.fields.map((field) => {
              if (field.type === "section") {
                return (
                  <div
                    key={field.key}
                    className="bg-surface-card px-4 py-2 font-mono text-[11px] font-medium uppercase tracking-[0.04em] text-faint"
                  >
                    {field.label}
                  </div>
                );
              }
              const index = indexByKey.get(field.key) ?? -1;
              const entry = fields[field.key];
              if (!entry) return null;
              return (
                <FieldReview
                  key={field.key}
                  ref={(el) => {
                    rowRefs.current[index] = el;
                  }}
                  visitId={visitId}
                  field={field}
                  entry={entry}
                  focused={index === focusIndex}
                  editing={editingKey === field.key}
                  readOnly={readOnly}
                  onFocus={() => setFocusIndex(index)}
                  onConfirm={() => confirmField(field)}
                  onReject={() => rejectField(field)}
                  onEditStart={() => startEdit(field)}
                  onEditSave={(value) => {
                    persist(field, { kind: "edit", value });
                    setEditingKey(null);
                    advance();
                  }}
                  onEditCancel={() => setEditingKey(null)}
                  onEntryChange={(updated) =>
                    setFields((prev) => ({ ...prev, [field.key]: updated }))
                  }
                />
              );
            })}
          </div>
        </div>

        <TranscriptPane
          redactedText={redactedText}
          highlight={focusedEntry?.evidence ?? null}
        />
      </div>
    </div>
  );
}
