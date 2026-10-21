"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";

import { NMButton } from "@/components/nm/button";
import { NMConfirmDialog } from "@/components/nm/confirm-dialog";
import {
  NMDialog,
  NMDialogContent,
  NMDialogDescription,
  NMDialogFooter,
  NMDialogHeader,
  NMDialogTitle,
} from "@/components/nm/dialog";
import { NMInput, NMLabel } from "@/components/nm/input";
import { CREDENTIAL_LABEL, CREDENTIAL_TYPES, type CredentialType } from "@/features/workflows/credentials";
import {
  createCredentialAction,
  deleteCredentialAction,
  renameCredentialAction,
  testCredentialAction,
} from "@/features/workflows/server/workflowActions";
import { notify } from "@/lib/toast";

import { Select } from "./fields";

// Automatizări → Conexiuni (docs/plans/automatizari.md, step 14): the keys
// the HTTP and Slack nodes use. A secret is typed once and stored encrypted;
// afterwards only its name and type are ever shown.

type Row = { id: string; type: CredentialType; name: string; updatedAt: Date };

const fmt = (d: Date) => new Date(d).toLocaleString("ro-RO", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Bucharest" });

export function ConnectionsTab({ rows }: { rows: Row[] }) {
  const router = useRouter();
  const [creating, setCreating] = React.useState(false);
  const [renaming, setRenaming] = React.useState<Row | null>(null);
  const [deleting, setDeleting] = React.useState<Row | null>(null);
  const [testing, setTesting] = React.useState<string | null>(null);

  async function test(row: Row) {
    setTesting(row.id);
    try {
      const res = await testCredentialAction(row.id);
      if (res.ok) notify.success(res.message);
      else notify.error(res.message);
    } catch {
      notify.error("Testul nu a putut rula. Încercați din nou.");
    } finally {
      setTesting(null);
    }
  }

  async function remove(row: Row) {
    try {
      const res = await deleteCredentialAction(row.id);
      if (!res.ok) return void notify.error(res.message);
      notify.warning(`Conexiunea „${row.name}” a fost ștearsă.`);
      router.refresh();
    } catch {
      notify.error("Conexiunea nu s-a putut șterge. Încercați din nou.");
    }
  }

  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between gap-4">
        <p className="max-w-2xl font-mono text-xs text-muted-foreground">
          Cheile cu care pașii „Cerere HTTP” și „Mesaj Slack” se conectează la alte servicii. Sunt stocate criptat; după
          salvare nu mai pot fi citite, doar folosite sau înlocuite.
        </p>
        <NMButton type="button" size="sm" onClick={() => setCreating(true)}>
          <Plus aria-hidden /> Conexiune nouă
        </NMButton>
      </div>

      {rows.length === 0 ? (
        <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
          Nicio conexiune configurată.
        </p>
      ) : (
        <table className="w-full font-mono text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs uppercase tracking-[0.04em] text-muted-foreground">
              <th className="py-2 pr-4 font-medium">Nume</th>
              <th className="py-2 pr-4 font-medium">Tip</th>
              <th className="py-2 pr-4 font-medium">Modificat</th>
              <th className="py-2 font-medium" aria-label="Acțiuni" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-border-muted">
                <td className="py-3 pr-4 font-medium">{r.name}</td>
                <td className="py-3 pr-4 text-xs">{CREDENTIAL_LABEL[r.type] ?? r.type}</td>
                <td className="py-3 pr-4 text-xs text-muted-foreground">{fmt(r.updatedAt)}</td>
                <td className="py-3">
                  <div className="flex justify-end gap-2">
                    <NMButton type="button" variant="ghost" size="sm" disabled={testing === r.id} onClick={() => void test(r)}>
                      {testing === r.id ? "Se testează…" : "Testează"}
                    </NMButton>
                    <NMButton type="button" variant="ghost" size="sm" onClick={() => setRenaming(r)}>
                      Redenumește
                    </NMButton>
                    <button
                      type="button"
                      aria-label={`Șterge conexiunea ${r.name}`}
                      onClick={() => setDeleting(r)}
                      className="inline-flex size-[34px] shrink-0 items-center justify-center border border-border text-muted-foreground transition-colors duration-150 ease-out outline-none hover:border-destructive hover:bg-destructive hover:text-white focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <NewConnectionDialog open={creating} onOpenChange={setCreating} onCreated={() => router.refresh()} />
      {renaming && (
        <RenameDialog
          key={renaming.id}
          row={renaming}
          onClose={() => setRenaming(null)}
          onRenamed={() => {
            setRenaming(null);
            router.refresh();
          }}
        />
      )}
      <NMConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Ștergeți conexiunea?"
        description={
          <p>
            „<strong className="text-foreground">{deleting?.name}</strong>” se șterge definitiv. Pașii care o folosesc nu vor mai
            putea rula până nu alegeți altă conexiune.
          </p>
        }
        confirmLabel="Șterge conexiunea"
        pendingLabel="Se șterge…"
        tone="danger"
        onConfirm={() => (deleting ? remove(deleting) : Promise.resolve())}
      />
    </div>
  );
}

function NewConnectionDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}) {
  const [type, setType] = React.useState<CredentialType>("http_header");
  const [name, setName] = React.useState("");
  const [secret, setSecret] = React.useState<Record<string, string>>({});
  const [pending, setPending] = React.useState(false);

  function reset() {
    setType("http_header");
    setName("");
    setSecret({});
  }

  async function save() {
    setPending(true);
    try {
      const res = await createCredentialAction({ type, name, secret });
      if (!res.ok) return void notify.error(res.message);
      notify.success(`Conexiunea „${name.trim()}” a fost salvată.`);
      reset();
      onOpenChange(false);
      onCreated();
    } catch {
      notify.error("Conexiunea nu s-a putut salva. Încercați din nou.");
    } finally {
      setPending(false);
    }
  }

  const field = (key: string, label: string, props: React.ComponentProps<typeof NMInput> = {}) => (
    <div className="grid gap-2">
      <NMLabel htmlFor={`cred-${key}`}>{label}</NMLabel>
      <NMInput
        id={`cred-${key}`}
        value={secret[key] ?? ""}
        onChange={(e) => setSecret((s) => ({ ...s, [key]: e.target.value }))}
        autoComplete="off"
        {...props}
      />
    </div>
  );

  return (
    <NMDialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <NMDialogContent>
        <NMDialogHeader>
          <NMDialogTitle>Conexiune nouă</NMDialogTitle>
          <NMDialogDescription>Secretul se salvează criptat și nu mai poate fi afișat.</NMDialogDescription>
        </NMDialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-2">
            <NMLabel htmlFor="cred-type">Tip</NMLabel>
            <Select
              id="cred-type"
              value={type}
              onChange={(v) => {
                setType(v as CredentialType);
                setSecret({});
              }}
              options={CREDENTIAL_TYPES.map((t) => ({ value: t, label: CREDENTIAL_LABEL[t] }))}
            />
          </div>
          <div className="grid gap-2">
            <NMLabel htmlFor="cred-name">Nume</NMLabel>
            <NMInput id="cred-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="ex. CRM — cheie API" />
          </div>
          {type === "http_header" ? (
            <>
              {field("header", "Numele antetului", { placeholder: "Authorization" })}
              {field("value", "Valoarea", { type: "password", placeholder: "Bearer …" })}
            </>
          ) : (
            field("url", "Adresa webhook-ului", { type: "password", placeholder: "https://hooks.slack.com/services/…" })
          )}
        </div>
        <NMDialogFooter>
          <NMButton type="button" variant="ghost" size="sm" disabled={pending} onClick={() => onOpenChange(false)}>
            Renunță
          </NMButton>
          <NMButton type="button" size="sm" disabled={pending || !name.trim()} onClick={() => void save()}>
            {pending ? "Se salvează…" : "Salvează"}
          </NMButton>
        </NMDialogFooter>
      </NMDialogContent>
    </NMDialog>
  );
}

function RenameDialog({ row, onClose, onRenamed }: { row: Row; onClose: () => void; onRenamed: () => void }) {
  const [name, setName] = React.useState(row.name);
  const [pending, setPending] = React.useState(false);

  async function save() {
    setPending(true);
    try {
      const res = await renameCredentialAction(row.id, name);
      if (!res.ok) return void notify.error(res.message);
      onRenamed();
    } catch {
      notify.error("Conexiunea nu s-a putut redenumi. Încercați din nou.");
    } finally {
      setPending(false);
    }
  }

  return (
    <NMDialog open onOpenChange={(next) => !next && !pending && onClose()}>
      <NMDialogContent>
        <NMDialogHeader>
          <NMDialogTitle>Redenumiți conexiunea</NMDialogTitle>
          <NMDialogDescription>{CREDENTIAL_LABEL[row.type]}</NMDialogDescription>
        </NMDialogHeader>
        <div className="grid gap-2">
          <NMLabel htmlFor="cred-rename">Nume</NMLabel>
          <NMInput id="cred-rename" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <NMDialogFooter>
          <NMButton type="button" variant="ghost" size="sm" disabled={pending} onClick={onClose}>
            Renunță
          </NMButton>
          <NMButton type="button" size="sm" disabled={pending || !name.trim()} onClick={() => void save()}>
            {pending ? "Se salvează…" : "Salvează"}
          </NMButton>
        </NMDialogFooter>
      </NMDialogContent>
    </NMDialog>
  );
}
