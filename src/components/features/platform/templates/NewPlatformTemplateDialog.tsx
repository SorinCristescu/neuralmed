"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";

import { DOCUMENT_CATALOGUE } from "@/features/documents/catalogue";
import type { DocumentKind } from "@/features/documents/catalogue";
import { suggestKey } from "@/features/forms/builder";
import type { FormKind } from "@/features/forms/guard";
import { createPlatformTemplateAction } from "@/features/platform/server/formTemplateActions";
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
import { NMField, NMInput } from "@/components/nm/input";
import { notify } from "@/lib/toast";

// Creates an UNPUBLISHED platform template and opens it in the builder.
// Practices see it only after the first publish.

const KIND_OPTIONS: { value: FormKind; label: string }[] = [
  { value: "clinical_note", label: "Notă medicală" },
  { value: "consent", label: "Consimțământ" },
  { value: "medical_document", label: "Document medical" },
  { value: "previsit_intake", label: "Chestionar pre-consultație" },
  { value: "followup", label: "Follow-up" },
  { value: "admin_doc", label: "Document administrativ" },
];

const selectClass =
  "h-9 w-full border border-border bg-card px-2 font-mono text-sm text-foreground";

export function NewPlatformTemplateDialog() {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [kind, setKind] = React.useState<FormKind>("medical_document");
  const [documentKind, setDocumentKind] = React.useState<DocumentKind>("medical_letter");
  const [name, setName] = React.useState("");
  const [pending, setPending] = React.useState(false);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pending || name.trim().length < 2) return;
    setPending(true);
    try {
      // Unique enough for a curated library; the server refuses a duplicate.
      const key = `${suggestKey(name).slice(0, 48) || "sablon"}_${Date.now().toString(36).slice(-4)}`;
      const result = await createPlatformTemplateAction({
        key,
        kind,
        name: name.trim(),
        ...(kind === "medical_document" ? { documentKind } : {}),
      });
      if (!result.ok) {
        notify.error(result.message);
        return;
      }
      setOpen(false);
      router.push(`/platform/templates/${result.id}`);
    } finally {
      setPending(false);
    }
  };

  return (
    <NMDialog open={open} onOpenChange={setOpen}>
      <NMDialogTrigger asChild>
        <NMButton size="sm">
          <Plus aria-hidden /> Șablon nou
        </NMButton>
      </NMDialogTrigger>
      <NMDialogContent>
        <NMDialogHeader>
          <NMDialogTitle>Șablon nou</NMDialogTitle>
          <NMDialogDescription>
            Se creează nepublicat; cabinetele îl văd după prima publicare.
          </NMDialogDescription>
        </NMDialogHeader>
        <form onSubmit={create} className="grid gap-4">
          <NMField label="Tip" htmlFor="pt-kind">
            <select
              id="pt-kind"
              className={selectClass}
              value={kind}
              onChange={(e) => setKind(e.target.value as FormKind)}
            >
              {KIND_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </NMField>
          {kind === "medical_document" && (
            <NMField label="Documentul produs" htmlFor="pt-doc">
              <select
                id="pt-doc"
                className={selectClass}
                value={documentKind}
                onChange={(e) => setDocumentKind(e.target.value as DocumentKind)}
              >
                {DOCUMENT_CATALOGUE.map((d) => (
                  <option key={d.kind} value={d.kind}>
                    {d.name}
                  </option>
                ))}
              </select>
            </NMField>
          )}
          <NMField label="Nume" htmlFor="pt-name">
            <NMInput
              id="pt-name"
              required
              value={name}
              placeholder="ex. Scrisoare medicală (Anexa 43)"
              onChange={(e) => setName(e.target.value)}
            />
          </NMField>
          <NMDialogFooter>
            <NMButton type="submit" disabled={pending || name.trim().length < 2}>
              {pending ? "Se creează…" : "Creează și deschide"}
            </NMButton>
          </NMDialogFooter>
        </form>
      </NMDialogContent>
    </NMDialog>
  );
}
