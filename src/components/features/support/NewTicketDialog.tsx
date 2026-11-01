"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Plus, TriangleAlert } from "lucide-react";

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
import { NMField, NMInput, NMTextarea } from "@/components/nm/input";
import { createSupportTicket } from "@/features/support/server/actions";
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
// about, pre-filled with the last screen before Suport. On success the
// sesizare opens, with its number.

export function NewTicketDialog() {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [category, setCategory] = React.useState<SupportCategory | null>(null);
  const [subject, setSubject] = React.useState("");
  const [body, setBody] = React.useState("");
  const [pagePath, setPagePath] = React.useState("");
  const [errors, setErrors] = React.useState<Partial<Record<NewTicketField, string>>>({});
  const [pending, setPending] = React.useState(false);

  const reset = () => {
    setCategory(null);
    setSubject("");
    setBody("");
    setErrors({});
  };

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
      const res = await createSupportTicket({ category: category ?? "", subject, body, pagePath: pagePath || null });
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
            <legend className="mb-1 font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">Tip</legend>
            <div role="radiogroup" aria-label="Tip" aria-invalid={errors.category ? true : undefined} className="flex w-fit flex-wrap border border-border">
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

          <NMField label="Subiect" htmlFor="sesizare-subiect" error={errors.subject}>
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

          <NMField label="Descriere" htmlFor="sesizare-descriere" error={errors.body} hint="Ce ați făcut, ce s-a întâmplat și ce vă așteptați să se întâmple.">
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

          <p role="note" className="flex items-start gap-2 border border-warning/40 bg-warning/10 p-3 text-xs leading-relaxed text-foreground">
            <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
            {SUPPORT_PHI_NOTE}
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
