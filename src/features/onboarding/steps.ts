// Onboarding wizard state machine (TASK-025, FR-001). The persisted
// `practices.onboarding_state` names the step the practice is ON:
//   created → account step, team → team step, forms → forms step,
//   operational → operational step, active → done.
// Movement is strictly one step forward at a time (resume = render the
// stored state); no skipping, no going back via state (the UI can revisit
// completed steps read-only later if needed).

export const ONBOARDING_STATES = [
  "created",
  "team",
  "forms",
  "operational",
  "active",
] as const;
export type OnboardingState = (typeof ONBOARDING_STATES)[number];

export const STEP_LABELS: Record<OnboardingState, string> = {
  created: "Date cabinet",
  team: "Echipă",
  forms: "Formulare",
  operational: "Program și servicii",
  active: "Activ",
};

export function stepIndex(state: OnboardingState): number {
  return ONBOARDING_STATES.indexOf(state);
}

export function nextState(state: OnboardingState): OnboardingState | null {
  const index = stepIndex(state);
  if (index < 0 || state === "active") return null;
  return ONBOARDING_STATES[index + 1];
}

export function canAdvance(
  from: OnboardingState,
  to: OnboardingState,
): boolean {
  return nextState(from) === to;
}
