import type { ReceptionTraceEvent } from "@/features/reception/server/trace";

// Places one lab turn on the conversation map (receptionFlow.ts). Tools and
// code gates are certain evidence; the reply text only fills gaps (the
// read-back and the closing question are fixed phrasings). A turn with no
// evidence stays where the call already is.

type Input = {
  events: ReceptionTraceEvent[];
  reply: string | null;
  urgent: boolean;
  /** Last node of the previous turn; null at the start of the call. */
  previous: string | null;
};

const laneOf = (node: string | null) => node?.match(/^[a-z]+/)?.[0] ?? null;

const commitNode = (kind: unknown): string =>
  kind === "cancellation" ? "anul7" : kind === "reschedule" ? "mut7" : "prog7";

// Where each form-step outcome sits on the map.
const FORM_NODE: Record<string, string> = {
  ask_whatsapp: "form",
  whatsapp: "form",
  ask_email: "form2",
  email: "form2",
  in_office: "form3",
};

const readBackNode = (text: string): string | null => {
  if (!/(Confirmați|Sunteți sigur)\?/.test(text)) return null;
  if (/\bMut programarea\b/i.test(text)) return "mut6";
  if (/\bAnulez\b/i.test(text)) return "anul6";
  if (/^\s*Deci\b/i.test(text)) return "prog6";
  return null;
};

export function nodesForTurn({ events, reply, urgent, previous }: Input): string[] {
  if (urgent) return ["urg", "urg2"];
  const out: string[] = [];
  const add = (...ids: string[]) => {
    for (const id of ids) if (out[out.length - 1] !== id) out.push(id);
  };

  for (const e of events) {
    if (e.type === "tool") {
      const ok = !(e.error || (e.result as { ok?: boolean } | null)?.ok === false);
      switch (e.name) {
        case "get_clinic_info":
          add("info", "info2", "info3");
          break;
        case "list_doctors":
          add("prog2");
          break;
        case "check_availability":
          if (laneOf(previous) === "mut") add("mut4");
          else add("prog3", "prog4");
          break;
        case "stage_booking":
          if (ok) add("prog5", "prog6");
          else add("prog4");
          break;
        case "stage_reschedule":
          if (ok) add("mut5", "mut6");
          else add("mut4");
          break;
        case "stage_cancellation":
          if (ok) add("anul5", "anul6");
          else add("anul3");
          break;
        case "set_form_delivery":
          add("form", FORM_NODE[String((e.result as { channel?: unknown } | null)?.channel)] ?? "form2");
          break;
        case "commit_action":
          if (ok) add(commitNode((e.result as { kind?: unknown } | null)?.kind));
          break;
      }
    } else if (e.type === "guard") {
      if (e.guard === "handoff") add("om", "om2", "om3");
      else if (e.guard === "confirm_deterministic" && e.detail === "confirm") {
        // The line after a commit says what was done: "Gata, am mutat…",
        // "Gata, am anulat…", "Gata, v-am programat…".
        const r = reply ?? "";
        add(commitNode(/\b(Mut|am mutat) programarea\b/i.test(r) ? "reschedule" : /\b(Anulez|am anulat)\b/i.test(r) ? "cancellation" : "booking"));
      } else if (e.guard === "form_step") {
        add(FORM_NODE[e.detail ?? ""] ?? "form");
      }
    }
  }

  const text = reply ?? "";
  if (out.length === 0) {
    const rb = readBackNode(text);
    if (rb) add(rb);
  }
  if (/Vă mai pot ajuta cu ceva\?\s*$/.test(text)) add("mai");
  if (out.length === 0) add(previous ?? "router");
  return out;
}
