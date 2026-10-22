// Onboarding wizard state machine (TASK-025, FR-001). The persisted
// `practices.onboarding_state` names the FURTHEST step the practice has
// reached (the resume point):
//   created → cabinet data, contact → address/phone/email, team → team,
//   operational → schedule & services, billing → plan + card (Stripe trial),
//   active → done. A practice only reaches `active` once Stripe confirms the
//   subscription (src/features/billing/server/activation.ts).
// `onboarding_state` only ever moves one step forward at a time (the frontier);
// the wizard UI lets the admin navigate Back/Next freely among reached steps
// and commits the whole setup with "Creează cabinetul" on the last step.

export const ONBOARDING_STATES = [
  "created",
  "contact",
  "team",
  "operational",
  "billing",
  "active",
] as const;
export type OnboardingState = (typeof ONBOARDING_STATES)[number];

export const STEP_LABELS: Record<OnboardingState, string> = {
  created: "Date cabinet",
  contact: "Adresă și contact",
  team: "Echipă",
  operational: "Program și servicii",
  billing: "Abonament și plată",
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
