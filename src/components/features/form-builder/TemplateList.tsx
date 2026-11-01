"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Ellipsis, Plus } from "lucide-react";
import { DropdownMenu } from "radix-ui";

import type { FormKind } from "@/features/forms/guard";
import { FORM_KINDS } from "@/features/forms/guard";
import {
  archiveTemplate,
  createFromStarter,
  createTemplate,
  restoreTemplate,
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
import { Hint } from "@/components/ui/hint";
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
// TASK-021). canManage gates the create button and manageableKinds the
// per-row actions — the server re-checks both. «Arhivează» sits in the row's
// menu (7.6). Archived forms collapse into their own section with
// «Restaurează»: they stay readable (historical visits render against them)
// but are no longer part of the working list.

export type TemplateListRow = {
  id: string;
  kind: string;
  name: string;
  status: string;
  currentVersion: number;
  source: string;
  sourceStarterKey: string | null;
};

const KIND_LABELS: Record<FormKind, string> = {
  clinical_note: "Note clinice",
  previsit_intake: "Chestionare pre-consult",
  followup: "Follow-up",
  consent: "Consimțăminte",
  admin_doc: "Documente administrative",
  medical_document: "Documente medicale",
};

const KIND_OPTIONS: { value: FormKind; label: string }[] = [
  { value: "clinical_note", label: "Notă clinică" },
  { value: "previsit_intake", label: "Chestionar pre-consult" },
  { value: "followup", label: "Follow-up" },
  { value: "consent", label: "Consimțământ" },
  { value: "admin_doc", label: "Document administrativ" },
  { value: "medical_document", label: "Document medical" },
];

const SOURCE_LABELS: Record<string, string> = {
  builder: "creat manual",
  ai_upload: "schiță AI",
  starter_template: "din șablon",
};

function StatusChip({ status, version }: { status: string; version: number }) {
  return (
    <span className="flex shrink-0 items-center gap-1.5">
      <Hint
        text={
          status === "active"
            ? "Publicat și folosit acum în cabinet"
            : status === "draft"
              ? "În lucru; nu se folosește până îl publicați"
              : "Nu se mai folosește; îl puteți restaura"
        }
      >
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
      </Hint>
      <Hint
        text={
          version > 0
            ? `Versiunea publicată ${version}; ce s-a completat rămâne pe versiunea de atunci`
            : "Nicio versiune publicată încă"
        }
      >
        <span className="inline-block bg-surface-card px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">
          {version > 0 ? `v${version}` : "nepublicat"}
        </span>
      </Hint>
    </span>
  );
}

export type StarterOption = { key: string; kind: string; name: string };

function CreateDialog({
  starters,
  installedStarterKeys,
}: {
  starters: StarterOption[];
  /** Starters the practice already has a live (non-archived) form for. */
  installedStarterKeys: Set<string>;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [mode, setMode] = React.useState<"blank" | "starter" | "upload">("blank");
  const [kind, setKind] = React.useState<FormKind>("clinical_note");
  const [name, setName] = React.useState("");
  const [starterKey, setStarterKey] = React.useState(
    (starters.find((s) => !installedStarterKeys.has(s.key)) ?? starters[0])
      ?.key ?? "",
  );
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
        // Already installed: open the practice's existing copy instead.
        const existing =
          "existingTemplateId" in result.error
            ? result.error.existingTemplateId
            : undefined;
        if (existing) {
          notify.warning(result.error.message);
          setOpen(false);
          router.push(`/forms/${existing}`);
          return;
        }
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
        <NMButton size="sm" hint="Porniți de la zero, dintr-un șablon sau dintr-un PDF/Word" hintSide="left">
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
                  {starters.map((starter) => {
                    const installed = installedStarterKeys.has(starter.key);
                    return (
                      <NMSelectItem
                        key={starter.key}
                        value={starter.key}
                        disabled={installed}
                      >
                        {starter.name}
                        {installed && " — deja adăugat"}
                      </NMSelectItem>
                    );
                  })}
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
                disabled={
                  pending ||
                  (mode === "blank" && !name.trim()) ||
                  (mode === "starter" &&
                    (!starterKey || installedStarterKeys.has(starterKey)))
                }
                hint="Formularul se creează ca schiță; îl editați, apoi îl publicați"
                disabledHint={
                  pending
                    ? "Se creează…"
                    : mode === "blank"
                      ? "Scrieți întâi numele formularului"
                      : starterKey && installedStarterKeys.has(starterKey)
                        ? "Șablonul acesta e deja în cabinet"
                        : "Alegeți întâi un șablon"
                }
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

const MENU_ITEM =
  "flex cursor-pointer items-center gap-2 px-4 py-2.5 font-mono text-xs font-medium uppercase tracking-[0.04em] text-foreground outline-none data-highlighted:bg-surface-card";

function RowMenu({ row }: { row: TemplateListRow }) {
  const [archiveOpen, setArchiveOpen] = React.useState(false);
  return (
    <>
      <DropdownMenu.Root modal={false}>
        {/* Quiet on purpose: archiving is rare, the row's main action is opening the form. */}
        <Hint text="Alte acțiuni: arhivare" side="left">
          <DropdownMenu.Trigger
            className="flex size-9 shrink-0 cursor-pointer items-center justify-center text-muted-foreground outline-none transition-colors duration-150 ease-out hover:bg-surface-card hover:text-foreground focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring data-[state=open]:bg-surface-card data-[state=open]:text-foreground"
            aria-label={`Acțiuni pentru ${row.name}`}
          >
            <Ellipsis aria-hidden className="size-4" />
          </DropdownMenu.Trigger>
        </Hint>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            side="bottom"
            align="end"
            sideOffset={4}
            className="z-50 min-w-[12rem] border border-border bg-card"
          >
            <DropdownMenu.Item className={MENU_ITEM} onSelect={() => setArchiveOpen(true)}>
              Arhivează…
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <ArchiveDialog row={row} open={archiveOpen} onOpenChange={setArchiveOpen} />
    </>
  );
}

function ArchiveDialog({
  row,
  open,
  onOpenChange,
}: {
  row: TemplateListRow;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [pending, setPending] = React.useState(false);

  async function archive() {
    setPending(true);
    try {
      const result = await archiveTemplate({ templateId: row.id });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      notify.success("Formularul a fost arhivat.");
      onOpenChange(false);
      router.refresh();
    } catch {
      notify.error("Formularul nu a putut fi arhivat — reîncercați.");
    } finally {
      setPending(false);
    }
  }

  return (
    <NMDialog open={open} onOpenChange={(o) => !pending && onOpenChange(o)}>
      <NMDialogContent>
        <NMDialogHeader>
          <NMDialogTitle>Arhivați formularul?</NMDialogTitle>
          <NMDialogDescription>
            „{row.name}” iese din lista de lucru și nu mai poate fi folosit
            pentru consultații sau pacienți noi. Ce a fost deja completat cu el
            rămâne neschimbat.
          </NMDialogDescription>
        </NMDialogHeader>
        <ul className="grid gap-1.5 text-sm text-muted-foreground">
          <li>Îl găsiți la „Arhivate”, la finalul listei, și îl puteți restaura oricând.</li>
          {row.sourceStarterKey && (
            <li>Actualizările de pe platformă nu îl mai readuc în cabinet.</li>
          )}
        </ul>
        <NMDialogFooter closeDisabled={pending}>
          <NMButton
            type="button"
            variant="danger"
            disabled={pending}
            onClick={archive}
            hint="Nu se mai folosește de acum; ce s-a completat rămâne, îl puteți restaura"
          >
            {pending ? "Se arhivează…" : "Arhivează"}
          </NMButton>
        </NMDialogFooter>
      </NMDialogContent>
    </NMDialog>
  );
}

function RestoreButton({ row }: { row: TemplateListRow }) {
  const router = useRouter();
  const [pending, setPending] = React.useState(false);

  async function restore() {
    setPending(true);
    try {
      const result = await restoreTemplate({ templateId: row.id });
      if (!result.ok) {
        const existing =
          "existingTemplateId" in result.error ? result.error.existingTemplateId : undefined;
        if (existing) {
          notify.warning(result.error.message);
          router.push(`/forms/${existing}`);
          return;
        }
        notify.error(result.error.message);
        return;
      }
      notify.success(
        result.data.status === "active"
          ? "Formularul a fost restaurat și este din nou activ."
          : "Formularul a fost restaurat ca schiță.",
      );
      router.refresh();
    } catch {
      notify.error("Formularul nu a putut fi restaurat — reîncercați.");
    } finally {
      setPending(false);
    }
  }

  return (
    <NMButton
      type="button"
      size="sm"
      variant="ghost"
      className="shrink-0"
      disabled={pending}
      onClick={restore}
      aria-label={`Restaurează ${row.name}`}
      hint="Formularul revine în listă: activ dacă avea o versiune publicată, altfel schiță"
      hintSide="left"
    >
      {pending ? "Se restaurează…" : "Restaurează"}
    </NMButton>
  );
}

function TemplateRows({
  rows,
  manageableKinds,
}: {
  rows: TemplateListRow[];
  manageableKinds: Set<string>;
}) {
  return (
    <ul className="grid gap-px border border-border-muted bg-border-muted">
      {rows.map((t) => (
        <li key={t.id} className="flex items-center gap-2 bg-card pr-2">
          <Hint text="Deschideți formularul în editor" align="start">
            <Link
              href={`/forms/${t.id}`}
              className="flex min-w-0 flex-1 items-center justify-between gap-4 p-4 transition-colors duration-150 ease-out hover:bg-surface-card"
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
          </Hint>
          {manageableKinds.has(t.kind) &&
            (t.status === "archived" ? <RestoreButton row={t} /> : <RowMenu row={t} />)}
        </li>
      ))}
    </ul>
  );
}

export function TemplateList({
  templates,
  canManage,
  manageableKinds,
  starters,
}: {
  templates: TemplateListRow[];
  canManage: boolean;
  manageableKinds: string[];
  starters: StarterOption[];
}) {
  const live = templates.filter((t) => t.status !== "archived");
  const archived = templates.filter((t) => t.status === "archived");
  const manageable = new Set(manageableKinds);
  const installedStarterKeys = new Set(
    live.flatMap((t) => (t.sourceStarterKey ? [t.sourceStarterKey] : [])),
  );
  const groups = FORM_KINDS.map((kind) => ({
    kind,
    rows: live.filter((t) => t.kind === kind),
  })).filter((g) => g.rows.length > 0);

  return (
    <div className="grid max-w-3xl gap-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="font-sans text-2xl font-bold tracking-tight">
          Formulare
        </h1>
        {canManage && (
          <CreateDialog
            starters={starters}
            installedStarterKeys={installedStarterKeys}
          />
        )}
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
          <TemplateRows rows={group.rows} manageableKinds={manageable} />
        </section>
      ))}

      {archived.length > 0 && (
        <details className="group grid gap-2">
          <Hint text="Formularele scoase din uz; le puteți restaura" align="start">
            <summary
              className="cursor-pointer font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground hover:text-foreground"
              data-doc="formulare-arhivate"
            >
              Arhivate ({archived.length})
            </summary>
          </Hint>
          <div className="mt-2">
            <TemplateRows rows={archived} manageableKinds={manageable} />
          </div>
        </details>
      )}
    </div>
  );
}
