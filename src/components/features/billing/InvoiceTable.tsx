"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import {
  issueInvoiceAction,
  voidInvoiceAction,
} from "@/features/billing/server/invoiceActions";
import type { InvoiceRow } from "@/features/billing/server/invoiceViews";
import { NMButton } from "@/components/nm/button";
import { notify } from "@/lib/toast";

// Invoice list with issue/void + PDF download (TASK-067). Filter by status;
// the server already scoped which invoices this member may see.

const STATUS_LABEL: Record<string, string> = {
  draft: "Ciornă",
  issued: "Emisă",
  paid: "Plătită",
  void: "Anulată",
};

const STATUSES = ["", "draft", "issued", "paid", "void"] as const;

const money = (cents: number, currency: string) =>
  `${(cents / 100).toLocaleString("ro-RO", { minimumFractionDigits: 2 })} ${currency}`;

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("ro-RO", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Europe/Bucharest",
  });

export function InvoiceTable({ invoices }: { invoices: InvoiceRow[] }) {
  const router = useRouter();
  const [filter, setFilter] = React.useState<string>("");
  const [busy, setBusy] = React.useState<string | null>(null);

  const visible = filter ? invoices.filter((i) => i.status === filter) : invoices;

  const act = (
    fn: typeof issueInvoiceAction,
    invoiceId: string,
    label: string,
  ) => {
    setBusy(invoiceId);
    void fn({ invoiceId })
      .then((res) => {
        if (res.ok) {
          notify.success(`Factură ${label}.`);
          router.refresh();
        } else {
          notify.error(res.error ?? "Acțiunea nu a reușit.");
        }
      })
      .catch(() => notify.error("Acțiunea nu a reușit."))
      .finally(() => setBusy(null));
  };

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-1">
        {STATUSES.map((s) => (
          <button
            key={s || "all"}
            onClick={() => setFilter(s)}
            className={`px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.04em] ${
              filter === s
                ? "bg-primary text-white"
                : "bg-card text-muted-foreground hover:bg-surface-deep"
            }`}
          >
            {s ? STATUS_LABEL[s] : "Toate"}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <p className="text-sm text-faint">Nicio factură.</p>
      ) : (
        <div className="overflow-x-auto border border-border-muted">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border-muted bg-surface-card text-left font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                <th className="p-3">Număr</th>
                <th className="p-3">Data</th>
                <th className="p-3 text-right">Total</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Acțiuni</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((inv) => (
                <tr key={inv.id} className="border-b border-border-muted last:border-0">
                  <td className="p-3 font-medium tabular-nums">{inv.number}</td>
                  <td className="p-3 tabular-nums text-muted-foreground">
                    {fmtDate(inv.issuedAt ?? inv.createdAt)}
                  </td>
                  <td className="p-3 text-right tabular-nums">
                    {money(inv.totalCents, inv.currency)}
                  </td>
                  <td className="p-3">
                    <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">
                      {STATUS_LABEL[inv.status] ?? inv.status}
                    </span>
                  </td>
                  <td className="p-3">
                    <div className="flex justify-end gap-2">
                      {inv.status === "draft" && (
                        <NMButton
                          variant="ghost"
                          size="sm"
                          disabled={busy !== null}
                          onClick={() => act(issueInvoiceAction, inv.id, "emisă")}
                        >
                          Emite
                        </NMButton>
                      )}
                      {(inv.status === "draft" || inv.status === "issued") && (
                        <NMButton
                          variant="ghost"
                          size="sm"
                          disabled={busy !== null}
                          onClick={() => act(voidInvoiceAction, inv.id, "anulată")}
                        >
                          Anulează
                        </NMButton>
                      )}
                      <a
                        href={`/settings/invoicing/${inv.id}/pdf`}
                        target="_blank"
                        rel="noopener"
                        className="border border-border px-3 py-1.5 text-xs font-medium hover:bg-primary hover:text-white"
                      >
                        PDF
                      </a>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
