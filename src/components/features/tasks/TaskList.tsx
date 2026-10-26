"use client";

import { useTransition } from "react";
import { toast } from "sonner";

import { resolveTask } from "@/features/tasks/server/actions";
import type { StaffTask } from "@/features/tasks/server/tasks";
import { relativeTimeRo } from "@/lib/time/relative";

// Staff task list (TASK-053) — dashboard rail. Full detail is fine here
// (in-app, after auth); only OFF-platform notifications must stay
// content-minimal. Urgency-triage alerts get the high-priority treatment.

const SOURCE_LABEL: Record<string, string> = {
  reception_handoff: "Pacient de preluat de la recepția AI",
  urgency_triage: "Alertă urgență — pacient redirecționat la 112",
  followup_urgent: "Răspuns follow-up urgent",
  followup_attention: "Răspuns follow-up de verificat",
  patient_recall: "Pacient de rechemat — fără vizită recentă",
};

type TaskDetail = {
  reason?: string;
  details?: string | null;
  matched?: string;
  patientPhone?: string;
  kind?: string;
  channel?: string;
  urgent?: boolean;
  /** Phone message subject: «rețetă», «rezultate», «documente». */
  topic?: string | null;
  /** Late arrival announced by phone. */
  minutesLate?: number;
  startsAtLocal?: string;
  physicianName?: string;
  patientName?: string | null;
};

/** Reception handoffs say where they came from: a phone message to call back
 *  or a phone call to take over. Older handoffs (from the WhatsApp reception,
 *  removed by ADR-0002) fall back to the generic label. */
export function taskLabel(task: Pick<StaffTask, "source" | "detail">): string {
  const d = (task.detail ?? {}) as TaskDetail;
  if (task.source === "reception_handoff") {
    const urgent = d.urgent ? "URGENT · " : "";
    if (d.kind === "late") {
      const who = d.patientName ? `${d.patientName} întârzie` : "Pacientul întârzie";
      return `${urgent}${who} ${d.minutesLate ?? "?"} min — ${d.startsAtLocal ?? ""}${d.physicianName ? `, ${d.physicianName}` : ""}`;
    }
    if (d.kind === "complaint") return `${urgent}Reclamație de la recepția telefonică — sunați pacientul`;
    if (d.kind === "message") {
      return `${urgent}Mesaj${d.topic ? ` (${d.topic})` : ""} de la recepția telefonică — sunați pacientul`;
    }
    if (d.channel === "voice") return "Apel de preluat de la recepția telefonică";
  }
  return SOURCE_LABEL[task.source] ?? task.source;
}

function taskContext(task: StaffTask): string | null {
  const d = (task.detail ?? {}) as TaskDetail;
  const parts = [
    d.matched ? `cuvânt-cheie: „${d.matched}"` : null,
    d.reason ?? null,
    d.details ?? null,
    d.patientPhone ?? null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : null;
}

function TaskRow({ task, now }: { task: StaffTask; now: Date }) {
  const [pending, startTransition] = useTransition();
  const urgent = task.source === "urgency_triage";
  const resolve = (resolution: "done" | "dismissed") =>
    startTransition(async () => {
      const result = await resolveTask({ taskId: task.id, resolution });
      if (!result.ok) toast.error("Sarcina nu a putut fi actualizată.");
    });
  const context = taskContext(task);

  return (
    <li
      className={`grid gap-2 p-3 ${
        urgent ? "border-l-2 border-warning bg-warning/10" : "bg-card"
      }`}
    >
      <div className="grid gap-0.5">
        <span className="text-sm font-medium text-foreground">
          {taskLabel(task)}
        </span>
        {context ? (
          <span className="text-xs text-muted-foreground">{context}</span>
        ) : null}
        <span className="font-mono text-[11px] tabular-nums text-faint">
          {relativeTimeRo(new Date(task.createdAt), now)}
        </span>
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={pending}
          onClick={() => resolve("done")}
          className="border border-border-muted bg-surface-card px-2 py-1 font-mono text-[11px] uppercase tracking-[0.04em] text-foreground transition-colors hover:bg-card disabled:opacity-50"
        >
          Rezolvat
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => resolve("dismissed")}
          className="px-2 py-1 font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
        >
          Ignoră
        </button>
      </div>
    </li>
  );
}

export function TaskList({ tasks, now }: { tasks: StaffTask[]; now: Date }) {
  if (tasks.length === 0) {
    return (
      <div className="border border-border-muted bg-surface-card p-4 text-sm text-muted-foreground">
        Nicio sarcină deschisă.
      </div>
    );
  }
  return (
    <ul className="grid gap-px border border-border-muted bg-border-muted">
      {tasks.map((task) => (
        <TaskRow key={task.id} task={task} now={now} />
      ))}
    </ul>
  );
}
