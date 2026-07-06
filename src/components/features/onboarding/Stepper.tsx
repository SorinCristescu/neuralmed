import { Check } from "lucide-react";

import {
  ONBOARDING_STATES,
  STEP_LABELS,
  stepIndex,
  type OnboardingState,
} from "@/features/onboarding/steps";
import { cn } from "@/lib/utils";

// Wizard progress indicator (FR-001): four numbered steps, DS-flat.
// Completed = indigo check, current = indigo number, upcoming = muted.
const STEPS = ONBOARDING_STATES.filter((s) => s !== "active");

export function Stepper({ state }: { state: OnboardingState }) {
  const current = stepIndex(state);

  return (
    <ol aria-label="Pașii configurării" className="flex flex-wrap items-center gap-2">
      {STEPS.map((step, i) => {
        const done = current > i;
        const active = current === i;
        return (
          <li key={step} className="flex items-center gap-2">
            {i > 0 && <span aria-hidden className="h-px w-6 bg-border-muted" />}
            <span
              aria-current={active ? "step" : undefined}
              className={cn(
                "flex items-center gap-2 font-mono text-xs font-medium uppercase tracking-[0.04em]",
                active ? "text-primary" : done ? "text-foreground" : "text-faint",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center border",
                  active && "border-primary bg-primary text-primary-foreground",
                  done && "border-primary text-primary",
                  !active && !done && "border-border-muted",
                )}
              >
                {done ? <Check className="size-3.5" /> : i + 1}
              </span>
              {STEP_LABELS[step]}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
