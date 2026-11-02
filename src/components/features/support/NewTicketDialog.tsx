"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Plus, TriangleAlert } from "lucide-react";

import { AttachmentPicker } from "@/components/features/support/AttachmentPicker";
import { readLastPage } from "@/components/features/support/last-page";
import { NMButton } from "@/components/nm/button";
import {
  NMDialog,
  NMDialogContent,
  NMDialogDescription,
  NMDialogFooter,
  NMDialogHeader,
  NMDialogTitle,
} from "@/components/nm/dialog";
import { NMField, NMInput, NMTextarea, RequiredMark } from "@/components/nm/input";
import { createSupportTicket, prepareSupportUploads } from "@/features/support/server/actions";
import {
  SUPPORT_BODY_MAX,
  SUPPORT_CATEGORIES,
  SUPPORT_CATEGORY_LABEL,
  SUPPORT_PHI_NOTE,
  SUPPORT_SUBJECT_MAX,
  formatTicketNumber,
  type NewTicketField,
  type SupportCategory,
} from "@/features/support/support";
import { notify } from "@/lib/toast";

// Sesizare nouă (#224): type, subject, description and the screen it is
// about, pre-filled with the last screen before Suport. Tip starts on Eroare,
// the most common reason to write. On success the sesizare opens, with its
// number.

const DEFAULT_CATEGORY: SupportCategory = "bug";

export function NewTicketDialog() {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [category, setCategory] = React.useState<SupportCategory | null>(DEFAULT_CATEGORY);
  const [subject, setSubject] = React.useState("");
  const [body, setBody] = React.useState("");
  const [pagePath, setPagePath] = React.useState("");
  const [files, setFiles] = React.useState<File[]>([]);
  const [errors, setErrors] = React.useState<Partial<Record<NewTicketField, string>>>({});
  const [pending, setPending] = React.useState(false);

  const reset = () => {
    setCategory(DEFAULT_CATEGORY);
    setSubject("");
    setBody("");
    setFiles([]);
    setErrors({});
  };

  // Straight to storage with signed URLs (#226); the server checks them on send.
  async function uploadFiles(): Promise<string[] | null> {
    if (files.length === 0) return [];
    const prepared = await prepareSupportUploads({ files: files.map((f) => ({ mime: f.type, size: f.size })) });
    if (!prepared.ok) {
      notify.error(prepared.message);
      return null;
    }
    for (let i = 0; i < files.length; i++) {
      const res = await fetch(prepared.uploads[i].signedUrl, {
        method: "PUT",
        body: files[i],
        headers: { "Content-Type": files[i].type, "x-upsert": "false" },
      });
      if (!res.ok) {
        notify.error("O imagine nu s-a încărcat. Încercați din nou.");
        return null;
      }
    }
    return prepared.uploads.map((u) => u.path);
  }

  const onOpenChange = (next: boolean) => {
    if (pending) return;
    if (next) {
      reset();
      setPagePath(readLastPage());
    }
    setOpen(next);
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pending) return;
    setPending(true);
    try {
      const attachments = await uploadFiles();
      if (attachments === null) return;
      const res = await createSupportTicket({ category: category ?? "", subject, body, pagePath: pagePath || null, attachments });
      if (!res.ok) {
        if (res.field) setErrors({ [res.field]: res.message });
        else notify.error(res.message);
        return;
      }
      setOpen(false);
      notify.success(`Sesizarea ${formatTicketNumber(res.number)} a fost trimisă echipei NeuralMed.`);
      router.push(`/support/${res.id}`);
    } catch {
      notify.error("Sesizarea nu a putut fi trimisă. Încercați din nou.");
    } finally {
      setPending(false);
    }
  }

  return (
    <NMDialog open={open} onOpenChange={onOpenChange}>
      <NMButton type="button" onClick={() => onOpenChange(true)} hint="Scrieți echipei NeuralMed despre o eroare, o îmbunătățire sau o funcționalitate nouă">
        <Plus aria-hidden />
        Sesizare nouă
      </NMButton>
      <NMDialogContent>
        <NMDialogHeader>
          <NMDialogTitle>Sesizare nouă</NMDialogTitle>
          <NMDialogDescription>
            Sesizarea primește un număr și ajunge la echipa NeuralMed. Răspunsul îl vedeți aici și pe e-mail.
          </NMDialogDescription>
        </NMDialogHeader>
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <fieldset className="grid gap-2">
            <legend className="mb-1 font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">
              Tip
              <RequiredMark />
            </legend>
            <div role="radiogroup" aria-label="Tip" aria-required aria-invalid={errors.category ? true : undefined} className="flex w-fit flex-wrap border border-border">
              {SUPPORT_CATEGORIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={category === c}
                  onClick={() => {
                    setCategory(c);
                    setErrors((e) => ({ ...e, category: undefined }));
                  }}
                  className={`px-3 py-2 font-mono text-xs uppercase tracking-[0.04em] ${
                    category === c ? "bg-primary text-primary-foreground" : "bg-background"
                  }`}
                >
                  {SUPPORT_CATEGORY_LABEL[c]}
                </button>
              ))}
            </div>
            {errors.category && (
              <p role="alert" className="font-mono text-[11px] text-destructive">
                {errors.category}
              </p>
            )}
          </fieldset>

          <NMField label="Subiect" htmlFor="sesizare-subiect" error={errors.subject} required>
            <NMInput
              id="sesizare-subiect"
              value={subject}
              maxLength={SUPPORT_SUBJECT_MAX}
              onChange={(e) => {
                setSubject(e.target.value);
                setErrors((x) => ({ ...x, subject: undefined }));
              }}
              placeholder="Pe scurt, despre ce este vorba"
            />
          </NMField>

          <NMField label="Descriere" htmlFor="sesizare-descriere" error={errors.body} required hint="Ce ați făcut, ce s-a întâmplat și ce vă așteptați să se întâmple.">
            <NMTextarea
              id="sesizare-descriere"
              value={body}
              rows={6}
              maxLength={SUPPORT_BODY_MAX}
              onChange={(e) => {
                setBody(e.target.value);
                setErrors((x) => ({ ...x, body: undefined }));
              }}
            />
          </NMField>

          <NMField label="Ecran" htmlFor="sesizare-ecran" hint="Pagina la care se referă sesizarea; o puteți modifica.">
            <NMInput id="sesizare-ecran" value={pagePath} onChange={(e) => setPagePath(e.target.value)} placeholder="/appointments" />
          </NMField>

          <AttachmentPicker files={files} onChange={setFiles} disabled={pending} />

          <p role="note" className="flex items-start gap-2 border border-warning/40 bg-warning/10 p-3 text-xs leading-relaxed text-foreground">
            <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
            {SUPPORT_PHI_NOTE} Acoperiți datele pacienților din capturi înainte de trimitere.
          </p>

          <NMDialogFooter closeDisabled={pending}>
            <NMButton type="submit" disabled={pending} hint="Trimite sesizarea echipei NeuralMed; primește un număr">
              {pending ? "Se trimite…" : "Trimite sesizarea"}
            </NMButton>
          </NMDialogFooter>
        </form>
      </NMDialogContent>
    </NMDialog>
  );
}
