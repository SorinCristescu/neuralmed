"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { NMButton } from "@/components/nm/button";
import { NMConfirmDialog } from "@/components/nm/confirm-dialog";
import { NMLabel, NMTextarea } from "@/components/nm/input";
import { decideApprovalAction } from "@/features/workflows/server/workflowActions";
import { notify } from "@/lib/toast";

// Automatizări → Aprobări (docs/plans/automatizari.md, step 15): runs
// waiting on an "Aprobare" step. The approver sees what is about to go out,
// may edit the message, then approves or rejects; the run resumes on the
// matching branch.

type Approval = {
  id: string;
  workflowId: string;
  workflowName: string;
  runId: string;
  title: string;
  message: string | null;
  items: unknown;
  itemCount: number;
  expiresAt: Date;
  createdAt: Date;
};

const fmt = (d: Date) => new Date(d).toLocaleString("ro-RO", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Bucharest" });

export function ApprovalsTab({ rows }: { rows: Approval[] }) {
  if (rows.length === 0) {
    return (
      <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
        Nicio aprobare în așteptare.
      </p>
    );
  }
  return (
    <div className="grid gap-4">
      {rows.map((a) => (
        <ApprovalCard key={a.id} a={a} />
      ))}
    </div>
  );
}

function ApprovalCard({ a }: { a: Approval }) {
  const router = useRouter();
  const [message, setMessage] = React.useState(a.message ?? "");
  const [confirm, setConfirm] = React.useState<"approved" | "rejected" | null>(null);
  const items = Array.isArray(a.items) ? (a.items as Record<string, unknown>[]) : [];

  async function decide(decision: "approved" | "rejected") {
    try {
      const res = await decideApprovalAction({ id: a.id, decision, message: a.message === null ? null : message });
      if (!res.ok) return void notify.error(res.message);
      if (decision === "approved") notify.success("Aprobat. Rularea continuă.");
      else notify.warning("Respins. Rularea continuă pe ramura „respins”.");
      router.refresh();
    } catch {
      notify.error("Decizia nu s-a putut salva. Încercați din nou.");
    }
  }

  return (
    <section className="grid gap-3 border border-border-muted bg-card p-4" aria-label={a.title}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="grid gap-1">
          <h3 className="text-sm font-medium">{a.title}</h3>
          <p className="font-mono text-[11px] text-muted-foreground">
            <Link href={`/platform/automations/${a.workflowId}`} className="underline underline-offset-4">
              {a.workflowName}
            </Link>{" "}
            · <Link href={`/platform/automations/runs/${a.runId}`} className="underline underline-offset-4">rularea</Link> · cerut{" "}
            {fmt(a.createdAt)} · expiră {fmt(a.expiresAt)}
          </p>
        </div>
        <span className="font-mono text-[11px] uppercase text-muted-foreground">
          {a.itemCount} {a.itemCount === 1 ? "element" : "elemente"}
        </span>
      </div>

      {items.length > 0 && (
        <details className="font-mono text-xs">
          <summary className="cursor-pointer text-muted-foreground">Ce urmează să plece</summary>
          <pre className="mt-2 max-h-64 overflow-auto border border-border-muted bg-surface-card p-2 text-[11px]">
            {JSON.stringify(items, null, 2)}
          </pre>
        </details>
      )}

      {a.message !== null && (
        <div className="grid gap-2">
          <NMLabel htmlFor={`msg-${a.id}`}>Mesaj (îl puteți modifica înainte de aprobare)</NMLabel>
          <NMTextarea id={`msg-${a.id}`} value={message} onChange={(e) => setMessage(e.target.value)} rows={6} />
        </div>
      )}

      <div className="flex justify-end gap-2">
        <NMButton type="button" variant="ghost" size="sm" onClick={() => setConfirm("rejected")}>
          Respinge
        </NMButton>
        <NMButton type="button" size="sm" onClick={() => setConfirm("approved")}>
          Aprobă
        </NMButton>
      </div>

      <NMConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={confirm === "approved" ? "Aprobați?" : "Respingeți?"}
        description={
          <p>
            {confirm === "approved"
              ? `Rularea continuă cu ${a.itemCount} ${a.itemCount === 1 ? "element" : "elemente"}${a.message !== null ? " și mesajul de mai sus" : ""}.`
              : "Rularea continuă pe ramura „respins”; pașii de după aprobare nu se execută."}
          </p>
        }
        confirmLabel={confirm === "approved" ? "Aprobă" : "Respinge"}
        pendingLabel="Se salvează…"
        tone={confirm === "approved" ? "primary" : "danger"}
        onConfirm={() => (confirm ? decide(confirm) : Promise.resolve())}
      />
    </section>
  );
}
