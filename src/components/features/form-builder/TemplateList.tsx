"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";

import type { FormKind } from "@/features/forms/guard";
import { FORM_KINDS } from "@/features/forms/guard";
import {
  createFromStarter,
  createTemplate,
} from "@/features/forms/server/actions";
import { UploadDropzone } from "@/components/features/form-builder/UploadDropzone";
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
import { NMField, NMInput, NMLabel } from "@/components/nm/input";
import {
  NMSelect,
  NMSelectContent,
  NMSelectItem,
  NMSelectTrigger,
  NMSelectValue,
} from "@/components/nm/select";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

// Forms list (TASK-020): templates grouped by kind with status/version
// chips; the create-new menu covers blank + starter (upload lands with
// TASK-021). canManage gates the create button — the server re-checks.

export type TemplateListRow = {
  id: string;
  kind: string;
  name: string;
  status: string;
  currentVersion: number;
  source: string;
};

const KIND_LABELS: Record<FormKind, string> = {
  clinical_note: "Note clinice",
  previsit_intake: "Chestionare pre-consult",
  followup: "Follow-up",
  consent: "Consimțăminte",
  admin_doc: "Documente administrative",
};

const KIND_OPTIONS: { value: FormKind; label: string }[] = [
  { value: "clinical_note", label: "Notă clinică" },
  { value: "previsit_intake", label: "Chestionar pre-consult" },
  { value: "followup", label: "Follow-up" },
  { value: "consent", label: "Consimțământ" },
  { value: "admin_doc", label: "Document administrativ" },
];

const SOURCE_LABELS: Record<string, string> = {
  builder: "creat manual",
  ai_upload: "schiță AI",
  starter_template: "din șablon",
};

function StatusChip({ status, version }: { status: string; version: number }) {
  return (
    <span className="flex shrink-0 items-center gap-1.5">
      <span
        className={cn(
          "inline-block px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.04em]",
          status === "active" && "bg-success-soft text-foreground",
          status === "draft" && "bg-warning-soft text-foreground",
          status === "archived" && "bg-surface-deep text-muted-foreground",
        )}
      >
        {status === "active" ? "Activ" : status === "draft" ? "Schiță" : "Arhivat"}
      </span>
      <span className="inline-block bg-surface-card px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">
        {version > 0 ? `v${version}` : "nepublicat"}
      </span>
    </span>
  );
}

export type StarterOption = { key: string; kind: string; name: string };

function CreateDialog({ starters }: { starters: StarterOption[] }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [mode, setMode] = React.useState<"blank" | "starter" | "upload">("blank");
  const [kind, setKind] = React.useState<FormKind>("clinical_note");
  const [name, setName] = React.useState("");
  const [starterKey, setStarterKey] = React.useState(starters[0]?.key ?? "");
  const [pending, setPending] = React.useState(false);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (pending) return;
    setPending(true);
    try {
      const result =
        mode === "starter"
          ? await createFromStarter({ starterKey })
          : await createTemplate({ kind, name });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      notify.success("Formularul a fost creat.");
      setOpen(false);
      router.push(`/forms/${result.data.templateId}`);
    } finally {
      setPending(false);
    }
  }

  return (
    <NMDialog open={open} onOpenChange={setOpen}>
      <NMDialogTrigger asChild>
        <NMButton size="sm">
          <Plus aria-hidden /> Formular nou
        </NMButton>
      </NMDialogTrigger>
      <NMDialogContent>
        <NMDialogHeader>
          <NMDialogTitle>Formular nou</NMDialogTitle>
          <NMDialogDescription>
            Porniți de la zero, dintr-un șablon sau dintr-un document existent
            (PDF/Word — AI pregătește o schiță pe care o revizuiți).
          </NMDialogDescription>
        </NMDialogHeader>

        <form onSubmit={handleCreate} className="grid gap-4">
          <div className="grid gap-2">
            <NMLabel>Punct de pornire</NMLabel>
            <div role="radiogroup" aria-label="Punct de pornire" className="inline-flex w-fit border border-border">
              {(
                [
                  { value: "blank", label: "Gol" },
                  { value: "starter", label: "Din șablon" },
                  { value: "upload", label: "Din document" },
                ] as const
              ).map((o) => (
                <button
                  key={o.value}
                  type="button"
                  role="radio"
                  aria-checked={mode === o.value}
                  onClick={() => setMode(o.value)}
                  className={cn(
                    "px-4 py-2 font-mono text-xs font-medium uppercase tracking-[0.04em] transition-colors duration-150 ease-out outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring",
                    mode === o.value
                      ? "bg-primary text-primary-foreground"
                      : "bg-card text-foreground hover:bg-surface-card",
                  )}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          {(mode === "blank" || mode === "upload") && (
            <div className="grid gap-2">
              <NMLabel htmlFor="new-kind">Tip</NMLabel>
              <NMSelect value={kind} onValueChange={(v) => setKind(v as FormKind)}>
                <NMSelectTrigger id="new-kind" aria-label="Tip formular">
                  <NMSelectValue />
                </NMSelectTrigger>
                <NMSelectContent>
                  {KIND_OPTIONS.map((o) => (
                    <NMSelectItem key={o.value} value={o.value}>
                      {o.label}
                    </NMSelectItem>
                  ))}
                </NMSelectContent>
              </NMSelect>
            </div>
          )}

          {mode === "blank" && (
            <NMField label="Nume" htmlFor="new-name">
              <NMInput
                id="new-name"
                required
                placeholder="ex. Notă consultație cardiologie"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </NMField>
          )}

          {mode === "starter" && (
            <div className="grid gap-2">
              <NMLabel htmlFor="new-starter">Șablon</NMLabel>
              <NMSelect value={starterKey} onValueChange={setStarterKey}>
                <NMSelectTrigger id="new-starter" aria-label="Șablon">
                  <NMSelectValue />
                </NMSelectTrigger>
                <NMSelectContent>
                  {starters.map((starter) => (
                    <NMSelectItem key={starter.key} value={starter.key}>
                      {starter.name}
                    </NMSelectItem>
                  ))}
                </NMSelectContent>
              </NMSelect>
            </div>
          )}

          {mode === "upload" ? (
            <UploadDropzone
              kind={kind}
              onQueued={(templateId) => {
                setOpen(false);
                router.push(`/forms/${templateId}`);
              }}
            />
          ) : (
            <NMDialogFooter>
              <NMButton
                type="submit"
                disabled={pending || (mode === "blank" && !name.trim())}
              >
                {pending ? "Se creează…" : "Creează formularul"}
              </NMButton>
            </NMDialogFooter>
          )}
        </form>
      </NMDialogContent>
    </NMDialog>
  );
}

export function TemplateList({
  templates,
  canManage,
  starters,
}: {
  templates: TemplateListRow[];
  canManage: boolean;
  starters: StarterOption[];
}) {
  const groups = FORM_KINDS.map((kind) => ({
    kind,
    rows: templates.filter((t) => t.kind === kind),
  })).filter((g) => g.rows.length > 0);

  return (
    <div className="grid max-w-3xl gap-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="font-sans text-2xl font-bold tracking-tight">
          Formulare
        </h1>
        {canManage && <CreateDialog starters={starters} />}
      </div>

      {groups.length === 0 && (
        <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
          Niciun formular încă — creați primul.
        </p>
      )}

      {groups.map((group) => (
        <section key={group.kind} className="grid gap-2">
          <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
            {KIND_LABELS[group.kind]}
          </h2>
          <ul className="grid gap-px border border-border-muted bg-border-muted">
            {group.rows.map((t) => (
              <li key={t.id} className="bg-card">
                <Link
                  href={`/forms/${t.id}`}
                  className="flex items-center justify-between gap-4 p-4 transition-colors duration-150 ease-out hover:bg-surface-card"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-mono text-sm text-foreground">
                      {t.name}
                    </span>
                    <span className="block font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                      {SOURCE_LABELS[t.source] ?? t.source}
                    </span>
                  </span>
                  <StatusChip status={t.status} version={t.currentVersion} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
