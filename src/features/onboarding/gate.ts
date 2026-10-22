// Onboarding gate (docs/plans/stripe-onboarding.md): a cabinet can be used
// only once it is ACTIVE, i.e. after the wizard's last step, where Stripe
// starts the subscription with the card on file. Until then every page of the
// practice shell sends the member back to /onboarding. Platform staff (who
// look into cabinets for support) and the demo deployment are never gated.
export function mustFinishOnboarding(input: {
  onboardingState: string | null;
  superAdmin: boolean;
  demo: boolean;
}): boolean {
  if (input.superAdmin || input.demo) return false;
  return input.onboardingState !== "active";
}
