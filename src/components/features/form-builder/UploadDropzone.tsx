"use client";

import * as React from "react";
import { FileUp } from "lucide-react";

import type { FormKind } from "@/features/forms/guard";
import {
  draftFromUpload,
  uploadSourceDocument,
} from "@/features/forms/server/upload";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { Hint } from "@/components/ui/hint";

// Upload dropzone (TASK-021): PDF/Word → private bucket → ai_upload draft
// template + form.upload.ready event. Used by the create dialog and the
// onboarding forms step (TASK-026).

type Phase = "idle" | "uploading" | "queueing";

export function UploadDropzone({
  kind,
  onQueued,
}: {
  kind: FormKind;
  onQueued: (templateId: string) => void;
}) {
  const [phase, setPhase] = React.useState<Phase>("idle");
  const [dragOver, setDragOver] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  async function handleFile(file: File) {
    if (phase !== "idle") return;
    if (file.size > 10 * 1024 * 1024) {
      notify.error("Fișierul depășește 10 MB.");
      return;
    }
    setPhase("uploading");
    try {
      const formData = new FormData();
      formData.set("file", file);
      const uploaded = await uploadSourceDocument(formData);
      if (!uploaded.ok) {
        notify.error(uploaded.error.message);
        return;
      }

      setPhase("queueing");
      const baseName = file.name.replace(/\.[^.]+$/, "").trim();
      const drafted = await draftFromUpload({
        uploadId: uploaded.data.uploadId,
        kind,
        ...(baseName ? { name: baseName } : {}),
      });
      if (!drafted.ok) {
        notify.error(drafted.error.message);
        return;
      }

      notify.success("Document primit — schița AI se pregătește (~1 minut; un PDF scanat poate dura câteva minute).");
      onQueued(drafted.data.templateId);
    } catch {
      notify.error("Încărcarea a eșuat — verificați conexiunea.");
    } finally {
      setPhase("idle");
    }
  }

  return (
    <Hint text="AI citește documentul și pregătește o schiță de formular, pe care o revizuiți">
      <div
        role="button"
        tabIndex={0}
        aria-label="Încărcați un document PDF sau Word"
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") inputRef.current?.click();
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const file = e.dataTransfer.files?.[0];
          if (file) void handleFile(file);
        }}
        className={cn(
          "grid cursor-pointer place-items-center gap-2 border border-dashed border-border p-8 text-center transition-colors duration-150 ease-out",
          "outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring hover:border-primary",
          dragOver && "border-primary bg-primary-soft/40",
          phase !== "idle" && "pointer-events-none opacity-60",
        )}
      >
        <FileUp aria-hidden className="size-6 text-muted-foreground" />
        <p className="font-mono text-xs uppercase tracking-[0.04em] text-foreground">
          {phase === "uploading"
            ? "Se încarcă…"
            : phase === "queueing"
              ? "Se trimite la procesare…"
              : "Trageți documentul aici sau apăsați pentru a alege"}
        </p>
        <p className="font-mono text-[11px] text-faint">PDF (și scanat, max 20 pagini) / Word · max 10 MB</p>
        <input
          ref={inputRef}
          type="file"
          aria-label="Încarcă documentul formularului"
          accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFile(file);
            e.target.value = "";
          }}
        />
      </div>
    </Hint>
  );
}
