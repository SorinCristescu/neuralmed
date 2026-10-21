// Checks on the model's final reply in a turn, before anyone hears it. A
// problem gets the model ONE correction inside the same turn; a repeat sends
// the turn to the stronger model (agent.ts).
//
// Live call, 2026-10-21: the model announced «Joi avem disponibilitate» and
// «Marți după-amiază avem liber la 14 și 30…» without asking the calendar,
// and read back its own «…Confirmați?» without staging anything, so the
// patient said «da» twice.

export type ReplyGuard = "availability_without_check" | "readback_without_stage";

const STAGE_TOOLS = ["stage_booking", "stage_reschedule", "stage_cancellation"];

// «liber», «liberă», «libere», «disponibil…», «disponibilitate», as words.
const AVAILABILITY = /(^|[^\p{L}])(liber[ăe]?|disponibil\p{L}*)(?=[^\p{L}]|$)/iu;
const READ_BACK = /(Confirmați|Sunteți sigur)\?\s*$/u;

export function replyProblem(
  text: string,
  turn: { calledTools: ReadonlySet<string>; hasPending: boolean },
): { guard: ReplyGuard; correction: string } | null {
  if (AVAILABILITY.test(text) && !turn.calledTools.has("check_availability")) {
    return {
      guard: "availability_without_check",
      correction:
        "Ai vorbit despre zile sau ore libere fără să apelezi check_availability în acest tur. Nu inventa disponibilitatea: apelează check_availability și spune doar orele pe care le întoarce, cu ziua și data din CALENDAR.",
    };
  }
  if (READ_BACK.test(text) && !turn.hasPending && !STAGE_TOOLS.some((t) => turn.calledTools.has(t))) {
    return {
      guard: "readback_without_stage",
      correction:
        "Ai cerut confirmarea fără să pregătești acțiunea. Nu citi tu rezumatul: apelează stage_booking (sau stage_reschedule / stage_cancellation) și spune exact textul întors, care se încheie cu „Confirmați?”.",
    };
  }
  return null;
}
