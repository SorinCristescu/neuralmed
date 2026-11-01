"use client";

import * as React from "react";

import { NMButton } from "@/components/nm/button";
import {
  NMDialog,
  NMDialogContent,
  NMDialogDescription,
  NMDialogFooter,
  NMDialogHeader,
  NMDialogTitle,
  NMDialogTrigger,
} from "@/components/nm/dialog";
import { NMField, NMLabel, NMTextarea } from "@/components/nm/input";
import {
  NMSelect,
  NMSelectContent,
  NMSelectItem,
  NMSelectTrigger,
  NMSelectValue,
} from "@/components/nm/select";
import { DocumentForm } from "@/components/features/documents/DocumentForm";
import type { DocumentKind } from "@/features/documents/catalogue";
import type { DocumentOption } from "@/features/documents/server/issue-flow";
import type { PreparedFormDocument } from "@/features/documents/server/form-documents";
import {
  issueDocument,
  issueFormDocument,
  prepareFormDocument,
  previewDocument,
} from "@/features/documents/server/actions";
import { notify } from "@/lib/toast";

// Issue a document from a confirmed visit (W7 UI, plan phase B).
//
// §5.4: "🔴 Physician reviews and confirms before issuing — the referral is a
// clinical artefact, not an automatic export." Three steps on screen, matching
// the server's two-call contract:
//
//   choose kind (+ the question being asked) → PREVIEW
//   edit the rendered prose                  → the physician's own words
//   confirm                                  → ISSUE, frozen as an archived PDF
//
// ⚠️ THE STATUTORY FIVE ARE LISTED, DISABLED, WITH THEIR REASON. A physician
// who simply cannot find "certificat de concediu medical" concludes the
// platform is broken; one who reads that the CNAS layout is unpublished knows
// it is an external constraint. Hiding them would be the worse failure.

// "form" — a kind with a practice document form (0080): the physician fills
// the form instead of editing rendered prose.
type Step = "choose" | "edit" | "form";

export function IssueDocumentDialog({
  visitId,
  options,
  trigger,
  onIssued,
}: {
  visitId: string;
  options: DocumentOption[];
  trigger: React.ReactNode;
  onIssued?: () => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [step, setStep] = React.useState<Step>("choose");
  const [kind, setKind] = React.useState("");
  const [question, setQuestion] = React.useState("");
  const [body, setBody] = React.useState("");
  const [formDoc, setFormDoc] = React.useState<PreparedFormDocument | null>(null);
  const [pending, setPending] = React.useState(false);

  const selected = options.find((o) => o.kind === kind);

  function reset() {
    setStep("choose");
    setKind("");
    setQuestion("");
    setBody("");
    setFormDoc(null);
  }

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (!next) reset();
  }

  async function handlePreview() {
    if (pending || !kind) return;
    setPending(true);
    try {
      if (selected?.mode === "form") {
        const prepared = await prepareFormDocument({ visitId, kind: kind as DocumentKind });
        if (!prepared.ok) {
          notify.error(prepared.error.message);
          return;
        }
        setFormDoc(prepared.data);
        setStep("form");
        return;
      }
      const result = await previewDocument({ visitId, kind, question });
      if (!result.ok) {
        // The two refusals worth reading in full: an unconfirmed visit, and a
        // template whose required fields are not all available.
        notify.error(result.error.message);
        return;
      }
      setBody(result.data.body);
      setStep("edit");
    } finally {
      setPending(false);
    }
  }

  async function handleIssue() {
    if (pending) return;
    setPending(true);
    try {
      const result = await issueDocument({ visitId, kind, body });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      notify.success("Documentul a fost emis și atașat la dosar.");
      setOpen(false);
      reset();
      onIssued?.();
    } finally {
      setPending(false);
    }
  }

  async function handleIssueForm(values: Record<string, unknown>) {
    if (pending) return;
    setPending(true);
    try {
      const result = await issueFormDocument({
        visitId,
        kind: kind as DocumentKind,
        values,
      });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      notify.success("Documentul a fost emis și atașat la dosar.");
      setOpen(false);
      reset();
      onIssued?.();
    } finally {
      setPending(false);
    }
  }

  return (
    <NMDialog open={open} onOpenChange={onOpenChange}>
      <NMDialogTrigger asChild>{trigger}</NMDialogTrigger>
      <NMDialogContent className={step === "form" ? "sm:max-w-3xl" : undefined}>
        <NMDialogHeader>
          <NMDialogTitle>Emite document</NMDialogTitle>
          <NMDialogDescription>
            {step === "choose"
              ? "Documentul se generează din nota confirmată a consultației."
              : step === "form"
                ? `${formDoc?.title ?? ""} — completați sau corectați câmpurile. Antetul (cabinet, medic, pacient) se completează automat.`
                : "Revizuiți textul înainte de emitere. Textul emis este cel de mai jos."}
          </NMDialogDescription>
        </NMDialogHeader>

        {step === "choose" ? (
          <div className="grid gap-4">
            <div className="grid gap-2">
              <NMLabel htmlFor="doc-kind">Tip document</NMLabel>
              <NMSelect value={kind} onValueChange={setKind}>
                <NMSelectTrigger id="doc-kind" aria-label="Tip document" data-doc="tip-document">
                  <NMSelectValue placeholder="Alegeți documentul" />
                </NMSelectTrigger>
                {/* Pinned to the trigger's width: document names are long, and an
                    auto-sized list spilled past the dialog. Long names wrap. */}
                <NMSelectContent className="w-(--radix-select-trigger-width) max-w-(--radix-select-trigger-width)">
                  {options.map((o) => (
                    <NMSelectItem
                      key={o.kind}
                      value={o.kind}
                      disabled={o.unavailable}
                    >
                      {o.name}
                    </NMSelectItem>
                  ))}
                </NMSelectContent>
              </NMSelect>
              {/* The reason, in full, for a kind that cannot be issued. */}
              {selected?.unavailable && selected.reason ? (
                <p className="border-l-2 border-warning bg-warning/10 p-3 font-mono text-xs leading-relaxed text-foreground">
                  {selected.reason}
                </p>
              ) : null}
            </div>

            {/* A form-based document carries its own fields; the free-text
                question belongs to the legacy text bodies. */}
            {selected?.mode !== "form" && (
              <NMField
                label="Întrebarea / recomandarea dumneavoastră"
                htmlFor="doc-question"
                hint="Ce anume solicitați colegului sau ce recomandați pacientului."
              >
                <NMTextarea
                  id="doc-question"
                  rows={3}
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                />
              </NMField>
            )}

            <NMDialogFooter>
              <NMButton
                type="button"
                data-doc="buton-genereaza-document"
                onClick={handlePreview}
                disabled={pending || !kind || Boolean(selected?.unavailable)}
                hint={
                  selected?.mode === "form"
                    ? "Completați câmpurile documentului, apoi îl emiteți"
                    : "Pregătește textul din datele consultației; îl verificați înainte de emitere"
                }
                disabledHint={
                  pending
                    ? "Se pregătește…"
                    : selected?.unavailable
                      ? "Documentul nu poate fi emis acum; motivul e scris mai sus"
                      : "Alegeți întâi documentul"
                }
              >
                {pending
                  ? "Se pregătește…"
                  : selected?.mode === "form"
                    ? "Completează"
                    : "Generează"}
              </NMButton>
            </NMDialogFooter>
          </div>
        ) : step === "form" && formDoc ? (
          <div className="grid gap-4">
            <DocumentForm
              schema={formDoc.schema}
              initialValues={formDoc.initialValues}
              pending={pending}
              submitLabel={pending ? "Se emite…" : "Emite documentul"}
              onSubmit={(values) => void handleIssueForm(values)}
            />
            <NMButton
              type="button"
              variant="ghost"
              size="sm"
              className="justify-self-start"
              onClick={() => setStep("choose")}
              disabled={pending}
              hint="Înapoi la alegerea documentului; nimic nu se emite"
            >
              Înapoi
            </NMButton>
          </div>
        ) : (
          <div className="grid gap-4">
            <NMField label="Text document" htmlFor="doc-body">
              <NMTextarea
                id="doc-body"
                rows={16}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                className="font-mono text-xs leading-relaxed"
              />
            </NMField>

            <NMDialogFooter closeDisabled={pending}>
              <NMButton
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setStep("choose")}
                disabled={pending}
                hint="Înapoi la alegerea documentului; textul nu se păstrează"
              >
                Înapoi
              </NMButton>
              <NMButton
                type="button"
                onClick={handleIssue}
                disabled={pending}
                data-doc="buton-emite-documentul"
                hint="Documentul devine PDF semnat în fișă; după emitere nu se mai modifică"
              >
                {pending ? "Se emite…" : "Emite documentul"}
              </NMButton>
            </NMDialogFooter>
          </div>
        )}
      </NMDialogContent>
    </NMDialog>
  );
}
