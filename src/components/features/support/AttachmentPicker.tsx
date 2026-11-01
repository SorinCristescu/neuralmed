"use client";

import * as React from "react";
import { ImagePlus, X } from "lucide-react";

import { NMButton } from "@/components/nm/button";
import { SUPPORT_ATTACHMENT_MIMES, SUPPORT_MAX_ATTACHMENTS, checkAttachments } from "@/features/support/support";

// Up to three screenshots on a new sesizare (#226), shown as thumbnails
// before sending. The files go to storage only when the sesizare is sent.

export function AttachmentPicker({ files, onChange, disabled }: { files: File[]; onChange: (files: File[]) => void; disabled?: boolean }) {
  const input = React.useRef<HTMLInputElement>(null);
  const [error, setError] = React.useState<string | null>(null);
  const previews = React.useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  React.useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);

  const add = (picked: FileList | null) => {
    if (!picked) return;
    const next = [...files, ...Array.from(picked)];
    const problem = checkAttachments(next.map((f) => ({ mime: f.type, size: f.size })));
    setError(problem);
    if (!problem) onChange(next);
  };

  return (
    <div className="grid gap-2">
      <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">Capturi de ecran (opțional)</span>
      {files.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Capturi atașate">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="relative size-20 border border-border-muted">
              {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, not an optimisable asset */}
              <img src={previews[i]} alt={f.name} className="size-full object-cover" />
              <button
                type="button"
                disabled={disabled}
                aria-label={`Elimină ${f.name}`}
                onClick={() => onChange(files.filter((_, j) => j !== i))}
                className="absolute right-0 top-0 inline-flex size-5 items-center justify-center bg-ink text-white"
              >
                <X className="size-3" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        ref={input}
        type="file"
        accept={SUPPORT_ATTACHMENT_MIMES.join(",")}
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          add(e.target.files);
          e.target.value = "";
        }}
      />
      <NMButton
        type="button"
        variant="ghost"
        size="sm"
        className="w-fit"
        disabled={disabled || files.length >= SUPPORT_MAX_ATTACHMENTS}
        hint="PNG sau JPEG, cel mult 3 imagini de 5 MB fiecare"
        disabledHint={`Ați atașat ${SUPPORT_MAX_ATTACHMENTS} imagini, cât se poate`}
        onClick={() => input.current?.click()}
      >
        <ImagePlus aria-hidden />
        Atașează imagini
      </NMButton>
      {error && (
        <p role="alert" className="font-mono text-[11px] text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
