import type { PlatformTicketRow } from "@/features/support/server/platform";
import { SUPPORT_STATUS_LABEL, type SupportStatus } from "@/features/support/support";

// What Platformă › Suport shows about a sesizare (#225), shared by the
// table (client) and the detail and client pages (server). No "use client":
// the helpers are plain functions both sides call.

export const DEMO_KIND_LABEL = { prospect: "Prospect", staff: "Echipa NeuralMed", org: "Cabinet real în demo" } as const;

export const fmtSupportDate = (iso: string) =>
  new Date(iso).toLocaleString("ro-RO", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Bucharest" });

function Badge({ tone, children }: { tone: string; children: React.ReactNode }) {
  return (
    <span className={`inline-flex h-5 items-center whitespace-nowrap border px-2 font-mono text-[10px] leading-none uppercase tracking-[0.04em] ${tone}`}>
      {children}
    </span>
  );
}

export function SourceBadge({ t }: { t: Pick<PlatformTicketRow, "source" | "demoKind"> }) {
  return t.source === "demo" ? (
    <span className="grid justify-items-start gap-1">
      <Badge tone="border-warning bg-warning text-ink">Demo</Badge>
      {t.demoKind && <span className="whitespace-nowrap font-mono text-[10px] text-muted-foreground">{DEMO_KIND_LABEL[t.demoKind]}</span>}
    </span>
  ) : (
    <Badge tone="border-border-muted text-muted-foreground">Cabinet</Badge>
  );
}

export const STATUS_TONE: Record<SupportStatus, string> = {
  new: "border-primary bg-primary text-primary-foreground",
  in_progress: "border-primary text-primary",
  resolved: "border-success text-success",
  closed: "border-border-muted text-faint",
};

export function StatusBadge({ status }: { status: SupportStatus }) {
  return <Badge tone={STATUS_TONE[status]}>{SUPPORT_STATUS_LABEL[status]}</Badge>;
}

/** Who sent it: the cabinet, or who the demo visitor is. */
export function originOf(t: PlatformTicketRow): string {
  if (t.source === "cabinet") return t.practiceName ?? "—";
  if (t.prospect) return t.prospect.practiceName;
  return t.practiceName ?? "—";
}

