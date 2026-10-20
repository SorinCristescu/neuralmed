"use client";

import * as React from "react";

import { updateDemoBookingStatus } from "@/features/platform/server/demoActions";
import type { DemoBookingRow } from "@/features/platform/server/demo";
import { formatDatesRo } from "@/features/platform/demoSchema";
import { notify } from "@/lib/toast";

// Demo requests inbox (TASK-116) — shown on the campaigns page.

const STATUSES = ["new", "confirmed", "done", "cancelled"] as const;
const STATUS_LABEL: Record<string, string> = {
  new: "nouă",
  confirmed: "confirmată",
  done: "ținută",
  cancelled: "anulată",
};

export function DemoBookingsList({ initial }: { initial: DemoBookingRow[] }) {
  const [rows, setRows] = React.useState(initial);
  const [busy, setBusy] = React.useState(false);

  async function handleStatus(id: string, status: (typeof STATUSES)[number]) {
    if (busy) return;
    setBusy(true);
    try {
      const result = await updateDemoBookingStatus({ id, status });
      if (!result.ok) return void notify.error(result.message);
      setRows(rows.map((r) => (r.id === id ? { ...r, status } : r)));
    } finally {
      setBusy(false);
    }
  }

  if (rows.length === 0) return null;
  return (
    <section className="grid gap-2">
      <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
        Cereri de demo ({rows.filter((r) => r.status === "new").length} noi)
      </h2>
      <ul className="grid gap-px border border-border-muted bg-border-muted">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 bg-card p-3">
            <div className="grid gap-0.5">
              <p className="text-sm">
                {r.practiceName} · {r.contactName}
                {r.linkedToCampaign && (
                  <span className="ml-2 font-mono text-[10px] uppercase text-muted-foreground">
                    în pipeline
                  </span>
                )}
              </p>
              <p className="font-mono text-[11px] text-faint">
                {r.email}
                {r.phone ? ` · ${r.phone}` : ""}
                {r.preferredDates.length ? ` · ${formatDatesRo(r.preferredDates)}` : ""} ·{" "}
                {new Date(r.createdAt).toLocaleDateString("ro-RO")}
              </p>
              {(r.address || r.city) && (
                <p className="font-mono text-[11px] text-faint">
                  {[r.address, r.city].filter(Boolean).join(", ")}
                </p>
              )}
              {r.message && <p className="text-sm text-muted-foreground">{r.message}</p>}
            </div>
            <div className="flex gap-1">
              {STATUSES.map((s) => (
                <button
                  key={s}
                  type="button"
                  disabled={busy || r.status === s}
                  onClick={() => handleStatus(r.id, s)}
                  className={`border px-2 py-1 font-mono text-[10px] uppercase ${
                    r.status === s
                      ? "border-primary bg-primary text-white"
                      : "border-border-muted hover:border-primary"
                  }`}
                >
                  {STATUS_LABEL[s]}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
