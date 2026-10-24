// Per-turn observability for the reception agent, used by the Platform
// reception lab (Configurare recepție). Optional and side-effect free: the
// real call path passes no hooks and behaves exactly as before.

import type { PatientEmailSender } from "@/features/notifications/server/patient-email";

export type ReceptionGuard =
  | "triage"
  | "duplicate"
  | "confirm_deterministic"
  | "claims_without_commit"
  | "informal_address"
  | "invalid_tool_input"
  | "loop_exhausted"
  | "escalated_sonnet"
  | "handoff"
  | "fallback"
  | "form_step"
  | "availability_without_check"
  | "readback_without_stage";

export type ReceptionTraceEvent =
  | { type: "system_prompt"; text: string }
  | {
      type: "llm";
      task: "chat" | "chat_escalated";
      model: string;
      ms: number;
      inputTokens: number;
      outputTokens: number;
      stopReason: string | null;
      text: string;
    }
  | { type: "tool"; name: string; input: unknown; result?: unknown; error?: string; ms: number }
  | { type: "guard"; guard: ReceptionGuard; detail?: string };

export type ReceptionHooks = {
  trace?: (e: ReceptionTraceEvent) => void;
  /** Lab runs: no WhatsApp, no product analytics. Calendar writes still happen
   *  (in the dedicated test cabinet only — the lab enforces that). */
  testMode?: boolean;
  /** Tests: where a booking's confirmation e-mail goes instead of Resend. */
  mailbox?: PatientEmailSender;
};

/** Emits without ever letting a faulty trace sink break a real turn. */
export function emit(hooks: ReceptionHooks | undefined, e: ReceptionTraceEvent): void {
  try {
    hooks?.trace?.(e);
  } catch {
    /* tracing is best-effort */
  }
}
